/* ==========================================================================
   PIXELREPLAY PRO MAX — Studio Application Controller
   Wires Top Nav, Left Toolbar, Right Inspector, Modals, Zoom & Shortcuts
   ========================================================================== */

(function () {
  'use strict';

  const PR = window.PixelReplay;
  const {
    GRID_SIZE,
    CELL_COUNT,
    PALETTES,
    TOOL_META,
    TEMPLATES,
    MAX_RECENT_COLORS,
    normalizeHex,
    buildReplayStrokesFromGrid,
    loadState,
    saveStateNow,
    scheduleSave,
    setSaveStatusListener,
    clearStorage,
    createDefaultState,
    addRecentColor,
    pushStroke,
    computeStats,
  } = PR.State;

  // Boot state from localStorage (or starter showcase sprite)
  let state = loadState();

  // Cached DOM references
  const dom = {
    projectNameInput: document.getElementById('project-name-input'),
    saveStatus: document.getElementById('save-status'),
    saveStatusText: document.getElementById('save-status-text'),

    btnUndo: document.getElementById('btn-undo'),
    btnRedo: document.getElementById('btn-redo'),
    btnTemplates: document.getElementById('btn-templates'),
    btnClear: document.getElementById('btn-clear'),
    btnShortcuts: document.getElementById('btn-shortcuts'),
    btnSettings: document.getElementById('btn-settings'),
    btnExport: document.getElementById('btn-export'),
    btnToggleInspector: document.getElementById('btn-toggle-inspector'),
    btnCloseInspector: document.getElementById('btn-close-inspector'),
    inspectorRight: document.getElementById('inspector-right'),
    drawerBackdrop: document.getElementById('drawer-backdrop'),

    toolBtns: Array.from(document.querySelectorAll('.tool-btn[data-tool]')),
    btnMirror: document.getElementById('btn-mirror'),
    mirrorBadge: document.getElementById('mirror-badge'),
    mirrorIndicator: document.getElementById('mirror-indicator'),
    mirrorIndicatorText: document.getElementById('mirror-indicator-text'),
    btnGridToggle: document.getElementById('btn-grid-toggle'),
    btnZoomIn: document.getElementById('btn-zoom-in'),
    btnZoomOut: document.getElementById('btn-zoom-out'),
    btnZoomReset: document.getElementById('btn-zoom-reset'),
    btnZoomFit: document.getElementById('btn-zoom-fit'),
    btnQuickColor: document.getElementById('btn-quick-color'),
    toolbarColorFill: document.getElementById('toolbar-color-fill'),

    viewport: document.getElementById('viewport'),
    boardFrame: document.getElementById('board-frame'),
    boardStage: document.getElementById('board-stage'),
    pixelGrid: document.getElementById('pixel-grid'),
    boardOverlay: document.getElementById('board-overlay'),
    coordReadout: document.getElementById('coord-readout'),
    axisX: document.getElementById('mirror-axis-x'),
    axisY: document.getElementById('mirror-axis-y'),
    reticleMain: document.getElementById('hover-reticle'),
    reticleMx: document.getElementById('hover-reticle-mx'),
    reticleMy: document.getElementById('hover-reticle-my'),
    reticleMxy: document.getElementById('hover-reticle-mxy'),

    activeHexLabel: document.getElementById('active-hex-label'),
    customColorInput: document.getElementById('custom-color-input'),
    customColorPreview: document.getElementById('custom-color-preview'),
    hexTextInput: document.getElementById('hex-text-input'),
    btnAddSwatch: document.getElementById('btn-add-swatch'),
    paletteSelect: document.getElementById('palette-select'),
    paletteGrid: document.getElementById('palette-grid'),
    recentColorsGrid: document.getElementById('recent-colors-grid'),
    recentCount: document.getElementById('recent-count'),

    toolShortcutChip: document.getElementById('tool-shortcut-chip'),
    toolInfoSvg: document.getElementById('tool-info-svg'),
    toolInfoName: document.getElementById('tool-info-name'),
    toolInfoDesc: document.getElementById('tool-info-desc'),

    statFilled: document.getElementById('stat-filled'),
    statCoverage: document.getElementById('stat-coverage'),
    statColors: document.getElementById('stat-colors'),
    statStrokes: document.getElementById('stat-strokes'),
    statHistory: document.getElementById('stat-history'),
    statSymmetry: document.getElementById('stat-symmetry'),
    coverageBarFill: document.getElementById('coverage-bar-fill'),
    miniPreviewGrid: document.getElementById('mini-preview-grid'),

    // Settings inputs
    settingMirrorMode: document.getElementById('setting-mirror-mode'),
    settingRulers: document.getElementById('setting-rulers'),
    settingReticle: document.getElementById('setting-reticle'),
    settingEyedropperReturn: document.getElementById('setting-eyedropper-return'),
    settingReplayGlow: document.getElementById('setting-replay-glow'),
    settingAutosave: document.getElementById('setting-autosave'),
    settingHighContrastBg: document.getElementById('setting-high-contrast-bg'),
    btnResetStorage: document.getElementById('btn-reset-storage'),

    templatesGrid: document.getElementById('templates-grid'),
    toastContainer: document.getElementById('toast-container'),
  };

  // Toast helper
  let toastTimeout = null;
  function showToast(message, tone) {
    const el = document.createElement('div');
    el.className = 'toast' + (tone ? ` is-${tone}` : '');
    el.textContent = message;
    dom.toastContainer.textContent = '';
    dom.toastContainer.appendChild(el);

    if (toastTimeout) clearTimeout(toastTimeout);
    toastTimeout = setTimeout(() => {
      el.classList.add('is-out');
      setTimeout(() => el.remove(), 220);
    }, 2200);
  }

  // Save status indicator
  setSaveStatusListener((status, label) => {
    dom.saveStatus.classList.remove('is-saved', 'is-saving', 'is-unsaved');
    dom.saveStatus.classList.add(`is-${status}`);
    dom.saveStatusText.textContent = label;
  });

  // Instantiate Core 16×16 DOM Pixel Engine
  const engine = new PR.PixelEngine({
    gridEl: dom.pixelGrid,
    overlayEl: dom.boardOverlay,
    miniPreviewEl: dom.miniPreviewGrid,
    coordReadoutEl: dom.coordReadout,
    axisXEl: dom.axisX,
    axisYEl: dom.axisY,
    reticleMain: dom.reticleMain,
    reticleMx: dom.reticleMx,
    reticleMy: dom.reticleMy,
    reticleMxy: dom.reticleMxy,
    state,
    callbacks: {
      onCommit() {
        renderRecentColors();
        updateStats();
        updateHistoryButtons();
        replay.syncTimeline(true);
        scheduleSave(state);
      },
      onSampleColor(hex) {
        setActiveColor(hex, true);
        showToast(`Sampled ${hex}`, 'cyan');
        if (state.settings.eyedropperReturn) {
          setActiveTool(state.previousDrawTool || 'pencil');
        }
      },
      onSampleEmpty() {
        showToast('Transparent cell — no color sampled');
      },
      onBlockedEdit() {
        showToast('Exit Replay Mode to continue editing', 'cyan');
      },
    },
  });

  // Instantiate Time-Lapse Replay Engine
  const replay = new PR.ReplayController({
    state,
    engine,
    ui: {
      boardStage: dom.boardStage,
      banner: document.getElementById('replay-banner'),
      stageLabel: document.getElementById('replay-stage-label'),
      exitBtn: document.getElementById('btn-exit-replay'),
      playBtn: document.getElementById('btn-replay-play'),
      playIconUse: document.querySelector('#replay-play-icon use'),
      resetBtn: document.getElementById('btn-replay-reset'),
      prevBtn: document.getElementById('btn-replay-prev'),
      nextBtn: document.getElementById('btn-replay-next'),
      loopBtn: document.getElementById('btn-replay-loop'),
      scrubber: document.getElementById('replay-scrubber'),
      timelineFill: document.getElementById('timeline-fill'),
      ticks: document.getElementById('timeline-ticks'),
      stepText: document.getElementById('replay-step-text'),
      percentText: document.getElementById('replay-percent-text'),
      speedBtns: Array.from(document.querySelectorAll('.speed-btn')),
    },
    callbacks: {
      onEmpty() {
        showToast('Draw some pixels first to replay');
      },
    },
  });

  // Instantiate Export Manager
  const exporter = new PR.ExportManager({
    state,
    ui: {
      previewStage: document.getElementById('export-preview-stage'),
      previewGrid: document.getElementById('export-preview-grid'),
      dimensionsLabel: document.getElementById('export-dimensions-label'),
      formatLabel: document.getElementById('export-format-label'),
      formatBtns: Array.from(document.querySelectorAll('[data-export-format]')),
      bgBtns: Array.from(document.querySelectorAll('[data-export-bg]')),
      scaleGroup: document.getElementById('export-scale-group'),
      scaleSelect: document.getElementById('export-scale-select'),
      bgGroup: document.getElementById('export-bg-group'),
      gridRow: document.getElementById('export-grid-row'),
      gridCheckbox: document.getElementById('export-include-grid'),
      downloadBtn: document.getElementById('btn-export-download'),
      downloadText: document.getElementById('export-download-text'),
      copyBtn: document.getElementById('btn-export-copy'),
      importInput: document.getElementById('import-json-input'),
    },
    callbacks: {
      onNotify: showToast,
      onImport(imported) {
        replay.exitReplayMode();
        state.projectName = imported.projectName;
        state.cells = imported.cells.slice();
        state.undoStack = [];
        state.redoStack = [];
        state.replayStrokes = imported.replayStrokes.length
          ? imported.replayStrokes
          : buildReplayStrokesFromGrid(state.cells);
        if (imported.recentColors) state.recentColors = imported.recentColors;
        dom.projectNameInput.value = state.projectName;
        engine.renderAll(state.cells);
        renderRecentColors();
        updateStats();
        updateHistoryButtons();
        replay.syncTimeline(true);
        scheduleSave(state);
        closeModal('modal-export');
        showToast(`Imported "${state.projectName}"`, 'cyan');
      },
    },
  });

  /* ========================================================================
     UI RENDERERS & STATE SYNCHRONIZERS
     ======================================================================== */

  function setActiveTool(tool) {
    if (!TOOL_META[tool]) return;
    if (tool === 'pencil' || tool === 'eraser' || tool === 'bucket') {
      state.previousDrawTool = tool;
    }
    state.activeTool = tool;
    engine.setToolCursor(tool);

    dom.toolBtns.forEach((btn) => {
      const isMatch = btn.dataset.tool === tool;
      btn.classList.toggle('is-active', isMatch);
      btn.setAttribute('aria-pressed', String(isMatch));
    });

    const meta = TOOL_META[tool];
    dom.toolInfoName.textContent = meta.name;
    dom.toolInfoDesc.textContent = meta.desc;
    dom.toolShortcutChip.textContent = meta.key;
    dom.toolInfoSvg.querySelector('use').setAttribute('href', meta.icon);
  }

  function setActiveColor(hex, recordRecent) {
    const clean = normalizeHex(hex);
    if (!clean) return;
    state.activeColor = clean;

    dom.toolbarColorFill.style.backgroundColor = clean;
    dom.customColorPreview.style.backgroundColor = clean;
    dom.customColorInput.value = clean.toLowerCase();
    dom.activeHexLabel.textContent = clean;
    if (document.activeElement !== dom.hexTextInput) {
      dom.hexTextInput.value = clean.slice(1);
    }

    if (recordRecent) {
      addRecentColor(state, clean);
      renderRecentColors();
    }

    // Highlight matching swatch
    highlightActiveSwatches();
    scheduleSave(state);
  }

  function highlightActiveSwatches() {
    const active = state.activeColor.toUpperCase();
    document.querySelectorAll('.swatch-btn[data-color]').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.color === active);
    });
  }

  function getActivePaletteColors() {
    if (state.activePaletteKey === 'studio') {
      return state.customPaletteColors;
    }
    const pal = PALETTES[state.activePaletteKey];
    return pal ? pal.colors : state.customPaletteColors;
  }

  function renderPalette() {
    const colors = getActivePaletteColors();
    const frag = document.createDocumentFragment();
    colors.forEach((hex, idx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn';
      btn.style.backgroundColor = hex;
      btn.dataset.color = hex;
      btn.title = `${hex}${idx < 9 ? ` (Key ${idx + 1})` : ''}`;
      btn.setAttribute('aria-label', `Select color ${hex}`);
      btn.addEventListener('click', () => {
        setActiveColor(hex, false);
        if (state.activeTool === 'eraser') setActiveTool('pencil');
      });
      frag.appendChild(btn);
    });
    dom.paletteGrid.textContent = '';
    dom.paletteGrid.appendChild(frag);
    highlightActiveSwatches();
  }

  function renderRecentColors() {
    const frag = document.createDocumentFragment();
    const list = state.recentColors.slice(0, MAX_RECENT_COLORS);
    dom.recentCount.textContent = `${list.length} / ${MAX_RECENT_COLORS}`;

    for (let i = 0; i < MAX_RECENT_COLORS; i++) {
      const btn = document.createElement('button');
      btn.type = 'button';
      const hex = list[i];
      if (hex) {
        btn.className = 'swatch-btn';
        btn.style.backgroundColor = hex;
        btn.dataset.color = hex;
        btn.title = `Recent: ${hex}`;
        btn.setAttribute('aria-label', `Select recent color ${hex}`);
        btn.addEventListener('click', () => {
          setActiveColor(hex, false);
          if (state.activeTool === 'eraser') setActiveTool('pencil');
        });
      } else {
        btn.className = 'swatch-btn is-empty';
        btn.disabled = true;
        btn.setAttribute('aria-label', 'Empty recent slot');
      }
      frag.appendChild(btn);
    }

    dom.recentColorsGrid.textContent = '';
    dom.recentColorsGrid.appendChild(frag);
    highlightActiveSwatches();
  }

  function applyMirrorMode(mode) {
    state.settings.mirrorMode = mode;
    dom.settingMirrorMode.value = mode;
    const active = mode !== 'off';
    const labelMap = { off: 'OFF', x: 'X', y: 'Y', xy: 'XY' };
    const fullMap = { off: 'Off', x: 'Horizontal (X)', y: 'Vertical (Y)', xy: 'Quad (XY)' };

    dom.mirrorBadge.textContent = labelMap[mode] || 'OFF';
    dom.btnMirror.classList.toggle('is-active-cyan', active);
    dom.btnMirror.setAttribute('aria-pressed', String(active));

    dom.mirrorIndicator.classList.toggle('is-hidden', !active);
    dom.mirrorIndicatorText.textContent = `MIRROR ${labelMap[mode]}`;
    dom.statSymmetry.textContent = `Symmetry: ${fullMap[mode]}`;

    engine.updateMirrorGuides();
    scheduleSave(state);
  }

  function cycleMirrorMode() {
    const order = ['off', 'x', 'y', 'xy'];
    const next = order[(order.indexOf(state.settings.mirrorMode) + 1) % order.length];
    applyMirrorMode(next);
    const names = {
      off: 'Mirror Mode: Off',
      x: 'Mirror Mode: Horizontal (X)',
      y: 'Mirror Mode: Vertical (Y)',
      xy: 'Mirror Mode: Quad 4-Way (XY)',
    };
    showToast(names[next], next === 'off' ? null : 'cyan');
  }

  function applyGridVisibility(show) {
    state.settings.showGrid = Boolean(show);
    dom.btnGridToggle.classList.toggle('is-active', state.settings.showGrid);
    dom.btnGridToggle.setAttribute('aria-pressed', String(state.settings.showGrid));
    engine.setShowGrid(state.settings.showGrid);
    scheduleSave(state);
  }

  function applySettingsToUI() {
    dom.settingMirrorMode.value = state.settings.mirrorMode;
    dom.settingRulers.checked = Boolean(state.settings.showRulers);
    dom.settingReticle.checked = Boolean(state.settings.showReticle);
    dom.settingEyedropperReturn.checked = Boolean(state.settings.eyedropperReturn);
    dom.settingReplayGlow.checked = Boolean(state.settings.replayGlow);
    dom.settingAutosave.checked = Boolean(state.settings.autoSave);
    dom.settingHighContrastBg.checked = Boolean(state.settings.highContrastBg);

    dom.boardFrame.classList.toggle('hide-rulers', !state.settings.showRulers);
    document.body.classList.toggle('high-contrast-bg', Boolean(state.settings.highContrastBg));
    applyMirrorMode(state.settings.mirrorMode);
    applyGridVisibility(state.settings.showGrid);
  }

  function updateStats() {
    const s = computeStats(state);
    dom.statFilled.textContent = String(s.filled);
    dom.statCoverage.textContent = `${s.coverage}%`;
    dom.statColors.textContent = String(s.uniqueColors);
    dom.statStrokes.textContent = String(s.strokes);
    dom.statHistory.textContent = `Undo ${s.undoCount} · Redo ${s.redoCount}`;
    dom.coverageBarFill.style.width = `${s.coverage}%`;
  }

  function updateHistoryButtons() {
    dom.btnUndo.disabled = state.undoStack.length === 0;
    dom.btnRedo.disabled = state.redoStack.length === 0;
  }

  /* ========================================================================
     UNDO / REDO / CLEAR / TEMPLATES
     ======================================================================== */

  function performUndo() {
    if (replay.isReplayMode) replay.exitReplayMode();
    if (state.undoStack.length === 0) return;

    const stroke = state.undoStack.pop();
    for (let i = stroke.changes.length - 1; i >= 0; i--) {
      const ch = stroke.changes[i];
      state.cells[ch.index] = ch.from || null;
    }
    state.redoStack.push(stroke);
    engine.renderAll(state.cells);
    updateStats();
    updateHistoryButtons();
    scheduleSave(state);
  }

  function performRedo() {
    if (replay.isReplayMode) replay.exitReplayMode();
    if (state.redoStack.length === 0) return;

    const stroke = state.redoStack.pop();
    for (let i = 0; i < stroke.changes.length; i++) {
      const ch = stroke.changes[i];
      state.cells[ch.index] = ch.to || null;
    }
    state.undoStack.push(stroke);
    engine.renderAll(state.cells);
    updateStats();
    updateHistoryButtons();
    scheduleSave(state);
  }

  function clearCanvas() {
    replay.exitReplayMode();
    const changes = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      if (state.cells[i] !== null) {
        changes.push({ index: i, from: state.cells[i], to: null });
        state.cells[i] = null;
      }
    }
    if (changes.length === 0) {
      showToast('Canvas is already empty');
      return;
    }

    pushStroke(state, {
      tool: 'clear',
      color: null,
      timestamp: Date.now(),
      changes,
    });
    engine.renderAll(state.cells);
    updateStats();
    updateHistoryButtons();
    replay.syncTimeline(true);
    scheduleSave(state);
    showToast('Canvas cleared (Undo to restore)', 'purple');
  }

  function loadTemplate(template) {
    replay.exitReplayMode();
    state.projectName = template.id === 'blank' ? 'Untitled Pixel Art' : template.name;
    state.cells = template.cells.slice();
    state.undoStack = [];
    state.redoStack = [];
    state.replayStrokes = template.id === 'blank'
      ? []
      : template.buildReplay
        ? template.buildReplay(state.cells)
        : buildReplayStrokesFromGrid(state.cells);

    // Seed recent colors from template palette
    const unique = [];
    for (let i = 0; i < CELL_COUNT; i++) {
      const c = state.cells[i];
      if (c && !unique.includes(c)) unique.push(c);
    }
    if (unique.length) {
      state.recentColors = unique.slice(0, MAX_RECENT_COLORS);
      setActiveColor(unique[0], false);
    }

    dom.projectNameInput.value = state.projectName;
    engine.renderAll(state.cells);
    renderRecentColors();
    updateStats();
    updateHistoryButtons();
    replay.syncTimeline(true);
    scheduleSave(state);
    closeModal('modal-templates');
    showToast(`Loaded "${state.projectName}"`, 'cyan');
  }

  function renderTemplatesModal() {
    const frag = document.createDocumentFragment();
    TEMPLATES.forEach((tpl) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'template-card';

      const thumb = document.createElement('div');
      thumb.className = 'template-thumb';
      for (let i = 0; i < CELL_COUNT; i++) {
        const cell = document.createElement('div');
        if (tpl.cells[i]) cell.style.backgroundColor = tpl.cells[i];
        thumb.appendChild(cell);
      }

      const name = document.createElement('div');
      name.className = 'template-name';
      name.textContent = tpl.name;

      const meta = document.createElement('div');
      meta.className = 'template-meta';
      meta.textContent = tpl.meta;

      card.appendChild(thumb);
      card.appendChild(name);
      card.appendChild(meta);
      card.addEventListener('click', () => loadTemplate(tpl));
      frag.appendChild(card);
    });
    dom.templatesGrid.textContent = '';
    dom.templatesGrid.appendChild(frag);
  }

  /* ========================================================================
     RESPONSIVE ZOOM & BOARD SIZING
     ======================================================================== */

  const ZOOM_LEVELS = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5];
  let baseBoardSize = 464;

  function computeFitBoardSize() {
    const rect = dom.viewport.getBoundingClientRect();
    const rulerPad = state.settings.showRulers ? 42 : 0;
    const availW = Math.max(220, rect.width - 52 - rulerPad);
    const availH = Math.max(220, rect.height - 48 - rulerPad);
    const raw = Math.min(availW, availH, 544);
    // Snap to exact multiple of 16 for ultra-crisp integer pixel cell boundaries
    return Math.max(224, Math.floor(raw / GRID_SIZE) * GRID_SIZE);
  }

  function applyBoardSize() {
    const size = Math.max(192, Math.round((baseBoardSize * state.zoom) / GRID_SIZE) * GRID_SIZE);
    document.documentElement.style.setProperty('--board-size', `${size}px`);
    dom.btnZoomReset.textContent = `${Math.round(state.zoom * 100)}%`;
    dom.btnZoomOut.disabled = state.zoom <= ZOOM_LEVELS[0];
    dom.btnZoomIn.disabled = state.zoom >= ZOOM_LEVELS[ZOOM_LEVELS.length - 1];
  }

  function fitZoom() {
    baseBoardSize = computeFitBoardSize();
    state.zoom = 1;
    applyBoardSize();
  }

  function stepZoom(delta) {
    let idx = ZOOM_LEVELS.findIndex((z) => Math.abs(z - state.zoom) < 0.01);
    if (idx === -1) idx = 2;
    const nextIdx = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, idx + delta));
    state.zoom = ZOOM_LEVELS[nextIdx];
    applyBoardSize();
  }

  /* ========================================================================
     MODALS & MOBILE DRAWER
     ======================================================================== */

  function openModal(id) {
    const modal = document.getElementById(id);
    if (!modal) return;
    if (id === 'modal-export') exporter.refreshPreview();
    if (id === 'modal-templates' && dom.templatesGrid.children.length === 0) renderTemplatesModal();
    modal.hidden = false;
  }

  function closeModal(id) {
    const modal = document.getElementById(id);
    if (modal) modal.hidden = true;
  }

  function closeAllModals() {
    document.querySelectorAll('.modal-backdrop').forEach((m) => (m.hidden = true));
  }

  function setInspectorDrawer(open) {
    dom.inspectorRight.classList.toggle('is-open', open);
    dom.drawerBackdrop.hidden = !open;
  }

  /* ========================================================================
     EVENT WIRING
     ======================================================================== */

  function bindEvents() {
    // Project name editing
    dom.projectNameInput.addEventListener('input', (e) => {
      state.projectName = e.target.value.slice(0, 42);
      scheduleSave(state);
    });
    dom.projectNameInput.addEventListener('blur', () => {
      const cleaned = dom.projectNameInput.value.trim();
      state.projectName = cleaned || 'Untitled Pixel Art';
      dom.projectNameInput.value = state.projectName;
      scheduleSave(state);
    });
    dom.projectNameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') dom.projectNameInput.blur();
    });

    // Top bar actions
    dom.btnUndo.addEventListener('click', performUndo);
    dom.btnRedo.addEventListener('click', performRedo);
    dom.btnClear.addEventListener('click', clearCanvas);
    dom.btnTemplates.addEventListener('click', () => openModal('modal-templates'));
    dom.btnShortcuts.addEventListener('click', () => openModal('modal-shortcuts'));
    dom.btnSettings.addEventListener('click', () => openModal('modal-settings'));
    dom.btnExport.addEventListener('click', () => openModal('modal-export'));

    // Mobile drawer
    dom.btnToggleInspector.addEventListener('click', () => {
      setInspectorDrawer(!dom.inspectorRight.classList.contains('is-open'));
    });
    dom.btnCloseInspector.addEventListener('click', () => setInspectorDrawer(false));
    dom.drawerBackdrop.addEventListener('click', () => setInspectorDrawer(false));

    // Left toolbar tools
    dom.toolBtns.forEach((btn) => {
      btn.addEventListener('click', () => setActiveTool(btn.dataset.tool));
    });
    dom.btnMirror.addEventListener('click', cycleMirrorMode);
    dom.btnGridToggle.addEventListener('click', () => applyGridVisibility(!state.settings.showGrid));
    dom.btnZoomIn.addEventListener('click', () => stepZoom(1));
    dom.btnZoomOut.addEventListener('click', () => stepZoom(-1));
    dom.btnZoomReset.addEventListener('click', fitZoom);
    dom.btnZoomFit.addEventListener('click', fitZoom);
    dom.btnQuickColor.addEventListener('click', () => {
      if (window.innerWidth <= 860) setInspectorDrawer(true);
      dom.customColorInput.click();
    });

    // Color Studio
    dom.customColorInput.addEventListener('input', (e) => {
      setActiveColor(e.target.value, false);
      if (state.activeTool === 'eraser') setActiveTool('pencil');
    });
    dom.customColorInput.addEventListener('change', (e) => {
      setActiveColor(e.target.value, true);
    });

    dom.hexTextInput.addEventListener('input', (e) => {
      const val = e.target.value.replace(/[^0-9a-fA-F]/g, '').toUpperCase();
      e.target.value = val;
      if (val.length === 6) {
        setActiveColor('#' + val, false);
      }
    });
    dom.hexTextInput.addEventListener('blur', () => {
      const norm = normalizeHex(dom.hexTextInput.value);
      dom.hexTextInput.value = (norm || state.activeColor).slice(1);
    });

    dom.btnAddSwatch.addEventListener('click', () => {
      const clean = normalizeHex(state.activeColor);
      if (!clean) return;
      state.activePaletteKey = 'studio';
      dom.paletteSelect.value = 'studio';
      if (!state.customPaletteColors.includes(clean)) {
        if (state.customPaletteColors.length >= 24) {
          state.customPaletteColors.shift();
        }
        state.customPaletteColors.push(clean);
        renderPalette();
        scheduleSave(state);
        showToast(`Added ${clean} to palette`, 'purple');
      } else {
        showToast(`${clean} is already in palette`);
      }
    });

    dom.paletteSelect.addEventListener('change', (e) => {
      state.activePaletteKey = e.target.value;
      renderPalette();
      scheduleSave(state);
    });

    // Settings
    dom.settingMirrorMode.addEventListener('change', (e) => applyMirrorMode(e.target.value));
    dom.settingRulers.addEventListener('change', (e) => {
      state.settings.showRulers = e.target.checked;
      dom.boardFrame.classList.toggle('hide-rulers', !state.settings.showRulers);
      fitZoom();
      scheduleSave(state);
    });
    dom.settingReticle.addEventListener('change', (e) => {
      state.settings.showReticle = e.target.checked;
      scheduleSave(state);
    });
    dom.settingEyedropperReturn.addEventListener('change', (e) => {
      state.settings.eyedropperReturn = e.target.checked;
      scheduleSave(state);
    });
    dom.settingReplayGlow.addEventListener('change', (e) => {
      state.settings.replayGlow = e.target.checked;
      scheduleSave(state);
    });
    dom.settingAutosave.addEventListener('change', (e) => {
      state.settings.autoSave = e.target.checked;
      if (state.settings.autoSave) {
        saveStateNow(state);
      } else {
        dom.saveStatus.classList.remove('is-saved', 'is-saving');
        dom.saveStatus.classList.add('is-unsaved');
        dom.saveStatusText.textContent = 'Auto-save off';
      }
    });
    dom.settingHighContrastBg.addEventListener('change', (e) => {
      state.settings.highContrastBg = e.target.checked;
      document.body.classList.toggle('high-contrast-bg', state.settings.highContrastBg);
      scheduleSave(state);
    });
    dom.btnResetStorage.addEventListener('click', () => {
      clearStorage();
      replay.exitReplayMode();
      const fresh = createDefaultState();
      Object.assign(state, fresh);
      dom.projectNameInput.value = state.projectName;
      dom.paletteSelect.value = state.activePaletteKey;
      engine.renderAll(state.cells);
      setActiveColor(state.activeColor, false);
      setActiveTool(state.activeTool);
      renderPalette();
      renderRecentColors();
      applySettingsToUI();
      updateStats();
      updateHistoryButtons();
      replay.syncTimeline(true);
      fitZoom();
      closeModal('modal-settings');
      saveStateNow(state);
      showToast('Studio reset to default showcase', 'cyan');
    });

    // Modal close handlers
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.dataset.closeModal));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) backdrop.hidden = true;
      });
    });

    // Window resize recalculates optimal fitted canvas size
    let resizeTimer = null;
    window.addEventListener('resize', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        baseBoardSize = computeFitBoardSize();
        applyBoardSize();
      }, 90);
    });

    // Ctrl + Mouse wheel zoom on viewport
    dom.viewport.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        stepZoom(e.deltaY < 0 ? 1 : -1);
      },
      { passive: false }
    );

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      const target = e.target;
      const isTyping =
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT');

      if (e.key === 'Escape') {
        closeAllModals();
        setInspectorDrawer(false);
        return;
      }

      if (isTyping) return;

      const mod = e.ctrlKey || e.metaKey;

      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) performRedo();
        else performUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        performRedo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'e') {
        e.preventDefault();
        openModal('modal-export');
        return;
      }

      if (mod || e.altKey) return;

      const key = e.key.toLowerCase();
      if (key === 'p' || key === 'b') {
        setActiveTool('pencil');
      } else if (key === 'e') {
        setActiveTool('eraser');
      } else if (key === 'g') {
        setActiveTool('bucket');
      } else if (key === 'i') {
        setActiveTool('eyedropper');
      } else if (key === 'm') {
        cycleMirrorMode();
      } else if (key === 'h' || key === '#') {
        applyGridVisibility(!state.settings.showGrid);
      } else if (key === '+' || key === '=') {
        stepZoom(1);
      } else if (key === '-' || key === '_') {
        stepZoom(-1);
      } else if (key === '0') {
        fitZoom();
      } else if (key === ' ') {
        e.preventDefault();
        replay.togglePlay();
      } else if (e.key === '?') {
        openModal('modal-shortcuts');
      } else if (/^[1-9]$/.test(key)) {
        const idx = parseInt(key, 10) - 1;
        const colors = getActivePaletteColors();
        if (colors[idx]) {
          setActiveColor(colors[idx], false);
          if (state.activeTool === 'eraser') setActiveTool('pencil');
        }
      }
    });
  }

  /* ========================================================================
     INITIALIZE STUDIO
     ======================================================================== */

  function init() {
    dom.projectNameInput.value = state.projectName;
    dom.paletteSelect.value = state.activePaletteKey;

    renderPalette();
    renderRecentColors();
    setActiveColor(state.activeColor, false);
    setActiveTool(state.activeTool);
    applySettingsToUI();
    updateStats();
    updateHistoryButtons();
    replay.syncTimeline(true);
    bindEvents();

    // Compute initial crisp fitted board size after layout
    fitZoom();
    saveStateNow(state);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
