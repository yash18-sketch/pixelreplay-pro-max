/* ==========================================================================
   PIXELREPLAY PRO MAX — State, Palettes, Templates & Persistence
   ========================================================================== */

(function (global) {
  'use strict';

  const GRID_SIZE = 16;
  const CELL_COUNT = GRID_SIZE * GRID_SIZE;
  const STORAGE_KEY = 'pixelreplay_promax_v1';
  const MAX_HISTORY = 120;
  const MAX_RECENT_COLORS = 12;

  const PALETTES = {
    studio: {
      name: 'Studio Neon',
      colors: [
        '#0B0C14', '#1E2033', '#3D4266', '#6D7399', '#B3B9D6', '#F4F6FF',
        '#4C1D95', '#7C3AED', '#8B5CF6', '#A78BFA', '#C4B5FD', '#EC4899',
        '#0E7490', '#06B6D4', '#22D3EE', '#67E8F9', '#10B981', '#F59E0B',
      ],
    },
    cyber: {
      name: 'Cyber Pastel',
      colors: [
        '#141225', '#2D254F', '#5E4B9E', '#9B82E8', '#D4C7FF', '#FFF7FF',
        '#FF5C8A', '#FF8FAB', '#FFB3C6', '#FFCB77', '#FFE599', '#80ED99',
        '#38BDF8', '#7DD3FC', '#A5F3FC', '#C084FC', '#F472B6', '#FB7185',
      ],
    },
    retro: {
      name: 'Retro Pico',
      colors: [
        '#000000', '#1D2B53', '#7E2553', '#008751', '#AB5236', '#5F574F',
        '#C2C3C7', '#FFF1E8', '#FF004D', '#FFA300', '#FFEC27', '#00E436',
        '#29ADFF', '#83769C', '#FF77A8', '#FFCCAA', '#224466', '#55CCEE',
      ],
    },
    mono: {
      name: 'Obsidian Mono',
      colors: [
        '#050507', '#0F1014', '#1B1C22', '#282A33', '#373A46', '#484B5A',
        '#5C6072', '#71768A', '#888DA3', '#A1A6BC', '#BBC0D4', '#D4D8E8',
        '#E8EBF5', '#FFFFFF', '#8B5CF6', '#A78BFA', '#22D3EE', '#67E8F9',
      ],
    },
  };

  const TOOL_META = {
    pencil: {
      name: 'Pencil',
      key: 'P',
      icon: '#icon-pencil',
      desc: 'Precision pixel placement with smooth Bresenham line interpolation.',
    },
    eraser: {
      name: 'Eraser',
      key: 'E',
      icon: '#icon-eraser',
      desc: 'Remove pixels back to clean transparency. Respects Mirror Mode.',
    },
    bucket: {
      name: 'Paint Bucket',
      key: 'G',
      icon: '#icon-bucket',
      desc: 'Contiguous BFS flood fill for regions. Mirrors automatically when active.',
    },
    eyedropper: {
      name: 'Eyedropper',
      key: 'I',
      icon: '#icon-eyedropper',
      desc: 'Sample any pixel color directly from the board. Shortcut: Alt+Click.',
    },
  };

  // Helper to convert ASCII pixel maps into 256-cell arrays
  function compileArtMap(rows, legend) {
    const cells = new Array(CELL_COUNT).fill(null);
    for (let y = 0; y < GRID_SIZE; y++) {
      const row = rows[y] || '';
      for (let x = 0; x < GRID_SIZE; x++) {
        const ch = row[x] || '.';
        cells[y * GRID_SIZE + x] = legend[ch] || null;
      }
    }
    return cells;
  }

  // Spatial BFS stroke builder for general artwork & templates (feels natural, never random)
  function buildReplayStrokesFromGrid(cells, baseTime) {
    const visited = new Uint8Array(CELL_COUNT);
    const strokes = [];
    let t = baseTime || Date.now() - 28000;

    // Group contiguous same-color regions via BFS, ordered top-to-bottom / center-out
    const groups = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      const color = cells[i];
      if (!color || visited[i]) continue;

      const region = [];
      const queue = [i];
      visited[i] = 1;
      let head = 0;
      while (head < queue.length) {
        const idx = queue[head++];
        region.push(idx);
        const x = idx % GRID_SIZE;
        const y = Math.floor(idx / GRID_SIZE);
        const neighbors = [];
        if (x > 0) neighbors.push(idx - 1);
        if (x < GRID_SIZE - 1) neighbors.push(idx + 1);
        if (y > 0) neighbors.push(idx - GRID_SIZE);
        if (y < GRID_SIZE - 1) neighbors.push(idx + GRID_SIZE);
        for (let n = 0; n < neighbors.length; n++) {
          const nb = neighbors[n];
          if (!visited[nb] && cells[nb] === color) {
            visited[nb] = 1;
            queue.push(nb);
          }
        }
      }
      groups.push({ color, region });
    }

    // Order larger dark/base shapes first, small bright highlights last (painter's order)
    groups.sort((a, b) => {
      const lum = (hex) => {
        const r = parseInt(hex.slice(1, 3), 16);
        const g = parseInt(hex.slice(3, 5), 16);
        const bl = parseInt(hex.slice(5, 7), 16);
        return 0.299 * r + 0.587 * g + 0.114 * bl;
      };
      const la = lum(a.color);
      const lb = lum(b.color);
      if (Math.abs(la - lb) > 25) return la - lb;
      return b.region.length - a.region.length;
    });

    groups.forEach((g) => {
      const chunkSize = Math.max(4, Math.min(8, Math.ceil(g.region.length / 2)));
      for (let s = 0; s < g.region.length; s += chunkSize) {
        const slice = g.region.slice(s, s + chunkSize);
        strokes.push({
          tool: 'pencil',
          color: g.color,
          stage: 'Artwork Stroke',
          timestamp: t,
          changes: slice.map((index) => ({ index, from: null, to: g.color })),
        });
        t += 360;
      }
    });
    return strokes;
  }

  // Hand-crafted 16x16 NEON CYBER DRAGON palette & layout
  const DRAGON_LEGEND = {
    k: '#060711', // Obsidian Void background
    d: '#0D1126', // Midnight Vignette spark
    b: '#172554', // Deep Cyber Navy membrane
    B: '#1D4ED8', // Electric Royal Blue armor
    u: '#3B82F6', // Bright Cyber Blue crest
    v: '#4C1D95', // Deep Violet silhouette shadow
    p: '#7C3AED', // Electric Purple dragon body
    P: '#A855F7', // Neon Violet horns & ridge
    m: '#BE185D', // Deep Magenta throat/rim
    M: '#F43F9E', // Hot Neon Magenta energy vein
    c: '#06B6D4', // Cyan Glow halo
    C: '#22D3EE', // Bright Neon Cyan eyes & tips
    W: '#E0FFFF', // Ice-White Plasma eye/reactor core
  };

  const DRAGON_ROWS = [
    'kdPPkkkkkkkkPPdk', // 00: sweeping horn tips
    'dkvPpkdppdkpPvkd', // 01: curved horns & crown peak
    'CkvPkPuuuuPkPvkC', // 02: cyan wing apexes + gap + dragon crest
    'PMvkpPPBBPPpkvMP', // 03: magenta wing leading edges + fierce brow
    'pMbbkpBppBpkbbMp', // 04: wing membranes + sculpted temples
    'pMbbpCWppWCpbbMp', // 05: symmetrical glowing cyan/white eyes
    'pvbbpBcuucBpbbvp', // 06: cheekbones + cyan underglow + snout
    'kvbkpBWMMWBpkbvk', // 07: scalloped wings + fangs & glowing jaw
    'dkPvkvbMMbvkvPkd', // 08: wing claw notches + armored neck
    'kkCPvBBmmBBvPCkk', // 09: wing cyan spurs + broad shoulders
    'kdkvBBMMMMBBvkdk', // 10: chest armor + neon magenta reactor
    'dkkvBbMWWMbBvkkd', // 11: blazing plasma heart core
    'kkdvBbuuuubBvdkk', // 12: sculpted lower armor belt
    'kkkCPBvkkvBPCkkk', // 13: separated legs & stance
    'kkdCcbkkkkbcCdkk', // 14: glowing neon cyan talons
    'kdkkkkdkkdkkkkdk', // 15: deep void floor shadow
  ];

  /**
   * Bespoke 7-stage artist-style Time-Lapse Replay sequence for Neon Cyber Dragon:
   * 1. Backdrop → 2. Silhouette → 3. Wing Membranes → 4. Head & Armor
   * 5. Neon Energy → 6. Cyber Highlights → 7. Eyes Ignition
   */
  function buildDragonReplaySequence(cells, baseTime) {
    const strokes = [];
    let t = baseTime || Date.now() - 32000;
    const assigned = new Uint8Array(CELL_COUNT);

    function emit(stage, tool, coordsList, colorOverride) {
      const changes = [];
      for (let i = 0; i < coordsList.length; i++) {
        const [x, y] = coordsList[i];
        if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) continue;
        const idx = y * GRID_SIZE + x;
        if (assigned[idx]) continue;
        const color = colorOverride !== undefined ? colorOverride : cells[idx];
        if (!color) continue;
        assigned[idx] = 1;
        changes.push({ index: idx, from: null, to: color });
      }
      if (changes.length > 0) {
        strokes.push({
          tool: tool || 'pencil',
          stage,
          color: changes[0].to,
          timestamp: t,
          changes,
        });
        t += 300;
      }
    }

    // Helper: collect symmetric left->right pairs matching filter predicate
    function collectBy(predicate, yMin = 0, yMax = 15, outward = false) {
      const list = [];
      for (let y = yMin; y <= yMax; y++) {
        for (let step = 0; step < 8; step++) {
          const lx = outward ? 7 - step : step;
          const rx = GRID_SIZE - 1 - lx;
          const lIdx = y * GRID_SIZE + lx;
          const rIdx = y * GRID_SIZE + rx;
          if (!assigned[lIdx] && predicate(lx, y, DRAGON_ROWS[y][lx])) list.push([lx, y]);
          if (rx !== lx && !assigned[rIdx] && predicate(rx, y, DRAGON_ROWS[y][rx])) list.push([rx, y]);
        }
      }
      return list;
    }

    const isBg = (x, y, ch) => ch === 'k' || ch === 'd';

    // STAGE 1: Atmospheric Obsidian Void Backdrop (4 sweeping horizontal bands)
    emit('1/7 · Backdrop', 'bucket', collectBy(isBg, 0, 3));
    emit('1/7 · Backdrop', 'bucket', collectBy(isBg, 4, 7));
    emit('1/7 · Backdrop', 'bucket', collectBy(isBg, 8, 11));
    emit('1/7 · Backdrop', 'bucket', collectBy(isBg, 12, 15));

    // STAGE 2: Dragon Silhouette (Horns, outer wing shadow, lower contour)
    emit('2/7 · Silhouette', 'pencil', collectBy((x, y, ch) => (ch === 'v' || ch === 'p') && y <= 3, 0, 3, true));
    emit('2/7 · Silhouette', 'pencil', collectBy((x, y, ch) => ch === 'v' && y >= 4 && y <= 9, 4, 9));
    emit('2/7 · Silhouette', 'pencil', collectBy((x, y, ch) => ch === 'v' && y >= 10, 10, 15, true));

    // STAGE 3: Spread Wing Membranes (Symmetric left/right fill sweeps)
    emit('3/7 · Wings', 'pencil', collectBy((x, y, ch) => (ch === 'p' || ch === 'b') && (x <= 3 || x >= 12) && y >= 4 && y <= 6, 4, 6));
    emit('3/7 · Wings', 'pencil', collectBy((x, y, ch) => (ch === 'p' || ch === 'b') && (x <= 3 || x >= 12) && y >= 7 && y <= 9, 7, 9));
    emit('3/7 · Wings', 'pencil', collectBy((x, y, ch) => ch === 'P' && (x <= 3 || x >= 12), 0, 15));

    // STAGE 4: Head, Horns & Armored Torso
    emit('4/7 · Head & Armor', 'pencil', collectBy((x, y, ch) => (ch === 'P' || ch === 'u' || ch === 'p') && y <= 2, 0, 2, true));
    emit('4/7 · Head & Armor', 'pencil', collectBy((x, y, ch) => (ch === 'P' || ch === 'B' || ch === 'p') && y >= 3 && y <= 5 && x >= 4 && x <= 11, 3, 5, true));
    emit('4/7 · Head & Armor', 'pencil', collectBy((x, y, ch) => (ch === 'B' || ch === 'b' || ch === 'u' || ch === 'p') && y >= 6 && y <= 8 && x >= 4 && x <= 11, 6, 8, true));
    emit('4/7 · Head & Armor', 'pencil', collectBy((x, y, ch) => (ch === 'B' || ch === 'b') && y >= 9 && y <= 12, 9, 12, true));
    emit('4/7 · Head & Armor', 'pencil', collectBy((x, y, ch) => (ch === 'B' || ch === 'b' || ch === 'P' || ch === 'u') && y >= 12 && y <= 15, 12, 15, true));

    // STAGE 5: Neon Magenta Energy Veins & Chest Core
    emit('5/7 · Neon Energy', 'pencil', collectBy((x, y, ch) => ch === 'M' && (x <= 2 || x >= 13), 0, 15));
    emit('5/7 · Neon Energy', 'pencil', collectBy((x, y, ch) => (ch === 'M' || ch === 'm') && y >= 7 && y <= 9, 7, 9, true));
    emit('5/7 · Neon Energy', 'pencil', collectBy((x, y, ch) => ch === 'M' && y >= 10 && y <= 11, 10, 11, true));

    // STAGE 6: Cyber Cyan Sparks, Wing Spurs & Talons
    emit('6/7 · Cyber Glow', 'pencil', collectBy((x, y, ch) => (ch === 'C' || ch === 'c') && (x <= 3 || x >= 12) && y <= 5, 0, 5));
    emit('6/7 · Cyber Glow', 'pencil', collectBy((x, y, ch) => (ch === 'C' || ch === 'c') && y >= 9 && y <= 15, 9, 15));
    emit('6/7 · Cyber Glow', 'pencil', collectBy((x, y, ch) => ch === 'c' && y === 6, 6, 6, true));

    // STAGE 7: Awakening — Ignite symmetrical eyes, fangs & blazing plasma heart LAST!
    emit('7/7 · Awakening', 'pencil', collectBy((x, y, ch) => ch === 'W' && (y === 7 || y === 11), 7, 11, true));
    emit('7/7 · Awakening', 'pencil', collectBy((x, y, ch) => (ch === 'C' || ch === 'W') && y === 5, 5, 5, true));

    // Safety sweep in case any cell remains unassigned
    const leftover = collectBy(() => true, 0, 15);
    if (leftover.length) emit('7/7 · Awakening', 'pencil', leftover);

    return strokes;
  }

  // Crafted 16×16 starter templates
  const TEMPLATES = [
    {
      id: 'blank',
      name: 'Blank Canvas',
      meta: 'Empty 16×16',
      cells: new Array(CELL_COUNT).fill(null),
    },
    {
      id: 'neon-cyber-dragon',
      name: 'Neon Cyber Dragon',
      meta: 'Featured Masterpiece',
      cells: compileArtMap(DRAGON_ROWS, DRAGON_LEGEND),
      buildReplay: buildDragonReplaySequence,
    },
    {
      id: 'cyber-gem',
      name: 'Cyber Gem Relic',
      meta: 'Crystal Emblem',
      cells: compileArtMap(
        [
          '................',
          '.......oo.......',
          '......oWWo......',
          '.....oWCcCo.....',
          '....oWCCcCCo....',
          '...oWCCccPPPo...',
          '..oWCCcccPPppo..',
          '..oBCCcccPPpvo..',
          '..oBBCccPPppvo..',
          '...oBBccPPvvo...',
          '....oBBPPvvo....',
          '.....oBPVvo.....',
          '......oPvo......',
          '.......oo.......',
          '................',
          '................',
        ],
        {
          o: '#0F1020',
          W: '#E0F9FF',
          C: '#22D3EE',
          c: '#06B6D4',
          B: '#0E7490',
          P: '#A78BFA',
          p: '#8B5CF6',
          v: '#6D28D9',
          V: '#4C1D95',
        }
      ),
    },
    {
      id: 'pixel-bot',
      name: 'Neon Droid',
      meta: 'Character Sprite',
      cells: compileArtMap(
        [
          '.......CC.......',
          '.......oo.......',
          '...oooooooooo...',
          '..oSSSSSSSSSSo..',
          '..oSddddddddSo..',
          '..oSdCCddCCdSo..',
          '..oSdWWddWWdSo..',
          '..oSddddddddSo..',
          '..oSSPPPPPPSSo..',
          '...oooooooooo...',
          '..ooSPPPPPPSoo..',
          '.oCoSPoCCoPSoCo.',
          '..ooSSPPPPSSoo..',
          '....oSSooSSo....',
          '....oCC..CCo....',
          '................',
        ],
        {
          o: '#0D0E17',
          S: '#6D7399',
          d: '#1B1D2E',
          C: '#22D3EE',
          W: '#F4F6FF',
          P: '#8B5CF6',
        }
      ),
    },
    {
      id: 'cyber-heart',
      name: 'Holo Heart',
      meta: 'Icon Sprite',
      cells: compileArtMap(
        [
          '................',
          '................',
          '...ooo....ooo...',
          '..oPPPo..oMMMo..',
          '.oPWPPPoPMMMMRo.',
          '.oPWPPPPPMMMMRo.',
          '.oPPPPPMMMMMRro.',
          '.oPPPPPPMMMMRro.',
          '..oPPPPMMMMRro..',
          '...oPPMMMMRro...',
          '....oPMMMRro....',
          '.....oMMRro.....',
          '......oRro......',
          '.......oo.......',
          '................',
          '................',
        ],
        {
          o: '#120C1E',
          W: '#FFE4F1',
          P: '#F472B6',
          M: '#EC4899',
          R: '#BE185D',
          r: '#831843',
        }
      ),
    },
    {
      id: 'arcane-potion',
      name: 'Mana Elixir',
      meta: 'Item Sprite',
      cells: compileArtMap(
        [
          '......oooo......',
          '......oKKo......',
          '......oKKo......',
          '.....ooGGoo.....',
          '......oGGo......',
          '.....oGWWGo.....',
          '....oGCCCCGo....',
          '...oGWCCCCcGo...',
          '...oGCCCCCccGo..',
          '..oGCCCccPPpGo..',
          '..oGCCccPPppGo..',
          '..oGCccPPPppGo..',
          '...oGPPPPppGo...',
          '....oGGGGGGoo...',
          '.....oooooo.....',
          '................',
        ],
        {
          o: '#0F101E',
          K: '#B45309',
          G: '#B3B9D6',
          W: '#FFFFFF',
          C: '#22D3EE',
          c: '#0891B2',
          P: '#A78BFA',
          p: '#6D28D9',
        }
      ),
    },
    {
      id: 'synth-sunset',
      name: 'Synth Horizon',
      meta: 'Mini Scene',
      cells: compileArtMap(
        [
          'NNNNNNNNNNNNNNNN',
          'NNNNNPPPPPPPNNNN',
          'NNNPPPPPPPPPPNNN',
          'NNPPYYYYYYYYPPNN',
          'NNPYYYYYYYYYYPNN',
          'NNPYYOOOOOOYYPNN',
          'NNPOOOOOOOOOOPNN',
          'NNPMMMMMMMMMMPNN',
          'VVVVMMMMMMMMVVVV',
          'CCCVVMMMMMMVVCCC',
          'oooooooooooooooo',
          'oCCoCCoCCoCCoCCo',
          'oooooooooooooooo',
          'PPoPPoPPPPoPPoPP',
          'oooooooooooooooo',
          'VVVVVVVVVVVVVVVV',
        ],
        {
          N: '#0F1029',
          P: '#6D28D9',
          V: '#4C1D95',
          M: '#EC4899',
          O: '#F59E0B',
          Y: '#FDE047',
          C: '#22D3EE',
          o: '#0A0B14',
        }
      ),
    },
  ];

  function normalizeHex(input) {
    if (!input || typeof input !== 'string') return null;
    let hex = input.trim().toUpperCase();
    if (hex.startsWith('#')) hex = hex.slice(1);
    if (/^[0-9A-F]{3}$/.test(hex)) {
      hex = hex
        .split('')
        .map((ch) => ch + ch)
        .join('');
    }
    if (!/^[0-9A-F]{6}$/.test(hex)) return null;
    return '#' + hex;
  }

  function createDefaultSettings() {
    return {
      mirrorMode: 'off', // 'off' | 'x' | 'y' | 'xy'
      showGrid: true,
      showRulers: true,
      showReticle: true,
      eyedropperReturn: true,
      replayGlow: true,
      autoSave: true,
      highContrastBg: false,
    };
  }

  function createDefaultState() {
    const starter = TEMPLATES[1]; // Neon Cyber Dragon
    const cells = starter.cells.slice();
    const strokes = starter.buildReplay
      ? starter.buildReplay(cells)
      : buildReplayStrokesFromGrid(cells);
    return {
      projectName: starter.name,
      cells,
      activeTool: 'pencil',
      previousDrawTool: 'pencil',
      activeColor: '#22D3EE',
      activePaletteKey: 'studio',
      customPaletteColors: PALETTES.studio.colors.slice(),
      recentColors: ['#22D3EE', '#F43F9E', '#A855F7', '#7C3AED', '#1D4ED8', '#E0FFFF', '#4C1D95', '#060711'],
      undoStack: [],
      redoStack: [],
      replayStrokes: strokes,
      zoom: 1, // multiplier relative to fitted base size
      settings: createDefaultSettings(),
      lastSavedAt: Date.now(),
    };
  }

  let saveTimer = null;
  let onSaveStatusChange = null;

  function setSaveStatusListener(cb) {
    onSaveStatusChange = cb;
  }

  function serializeState(state) {
    return {
      version: 1,
      projectName: state.projectName,
      cells: state.cells,
      activeColor: state.activeColor,
      activePaletteKey: state.activePaletteKey,
      customPaletteColors: state.customPaletteColors,
      recentColors: state.recentColors,
      replayStrokes: state.replayStrokes.slice(-600),
      settings: state.settings,
      lastSavedAt: Date.now(),
    };
  }

  function saveStateNow(state) {
    if (!state.settings.autoSave) return;
    try {
      const payload = serializeState(state);
      global.localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      state.lastSavedAt = payload.lastSavedAt;
      if (onSaveStatusChange) onSaveStatusChange('saved', 'Saved locally');
    } catch (err) {
      if (onSaveStatusChange) onSaveStatusChange('unsaved', 'Storage full');
    }
  }

  function scheduleSave(state) {
    if (!state.settings.autoSave) {
      if (onSaveStatusChange) onSaveStatusChange('unsaved', 'Auto-save off');
      return;
    }
    if (onSaveStatusChange) onSaveStatusChange('saving', 'Saving…');
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      saveStateNow(state);
    }, 280);
  }

  function loadState() {
    try {
      const raw = global.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createDefaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.cells) || parsed.cells.length !== CELL_COUNT) {
        return createDefaultState();
      }
      const def = createDefaultState();
      // Gracefully upgrade unmodified legacy v1 starter artwork to Neon Cyber Dragon
      if (
        parsed.projectName === 'Cyber Gem Relic' &&
        Array.isArray(parsed.replayStrokes) &&
        parsed.replayStrokes.length <= 20
      ) {
        return {
          ...def,
          settings: {
            ...createDefaultSettings(),
            ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
          },
        };
      }
      return {
        ...def,
        projectName: typeof parsed.projectName === 'string' && parsed.projectName.trim()
          ? parsed.projectName.trim().slice(0, 42)
          : def.projectName,
        cells: parsed.cells.map((c) => normalizeHex(c)),
        activeColor: normalizeHex(parsed.activeColor) || def.activeColor,
        activePaletteKey: PALETTES[parsed.activePaletteKey] ? parsed.activePaletteKey : 'studio',
        customPaletteColors: Array.isArray(parsed.customPaletteColors) && parsed.customPaletteColors.length
          ? parsed.customPaletteColors.map((c) => normalizeHex(c)).filter(Boolean).slice(0, 24)
          : PALETTES.studio.colors.slice(),
        recentColors: Array.isArray(parsed.recentColors)
          ? parsed.recentColors.map((c) => normalizeHex(c)).filter(Boolean).slice(0, MAX_RECENT_COLORS)
          : [],
        undoStack: [],
        redoStack: [],
        replayStrokes: Array.isArray(parsed.replayStrokes) ? parsed.replayStrokes : [],
        settings: {
          ...createDefaultSettings(),
          ...(parsed.settings && typeof parsed.settings === 'object' ? parsed.settings : {}),
        },
        lastSavedAt: parsed.lastSavedAt || Date.now(),
      };
    } catch (_) {
      return createDefaultState();
    }
  }

  function clearStorage() {
    try {
      global.localStorage.removeItem(STORAGE_KEY);
    } catch (_) {
      // ignore storage errors
    }
  }

  function addRecentColor(state, hex) {
    const clean = normalizeHex(hex);
    if (!clean) return;
    const filtered = state.recentColors.filter((c) => c !== clean);
    filtered.unshift(clean);
    state.recentColors = filtered.slice(0, MAX_RECENT_COLORS);
  }

  function pushStroke(state, stroke) {
    if (!stroke || !stroke.changes || stroke.changes.length === 0) return;
    state.undoStack.push(stroke);
    if (state.undoStack.length > MAX_HISTORY) {
      state.undoStack.shift();
    }
    state.redoStack = [];
    state.replayStrokes.push(stroke);
    if (state.replayStrokes.length > 800) {
      state.replayStrokes.shift();
    }
  }

  function computeStats(state) {
    const colorSet = new Set();
    let filled = 0;
    for (let i = 0; i < CELL_COUNT; i++) {
      const c = state.cells[i];
      if (c) {
        filled++;
        colorSet.add(c);
      }
    }
    return {
      filled,
      total: CELL_COUNT,
      coverage: Math.round((filled / CELL_COUNT) * 100),
      uniqueColors: colorSet.size,
      strokes: state.replayStrokes.length,
      undoCount: state.undoStack.length,
      redoCount: state.redoStack.length,
    };
  }

  global.PixelReplay = global.PixelReplay || {};
  global.PixelReplay.State = {
    GRID_SIZE,
    CELL_COUNT,
    STORAGE_KEY,
    MAX_HISTORY,
    MAX_RECENT_COLORS,
    PALETTES,
    TOOL_META,
    TEMPLATES,
    normalizeHex,
    buildReplayStrokesFromGrid,
    createDefaultState,
    createDefaultSettings,
    loadState,
    saveStateNow,
    scheduleSave,
    setSaveStatusListener,
    clearStorage,
    serializeState,
    addRecentColor,
    pushStroke,
    computeStats,
  };
})(window);
