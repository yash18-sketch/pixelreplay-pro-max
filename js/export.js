/* ==========================================================================
   PIXELREPLAY PRO MAX — Multi-Format Export & Project Import
   PNG (offscreen rasterizer only — zero DOM canvas in workspace)
   SVG (pure vector) · CSS (box-shadow art) · JSON (project + replay)
   ========================================================================== */

(function (global) {
  'use strict';

  const { GRID_SIZE, CELL_COUNT, serializeState, normalizeHex } = global.PixelReplay.State;

  class ExportManager {
    constructor(options) {
      this.state = options.state;
      this.ui = options.ui;
      this.callbacks = options.callbacks || {};

      this.format = 'png';
      this.scale = 16;
      this.bg = 'transparent';
      this.includeGrid = false;

      this.previewCells = [];
      this.buildPreviewGrid();
      this.bindUI();
    }

    buildPreviewGrid() {
      const frag = document.createDocumentFragment();
      this.previewCells = new Array(CELL_COUNT);
      for (let i = 0; i < CELL_COUNT; i++) {
        const cell = document.createElement('div');
        this.previewCells[i] = cell;
        frag.appendChild(cell);
      }
      this.ui.previewGrid.textContent = '';
      this.ui.previewGrid.appendChild(frag);
    }

    bindUI() {
      this.ui.formatBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.format = btn.dataset.exportFormat;
          this.syncControls();
        });
      });

      this.ui.bgBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          this.bg = btn.dataset.exportBg;
          this.syncControls();
        });
      });

      this.ui.scaleSelect.addEventListener('change', (e) => {
        this.scale = parseInt(e.target.value, 10) || 16;
        this.syncControls();
      });

      this.ui.gridCheckbox.addEventListener('change', (e) => {
        this.includeGrid = e.target.checked;
        this.syncControls();
      });

      this.ui.downloadBtn.addEventListener('click', () => this.download());
      this.ui.copyBtn.addEventListener('click', () => this.copyOutput());
      this.ui.importInput.addEventListener('change', (e) => this.handleImport(e));
    }

    refreshPreview() {
      for (let i = 0; i < CELL_COUNT; i++) {
        this.previewCells[i].style.backgroundColor = this.state.cells[i] || '';
      }
      this.syncControls();
    }

    syncControls() {
      this.ui.formatBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.exportFormat === this.format));
      this.ui.bgBtns.forEach((b) => b.classList.toggle('is-active', b.dataset.exportBg === this.bg));

      this.ui.previewStage.classList.remove('bg-dark', 'bg-light');
      if (this.bg === 'dark') this.ui.previewStage.classList.add('bg-dark');
      if (this.bg === 'light') this.ui.previewStage.classList.add('bg-light');

      this.ui.previewGrid.classList.toggle('with-grid', this.includeGrid && (this.format === 'png' || this.format === 'svg'));

      const isRasterOrVec = this.format === 'png' || this.format === 'svg';
      this.ui.scaleGroup.hidden = !isRasterOrVec;
      this.ui.bgGroup.hidden = !isRasterOrVec;
      this.ui.gridRow.hidden = !isRasterOrVec;

      const dim = GRID_SIZE * this.scale;
      this.ui.dimensionsLabel.textContent = isRasterOrVec
        ? `${dim} × ${dim} px`
        : this.format === 'css'
          ? '16 × 16 CSS box-shadow'
          : `${this.state.replayStrokes.length} replay strokes`;
      this.ui.formatLabel.textContent = this.format.toUpperCase();
      this.ui.downloadText.textContent = `Download ${this.format.toUpperCase()}`;
    }

    getSlugName() {
      const raw = (this.state.projectName || 'pixelreplay-art').toLowerCase();
      const slug = raw.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      return slug || 'pixelreplay-art';
    }

    getBgColor() {
      if (this.bg === 'dark') return '#0c0d14';
      if (this.bg === 'light') return '#ffffff';
      return null;
    }

    buildSVG() {
      const px = this.scale;
      const size = GRID_SIZE * px;
      const bg = this.getBgColor();
      const parts = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`,
      ];
      if (bg) {
        parts.push(`  <rect width="${size}" height="${size}" fill="${bg}" />`);
      }
      for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
          const color = this.state.cells[y * GRID_SIZE + x];
          if (!color) continue;
          parts.push(`  <rect x="${x * px}" y="${y * px}" width="${px}" height="${px}" fill="${color}" />`);
        }
      }
      if (this.includeGrid && px >= 2) {
        const stroke = this.bg === 'light' ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.12)';
        parts.push(`  <g stroke="${stroke}" stroke-width="1">`);
        for (let i = 1; i < GRID_SIZE; i++) {
          const p = i * px + 0.5;
          parts.push(`    <line x1="${p}" y1="0" x2="${p}" y2="${size}" />`);
          parts.push(`    <line x1="0" y1="${p}" x2="${size}" y2="${p}" />`);
        }
        parts.push('  </g>');
      }
      parts.push('</svg>');
      return parts.join('\n');
    }

    buildCSS() {
      const shadows = [];
      for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
          const color = this.state.cells[y * GRID_SIZE + x];
          if (!color) continue;
          shadows.push(`    ${x + 1}em ${y + 1}em 0 ${color}`);
        }
      }
      return [
        `/* Generated by PixelReplay PRO MAX — ${this.state.projectName} */`,
        '.pixel-art {',
        '  font-size: 10px; /* Scale pixel unit here */',
        '  width: 1em;',
        '  height: 1em;',
        '  position: relative;',
        '}',
        '.pixel-art::after {',
        '  content: "";',
        '  position: absolute;',
        '  top: -1em;',
        '  left: -1em;',
        '  width: 1em;',
        '  height: 1em;',
        '  box-shadow:',
        shadows.length ? shadows.join(',\n') + ';' : '    none;',
        '}',
      ].join('\n');
    }

    buildJSON() {
      return JSON.stringify(serializeState(this.state), null, 2);
    }

    downloadBlob(blob, filename) {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    downloadPNG() {
      // Strictly offscreen temporary rasterizer invoked only on PNG export (zero canvas in workspace)
      const px = this.scale;
      const size = GRID_SIZE * px;
      const offscreen = document.createElement('canvas');
      offscreen.width = size;
      offscreen.height = size;
      const ctx = offscreen.getContext('2d');
      ctx.imageSmoothingEnabled = false;

      const bg = this.getBgColor();
      if (bg) {
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, size, size);
      }

      for (let y = 0; y < GRID_SIZE; y++) {
        for (let x = 0; x < GRID_SIZE; x++) {
          const color = this.state.cells[y * GRID_SIZE + x];
          if (!color) continue;
          ctx.fillStyle = color;
          ctx.fillRect(x * px, y * px, px, px);
        }
      }

      if (this.includeGrid && px >= 4) {
        ctx.strokeStyle = this.bg === 'light' ? 'rgba(15,23,42,0.16)' : 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let i = 1; i < GRID_SIZE; i++) {
          const p = i * px + 0.5;
          ctx.moveTo(p, 0);
          ctx.lineTo(p, size);
          ctx.moveTo(0, p);
          ctx.lineTo(size, p);
        }
        ctx.stroke();
      }

      const filename = `${this.getSlugName()}-${size}x${size}.png`;
      if (offscreen.toBlob) {
        offscreen.toBlob((blob) => {
          if (blob) {
            this.downloadBlob(blob, filename);
            if (this.callbacks.onNotify) this.callbacks.onNotify(`Exported ${filename}`, 'cyan');
          }
        }, 'image/png');
      } else {
        const a = document.createElement('a');
        a.href = offscreen.toDataURL('image/png');
        a.download = filename;
        a.click();
        if (this.callbacks.onNotify) this.callbacks.onNotify(`Exported ${filename}`, 'cyan');
      }
    }

    download() {
      const slug = this.getSlugName();
      if (this.format === 'png') {
        this.downloadPNG();
        return;
      }
      if (this.format === 'svg') {
        this.downloadBlob(new Blob([this.buildSVG()], { type: 'image/svg+xml;charset=utf-8' }), `${slug}.svg`);
        if (this.callbacks.onNotify) this.callbacks.onNotify(`Exported ${slug}.svg`, 'cyan');
        return;
      }
      if (this.format === 'css') {
        this.downloadBlob(new Blob([this.buildCSS()], { type: 'text/css;charset=utf-8' }), `${slug}.css`);
        if (this.callbacks.onNotify) this.callbacks.onNotify(`Exported ${slug}.css`, 'purple');
        return;
      }
      if (this.format === 'json') {
        this.downloadBlob(new Blob([this.buildJSON()], { type: 'application/json;charset=utf-8' }), `${slug}.pixelreplay.json`);
        if (this.callbacks.onNotify) this.callbacks.onNotify(`Exported project JSON`, 'purple');
      }
    }

    async copyOutput() {
      let text = '';
      let label = 'SVG';
      if (this.format === 'svg' || this.format === 'png') {
        text = this.buildSVG();
        label = 'SVG markup';
      } else if (this.format === 'css') {
        text = this.buildCSS();
        label = 'CSS box-shadow';
      } else {
        text = this.buildJSON();
        label = 'JSON project';
      }

      try {
        await navigator.clipboard.writeText(text);
        if (this.callbacks.onNotify) this.callbacks.onNotify(`Copied ${label} to clipboard`, 'cyan');
      } catch (_) {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
        if (this.callbacks.onNotify) this.callbacks.onNotify(`Copied ${label} to clipboard`, 'cyan');
      }
    }

    handleImport(e) {
      const file = e.target.files && e.target.files[0];
      e.target.value = '';
      if (!file) return;

      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (!parsed || !Array.isArray(parsed.cells) || parsed.cells.length !== CELL_COUNT) {
            throw new Error('Invalid grid format');
          }
          const sanitized = {
            projectName: typeof parsed.projectName === 'string' ? parsed.projectName.slice(0, 42) : 'Imported Sprite',
            cells: parsed.cells.map((c) => normalizeHex(c)),
            replayStrokes: Array.isArray(parsed.replayStrokes) ? parsed.replayStrokes : [],
            recentColors: Array.isArray(parsed.recentColors)
              ? parsed.recentColors.map((c) => normalizeHex(c)).filter(Boolean).slice(0, 12)
              : null,
          };
          if (this.callbacks.onImport) this.callbacks.onImport(sanitized);
        } catch (_) {
          if (this.callbacks.onNotify) this.callbacks.onNotify('Could not import — invalid JSON file', 'purple');
        }
      };
      reader.readAsText(file);
    }
  }

  global.PixelReplay = global.PixelReplay || {};
  global.PixelReplay.ExportManager = ExportManager;
})(window);
