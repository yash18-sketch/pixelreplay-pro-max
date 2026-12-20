/* ==========================================================================
   PIXELREPLAY PRO MAX — Core 16×16 DOM Pixel Art Engine
   Strictly 256 DOM elements · Single-container Pointer Events delegation
   Bresenham line interpolation · Mirror Symmetry (X / Y / XY) · BFS Fill
   ========================================================================== */

(function (global) {
  'use strict';

  const { GRID_SIZE, CELL_COUNT } = global.PixelReplay.State;

  class PixelEngine {
    constructor(options) {
      this.gridEl = options.gridEl;
      this.overlayEl = options.overlayEl;
      this.miniPreviewEl = options.miniPreviewEl;
      this.coordReadoutEl = options.coordReadoutEl;
      this.axisXEl = options.axisXEl;
      this.axisYEl = options.axisYEl;
      this.reticles = {
        main: options.reticleMain,
        mx: options.reticleMx,
        my: options.reticleMy,
        mxy: options.reticleMxy,
      };
      this.state = options.state;
      this.callbacks = options.callbacks || {};

      // Cached array of exactly 256 cell DOM nodes (no per-cell listeners!)
      this.cellNodes = [];
      this.miniNodes = [];

      // Dirty-cell rAF batching
      this.dirtyIndices = new Set();
      this.rafScheduled = false;

      // Active pointer stroke state
      this.isLocked = false;
      this.isDrawing = false;
      this.activePointerId = null;
      this.activeToolForStroke = null;
      this.lastPoint = null;
      this.strokeMap = new Map(); // index -> { index, from, to }
      this.hoverPoint = null;

      this.buildGrid();
      this.buildMiniPreview();
      this.attachDelegatedEvents();
      this.renderAll();
      this.updateMirrorGuides();
    }

    /** Create strictly 256 .pixel-cell DOM elements inside #pixel-grid */
    buildGrid() {
      const frag = document.createDocumentFragment();
      this.cellNodes = new Array(CELL_COUNT);
      for (let i = 0; i < CELL_COUNT; i++) {
        const cell = document.createElement('div');
        cell.className = 'pixel-cell';
        cell.dataset.index = String(i);
        cell.dataset.x = String(i % GRID_SIZE);
        cell.dataset.y = String(Math.floor(i / GRID_SIZE));
        cell.setAttribute('role', 'gridcell');
        this.cellNodes[i] = cell;
        frag.appendChild(cell);
      }
      this.gridEl.textContent = '';
      this.gridEl.appendChild(frag);
    }

    /** Build lightweight 1:1 live thumbnail preview in right inspector */
    buildMiniPreview() {
      if (!this.miniPreviewEl) return;
      const frag = document.createDocumentFragment();
      this.miniNodes = new Array(CELL_COUNT);
      for (let i = 0; i < CELL_COUNT; i++) {
        const px = document.createElement('div');
        this.miniNodes[i] = px;
        frag.appendChild(px);
      }
      this.miniPreviewEl.textContent = '';
      this.miniPreviewEl.appendChild(frag);
    }

    /** Single delegated event listeners on parent #pixel-grid (zero cell listeners!) */
    attachDelegatedEvents() {
      this.gridEl.addEventListener('pointerdown', (e) => this.handlePointerDown(e));
      this.gridEl.addEventListener('pointermove', (e) => this.handlePointerMove(e));
      this.gridEl.addEventListener('pointerup', (e) => this.handlePointerEnd(e));
      this.gridEl.addEventListener('pointercancel', (e) => this.handlePointerEnd(e));
      this.gridEl.addEventListener('lostpointercapture', (e) => this.handlePointerEnd(e));
      this.gridEl.addEventListener('pointerleave', () => this.handlePointerLeave());
      // Prevent accidental right-click context menu & drag selection on the board
      this.gridEl.addEventListener('contextmenu', (e) => e.preventDefault());
      this.gridEl.addEventListener('dragstart', (e) => e.preventDefault());
    }

    /** Map client coordinates accurately to a 0..15 grid cell (null if outside) */
    getCellFromPointer(e) {
      const rect = this.gridEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      const relX = e.clientX - rect.left;
      const relY = e.clientY - rect.top;
      if (relX < 0 || relY < 0 || relX >= rect.width || relY >= rect.height) {
        return null;
      }
      const x = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor((relX / rect.width) * GRID_SIZE)));
      const y = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor((relY / rect.height) * GRID_SIZE)));
      return { x, y, index: y * GRID_SIZE + x };
    }

    /** Compute symmetry targets according to current mirrorMode */
    getMirroredPoints(x, y) {
      const mode = this.state.settings.mirrorMode;
      const pts = [{ x, y }];
      if (mode === 'x' || mode === 'xy') {
        pts.push({ x: GRID_SIZE - 1 - x, y });
      }
      if (mode === 'y' || mode === 'xy') {
        pts.push({ x, y: GRID_SIZE - 1 - y });
      }
      if (mode === 'xy') {
        pts.push({ x: GRID_SIZE - 1 - x, y: GRID_SIZE - 1 - y });
      }
      // Deduplicate
      const seen = new Set();
      return pts.filter((p) => {
        const idx = p.y * GRID_SIZE + p.x;
        if (seen.has(idx)) return false;
        seen.add(idx);
        return true;
      });
    }

    /** Bresenham integer line algorithm for gap-free fast dragging */
    getLinePoints(x0, y0, x1, y1) {
      const points = [];
      let dx = Math.abs(x1 - x0);
      let dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;

      let cx = x0;
      let cy = y0;
      while (true) {
        points.push({ x: cx, y: cy });
        if (cx === x1 && cy === y1) break;
        const e2 = err * 2;
        if (e2 > -dy) {
          err -= dy;
          cx += sx;
        }
        if (e2 < dx) {
          err += dx;
          cy += sy;
        }
      }
      return points;
    }

    handlePointerDown(e) {
      // Strictly ignore right-click, middle-click, and secondary touches
      if (!e.isPrimary) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      if (this.isLocked) {
        if (this.callbacks.onBlockedEdit) this.callbacks.onBlockedEdit();
        return;
      }

      const pt = this.getCellFromPointer(e);
      if (!pt) return;

      e.preventDefault();

      // Quick Eyedropper via Alt+Click
      const effectiveTool = e.altKey ? 'eyedropper' : this.state.activeTool;

      if (effectiveTool === 'eyedropper') {
        this.sampleColorAt(pt.index);
        return;
      }

      if (effectiveTool === 'bucket') {
        this.floodFillFrom(pt.x, pt.y);
        return;
      }

      // Begin continuous stroke (pencil / eraser)
      this.isDrawing = true;
      this.activePointerId = e.pointerId;
      this.activeToolForStroke = effectiveTool;
      this.lastPoint = pt;
      this.strokeMap.clear();

      try {
        this.gridEl.setPointerCapture(e.pointerId);
      } catch (_) {
        // fallback cleanly if capture unsupported
      }

      this.paintPoint(pt.x, pt.y, effectiveTool);
      this.updateHover(pt);
    }

    handlePointerMove(e) {
      const pt = this.getCellFromPointer(e);
      this.updateHover(pt);

      if (!this.isDrawing) return;
      if (this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

      if (!pt) {
        // Pointer dragged outside grid — break continuity so re-entry won't snap a line across board
        this.lastPoint = null;
        return;
      }

      if (this.lastPoint) {
        const line = this.getLinePoints(this.lastPoint.x, this.lastPoint.y, pt.x, pt.y);
        for (let i = 0; i < line.length; i++) {
          this.paintPoint(line[i].x, line[i].y, this.activeToolForStroke);
        }
      } else {
        this.paintPoint(pt.x, pt.y, this.activeToolForStroke);
      }
      this.lastPoint = pt;
    }

    handlePointerEnd(e) {
      if (!this.isDrawing) return;
      if (e && this.activePointerId !== null && e.pointerId !== this.activePointerId) return;

      const pointerId = this.activePointerId;
      this.isDrawing = false;
      this.activePointerId = null;
      this.lastPoint = null;

      if (pointerId !== null) {
        try {
          if (this.gridEl.hasPointerCapture && this.gridEl.hasPointerCapture(pointerId)) {
            this.gridEl.releasePointerCapture(pointerId);
          }
        } catch (_) {
          // safe ignore if capture already lost
        }
      }

      if (this.strokeMap.size > 0) {
        const changes = Array.from(this.strokeMap.values());
        this.strokeMap.clear();

        const strokeColor = this.activeToolForStroke === 'pencil' ? this.state.activeColor : null;
        const stroke = {
          tool: this.activeToolForStroke,
          color: strokeColor,
          timestamp: Date.now(),
          changes,
        };

        if (strokeColor) {
          global.PixelReplay.State.addRecentColor(this.state, strokeColor);
        }
        global.PixelReplay.State.pushStroke(this.state, stroke);
        if (this.callbacks.onCommit) this.callbacks.onCommit(stroke);
      }
      this.activeToolForStroke = null;
    }

    handlePointerLeave() {
      if (!this.isDrawing) {
        this.updateHover(null);
      }
    }

    paintPoint(x, y, tool) {
      const targetColor = tool === 'eraser' ? null : this.state.activeColor;
      const targets = this.getMirroredPoints(x, y);

      for (let i = 0; i < targets.length; i++) {
        const idx = targets[i].y * GRID_SIZE + targets[i].x;
        const current = this.state.cells[idx];
        if (current === targetColor) continue;

        if (!this.strokeMap.has(idx)) {
          this.strokeMap.set(idx, { index: idx, from: current, to: targetColor });
        } else {
          const entry = this.strokeMap.get(idx);
          if (entry.from === targetColor) {
            this.strokeMap.delete(idx);
          } else {
            entry.to = targetColor;
          }
        }
        this.state.cells[idx] = targetColor;
        this.markDirty(idx);
      }
    }

    floodFillFrom(startX, startY) {
      const seeds = this.getMirroredPoints(startX, startY);
      const targetColor = this.state.activeColor;
      const changes = [];
      const visited = new Uint8Array(CELL_COUNT);

      for (let s = 0; s < seeds.length; s++) {
        const sx = seeds[s].x;
        const sy = seeds[s].y;
        const seedIdx = sy * GRID_SIZE + sx;
        const matchColor = this.state.cells[seedIdx];
        if (matchColor === targetColor || visited[seedIdx]) continue;

        // Iterative BFS queue
        const queue = [seedIdx];
        visited[seedIdx] = 1;
        let head = 0;

        while (head < queue.length) {
          const idx = queue[head++];
          const cx = idx % GRID_SIZE;
          const cy = Math.floor(idx / GRID_SIZE);

          if (this.state.cells[idx] === matchColor) {
            changes.push({ index: idx, from: matchColor, to: targetColor });
            this.state.cells[idx] = targetColor;
            this.markDirty(idx);

            if (cx > 0 && !visited[idx - 1]) {
              visited[idx - 1] = 1;
              queue.push(idx - 1);
            }
            if (cx < GRID_SIZE - 1 && !visited[idx + 1]) {
              visited[idx + 1] = 1;
              queue.push(idx + 1);
            }
            if (cy > 0 && !visited[idx - GRID_SIZE]) {
              visited[idx - GRID_SIZE] = 1;
              queue.push(idx - GRID_SIZE);
            }
            if (cy < GRID_SIZE - 1 && !visited[idx + GRID_SIZE]) {
              visited[idx + GRID_SIZE] = 1;
              queue.push(idx + GRID_SIZE);
            }
          }
        }
      }

      if (changes.length > 0) {
        const stroke = {
          tool: 'bucket',
          color: targetColor,
          timestamp: Date.now(),
          changes,
        };
        global.PixelReplay.State.addRecentColor(this.state, targetColor);
        global.PixelReplay.State.pushStroke(this.state, stroke);
        if (this.callbacks.onCommit) this.callbacks.onCommit(stroke);
      }
    }

    sampleColorAt(index) {
      const sampled = this.state.cells[index];
      if (!sampled) {
        if (this.callbacks.onSampleEmpty) this.callbacks.onSampleEmpty();
        return;
      }
      if (this.callbacks.onSampleColor) this.callbacks.onSampleColor(sampled);
    }

    /** Dirty-cell batched rAF renderer */
    markDirty(index) {
      this.dirtyIndices.add(index);
      if (!this.rafScheduled) {
        this.rafScheduled = true;
        global.requestAnimationFrame(() => this.flushDirty());
      }
    }

    flushDirty() {
      this.rafScheduled = false;
      this.dirtyIndices.forEach((idx) => {
        const color = this.state.cells[idx] || '';
        this.cellNodes[idx].style.backgroundColor = color;
        if (this.miniNodes[idx]) {
          this.miniNodes[idx].style.backgroundColor = color;
        }
      });
      this.dirtyIndices.clear();
    }

    /** Immediate full render of all 256 cells (used for load/undo/redo/replay) */
    renderAll(customCells) {
      const source = customCells || this.state.cells;
      this.dirtyIndices.clear();
      for (let i = 0; i < CELL_COUNT; i++) {
        const color = source[i] || '';
        this.cellNodes[i].style.backgroundColor = color;
        if (this.miniNodes[i]) {
          this.miniNodes[i].style.backgroundColor = color;
        }
      }
    }

    /** Apply a single cell color directly during replay with optional flash animation */
    renderCell(index, color, flash) {
      const node = this.cellNodes[index];
      if (!node) return;
      node.style.backgroundColor = color || '';
      if (this.miniNodes[index]) {
        this.miniNodes[index].style.backgroundColor = color || '';
      }
      if (flash && this.state.settings.replayGlow) {
        node.classList.remove('replay-flash');
        // trigger reflow once only for replay highlight animation
        void node.offsetWidth;
        node.classList.add('replay-flash');
      }
    }

    updateHover(pt) {
      this.hoverPoint = pt;
      if (this.coordReadoutEl) {
        if (pt) {
          this.coordReadoutEl.textContent = `X: ${String(pt.x + 1).padStart(2, '0')}  Y: ${String(pt.y + 1).padStart(2, '0')}`;
        } else {
          this.coordReadoutEl.textContent = 'X: —  Y: —';
        }
      }

      const showReticle = this.state.settings.showReticle && !this.isLocked && pt;
      if (!showReticle) {
        Object.values(this.reticles).forEach((el) => el && el.classList.remove('is-visible'));
        return;
      }

      const setPos = (el, x, y, visible) => {
        if (!el) return;
        if (visible) {
          el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
          el.classList.add('is-visible');
        } else {
          el.classList.remove('is-visible');
        }
      };

      const mode = this.state.settings.mirrorMode;
      const mx = GRID_SIZE - 1 - pt.x;
      const my = GRID_SIZE - 1 - pt.y;

      setPos(this.reticles.main, pt.x, pt.y, true);
      setPos(this.reticles.mx, mx, pt.y, (mode === 'x' || mode === 'xy') && mx !== pt.x);
      setPos(this.reticles.my, pt.x, my, (mode === 'y' || mode === 'xy') && my !== pt.y);
      setPos(this.reticles.mxy, mx, my, mode === 'xy' && mx !== pt.x && my !== pt.y);
    }

    updateMirrorGuides() {
      const mode = this.state.settings.mirrorMode;
      if (this.axisXEl) {
        this.axisXEl.classList.toggle('is-visible', mode === 'x' || mode === 'xy');
      }
      if (this.axisYEl) {
        this.axisYEl.classList.toggle('is-visible', mode === 'y' || mode === 'xy');
      }
      if (this.hoverPoint) this.updateHover(this.hoverPoint);
    }

    setLocked(locked) {
      this.isLocked = locked;
      this.gridEl.classList.toggle('is-locked', locked);
      if (locked) {
        this.updateHover(null);
        // Cancel any active stroke safely
        if (this.isDrawing) this.handlePointerEnd(null);
      }
    }

    setToolCursor(tool) {
      this.gridEl.classList.remove('tool-pencil', 'tool-eraser', 'tool-bucket', 'tool-eyedropper');
      this.gridEl.classList.add(`tool-${tool}`);
    }

    setShowGrid(show) {
      this.gridEl.classList.toggle('show-grid', Boolean(show));
    }
  }

  global.PixelReplay = global.PixelReplay || {};
  global.PixelReplay.PixelEngine = PixelEngine;
})(window);
