/* ==========================================================================
   PIXELREPLAY PRO MAX — Upgraded Time-Lapse Replay Engine
   Stroke-by-stroke micro-staggered playback · Stage HUD · Spotlight focus
   Preserves Pause, Resume, Stop, Prev/Next, Loop, Scrubber & 1×/2×/4× speeds
   ========================================================================== */

(function (global) {
  'use strict';

  const { CELL_COUNT } = global.PixelReplay.State;

  class ReplayController {
    constructor(options) {
      this.state = options.state;
      this.engine = options.engine;
      this.ui = options.ui;
      this.callbacks = options.callbacks || {};

      this.isReplayMode = false;
      this.isPlaying = false;
      this.isLooping = false;
      this.speed = 1;
      this.currentStep = 0; // 0..totalStrokes
      this.subOffset = 0;   // pixel index within active stroke for Pause/Resume mid-stroke
      this.playbackTimer = null;
      this.completeTimer = null;
      this.workingCells = new Array(CELL_COUNT).fill(null);

      this.bindUI();
      this.syncTimeline(true);
    }

    bindUI() {
      this.ui.playBtn.addEventListener('click', () => this.togglePlay());
      this.ui.resetBtn.addEventListener('click', () => this.stop());
      this.ui.prevBtn.addEventListener('click', () => this.stepBackward());
      this.ui.nextBtn.addEventListener('click', () => this.stepForward());
      this.ui.loopBtn.addEventListener('click', () => this.toggleLoop());
      this.ui.exitBtn.addEventListener('click', () => this.exitReplayMode());

      this.ui.scrubber.addEventListener('input', (e) => {
        const val = parseInt(e.target.value, 10) || 0;
        this.scrubTo(val);
      });

      this.ui.speedBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          const spd = parseFloat(btn.dataset.speed) || 1;
          this.setSpeed(spd);
        });
      });
    }

    getTotalSteps() {
      return this.state.replayStrokes.length;
    }

    /** Compute the exact canvas state at completed stroke index `targetStep` */
    computeFrameAt(targetStep) {
      const total = this.getTotalSteps();
      const clamped = Math.max(0, Math.min(total, targetStep));
      const buffer = new Array(CELL_COUNT).fill(null);
      const strokes = this.state.replayStrokes;

      for (let i = 0; i < clamped; i++) {
        const stroke = strokes[i];
        if (!stroke || !Array.isArray(stroke.changes)) continue;
        for (let j = 0; j < stroke.changes.length; j++) {
          const ch = stroke.changes[j];
          if (ch.index >= 0 && ch.index < CELL_COUNT) {
            buffer[ch.index] = ch.to || null;
          }
        }
      }
      return buffer;
    }

    /** Compute working buffer including any partial mid-stroke progress */
    computeWorkingState() {
      const buffer = this.computeFrameAt(this.currentStep);
      const stroke = this.state.replayStrokes[this.currentStep];
      if (stroke && Array.isArray(stroke.changes) && this.subOffset > 0) {
        const limit = Math.min(this.subOffset, stroke.changes.length);
        for (let i = 0; i < limit; i++) {
          const ch = stroke.changes[i];
          if (ch.index >= 0 && ch.index < CELL_COUNT) {
            buffer[ch.index] = ch.to || null;
          }
        }
      }
      return buffer;
    }

    clearTimers() {
      if (this.playbackTimer) {
        clearTimeout(this.playbackTimer);
        this.playbackTimer = null;
      }
      if (this.completeTimer) {
        clearTimeout(this.completeTimer);
        this.completeTimer = null;
      }
    }

    enterReplayMode() {
      if (this.isReplayMode) return;
      this.isReplayMode = true;
      this.engine.setLocked(true);
      this.ui.boardStage.classList.add('is-replaying');
      this.ui.boardStage.classList.remove('is-complete');
      document.body.classList.add('is-replay-focus');
      this.ui.banner.hidden = false;
    }

    exitReplayMode() {
      this.pause();
      if (this.completeTimer) {
        clearTimeout(this.completeTimer);
        this.completeTimer = null;
      }
      if (!this.isReplayMode) {
        this.syncTimeline(true);
        return;
      }
      this.isReplayMode = false;
      this.subOffset = 0;
      this.engine.setLocked(false);
      this.ui.boardStage.classList.remove('is-replaying', 'is-complete');
      document.body.classList.remove('is-replay-focus');
      this.ui.banner.hidden = true;
      this.engine.renderAll(this.state.cells);
      this.currentStep = this.getTotalSteps();
      this.updateUI();
    }

    togglePlay() {
      if (this.isPlaying) {
        this.pause();
      } else {
        this.play();
      }
    }

    /** Start from completely blank grid (if at end/fresh) OR resume from exact paused position */
    play() {
      const total = this.getTotalSteps();
      if (total === 0) {
        if (this.callbacks.onEmpty) this.callbacks.onEmpty();
        return;
      }

      this.clearTimers();
      this.enterReplayMode();
      this.ui.boardStage.classList.remove('is-complete');

      if (this.currentStep >= total) {
        // Fresh playback starts from a completely blank grid
        this.currentStep = 0;
        this.subOffset = 0;
        this.workingCells = new Array(CELL_COUNT).fill(null);
        this.engine.renderAll(this.workingCells);
      } else {
        // Resume seamlessly right where paused
        this.workingCells = this.computeWorkingState();
        this.engine.renderAll(this.workingCells);
      }

      this.isPlaying = true;
      this.updateUI();
      this.scheduleNextTick();
    }

    /** Pause right where playback is (preserving exact stroke & sub-pixel offset) */
    pause() {
      this.isPlaying = false;
      if (this.playbackTimer) {
        clearTimeout(this.playbackTimer);
        this.playbackTimer = null;
      }
      this.updateUI();
    }

    /** Stop playback and cleanly reset to blank frame 0 */
    stop() {
      this.jumpToStart();
    }

    /** Smooth stroke-by-stroke animation with micro-stagger inside each stroke */
    scheduleNextTick() {
      if (!this.isPlaying) return;
      const total = this.getTotalSteps();

      if (this.currentStep >= total) {
        this.handlePlaybackComplete();
        return;
      }

      const stroke = this.state.replayStrokes[this.currentStep];
      const changes = stroke && Array.isArray(stroke.changes) ? stroke.changes : [];

      if (changes.length === 0) {
        this.currentStep++;
        this.subOffset = 0;
        this.updateUI();
        this.scheduleNextTick();
        return;
      }

      // Batch symmetric pairs or backdrop sweep pixels cleanly so pacing feels handcrafted
      const isBackdrop = stroke.stage && stroke.stage.includes('Backdrop');
      const isAwakening = stroke.stage && stroke.stage.includes('Awakening');
      const batchSize = isBackdrop ? 4 : changes.length >= 10 ? 2 : 1;

      const start = this.subOffset;
      const end = Math.min(changes.length, start + batchSize);

      for (let i = start; i < end; i++) {
        const ch = changes[i];
        if (ch.index >= 0 && ch.index < CELL_COUNT) {
          this.workingCells[ch.index] = ch.to || null;
          this.engine.renderCell(ch.index, ch.to || null, true);
        }
      }

      this.subOffset = end;

      if (this.subOffset >= changes.length) {
        // Completed this stroke — advance step and add natural brief pause between strokes
        this.currentStep++;
        this.subOffset = 0;
        this.updateUI();

        const pauseMs = isBackdrop ? 70 : isAwakening ? 260 : 125;
        const delay = Math.max(16, Math.round(pauseMs / this.speed));
        this.playbackTimer = setTimeout(() => this.scheduleNextTick(), delay);
      } else {
        // Continue sweeping inside current stroke
        this.updateUI(changes.length);
        const microMs = isBackdrop ? 26 : isAwakening ? 130 : 48;
        const delay = Math.max(10, Math.round(microMs / this.speed));
        this.playbackTimer = setTimeout(() => this.scheduleNextTick(), delay);
      }
    }

    handlePlaybackComplete() {
      this.ui.boardStage.classList.add('is-complete');
      this.updateUI();

      if (this.isLooping) {
        this.playbackTimer = setTimeout(() => {
          if (!this.isPlaying) return;
          this.ui.boardStage.classList.remove('is-complete');
          this.currentStep = 0;
          this.subOffset = 0;
          this.workingCells = new Array(CELL_COUNT).fill(null);
          this.engine.renderAll(this.workingCells);
          this.updateUI();
          this.scheduleNextTick();
        }, 900);
      } else {
        this.isPlaying = false;
        this.updateUI();
        // Keep subtle glow highlight briefly, then settle razor sharp
        this.completeTimer = setTimeout(() => {
          if (!this.isPlaying) this.ui.boardStage.classList.remove('is-complete');
        }, 2200);
      }
    }

    applyStrokeForward(stepIndex, flash) {
      const stroke = this.state.replayStrokes[stepIndex];
      if (!stroke || !Array.isArray(stroke.changes)) return;
      for (let i = 0; i < stroke.changes.length; i++) {
        const ch = stroke.changes[i];
        if (ch.index >= 0 && ch.index < CELL_COUNT) {
          this.workingCells[ch.index] = ch.to || null;
          this.engine.renderCell(ch.index, ch.to || null, flash);
        }
      }
    }

    jumpToStart() {
      const total = this.getTotalSteps();
      if (total === 0) return;
      this.clearTimers();
      this.isPlaying = false;
      this.enterReplayMode();
      this.ui.boardStage.classList.remove('is-complete');
      this.currentStep = 0;
      this.subOffset = 0;
      this.workingCells = new Array(CELL_COUNT).fill(null);
      this.engine.renderAll(this.workingCells);
      this.updateUI();
    }

    stepBackward() {
      const total = this.getTotalSteps();
      if (total === 0) return;
      this.pause();
      this.enterReplayMode();
      this.ui.boardStage.classList.remove('is-complete');
      if (this.subOffset > 0) {
        this.subOffset = 0;
      } else {
        this.currentStep = Math.max(0, this.currentStep - 1);
      }
      this.workingCells = this.computeFrameAt(this.currentStep);
      this.engine.renderAll(this.workingCells);
      this.updateUI();
    }

    stepForward() {
      const total = this.getTotalSteps();
      if (total === 0) return;
      this.pause();
      this.enterReplayMode();
      if (this.currentStep >= total) return;
      this.workingCells = this.computeFrameAt(this.currentStep);
      this.applyStrokeForward(this.currentStep, true);
      this.currentStep++;
      this.subOffset = 0;
      if (this.currentStep >= total) {
        this.ui.boardStage.classList.add('is-complete');
      }
      this.updateUI();
    }

    scrubTo(step) {
      const total = this.getTotalSteps();
      if (total === 0) return;
      this.pause();
      this.enterReplayMode();
      this.ui.boardStage.classList.remove('is-complete');
      this.currentStep = Math.max(0, Math.min(total, step));
      this.subOffset = 0;
      this.workingCells = this.computeFrameAt(this.currentStep);
      this.engine.renderAll(this.workingCells);
      this.updateUI();
    }

    toggleLoop() {
      this.isLooping = !this.isLooping;
      this.ui.loopBtn.classList.toggle('is-active', this.isLooping);
      this.ui.loopBtn.setAttribute('aria-pressed', String(this.isLooping));
    }

    setSpeed(spd) {
      this.speed = spd;
      this.ui.speedBtns.forEach((btn) => {
        btn.classList.toggle('is-active', parseFloat(btn.dataset.speed) === spd);
      });
    }

    /** Called whenever artwork strokes change outside replay */
    syncTimeline(snapToEnd) {
      const total = this.getTotalSteps();
      if (snapToEnd || this.currentStep > total) {
        this.currentStep = total;
        this.subOffset = 0;
      }
      this.renderTicks();
      this.updateUI();
    }

    renderTicks() {
      const container = this.ui.ticks;
      if (!container) return;
      const total = this.getTotalSteps();
      container.textContent = '';
      if (total === 0) return;

      const maxTicks = 48;
      const stride = total > maxTicks ? total / maxTicks : 1;
      const frag = document.createDocumentFragment();
      for (let i = 0; i < total; i += stride) {
        const idx = Math.floor(i);
        const tick = document.createElement('span');
        tick.className = 'timeline-tick';
        const pct = total === 1 ? 100 : ((idx + 1) / total) * 100;
        tick.style.left = pct.toFixed(2) + '%';
        tick.dataset.step = String(idx + 1);
        frag.appendChild(tick);
      }
      container.appendChild(frag);
    }

    getCurrentStageLabel() {
      const total = this.getTotalSteps();
      if (total === 0) return 'Empty';
      if (this.currentStep === 0 && this.subOffset === 0) return 'Blank Canvas';
      if (this.currentStep >= total) return 'Complete';
      const activeIdx = this.subOffset > 0 ? this.currentStep : Math.max(0, this.currentStep - 1);
      const stroke = this.state.replayStrokes[activeIdx];
      if (stroke && stroke.stage) return stroke.stage;
      return `Stroke ${activeIdx + 1}`;
    }

    updateUI(activeStrokeLen) {
      const total = this.getTotalSteps();
      const step = Math.min(this.currentStep, total);
      const subFrac = activeStrokeLen && activeStrokeLen > 0 ? this.subOffset / activeStrokeLen : 0;
      const exactProgress = total > 0 ? Math.min(1, (step + subFrac) / total) : 0;
      const pct = Math.round(exactProgress * 100);

      this.ui.scrubber.max = String(total);
      this.ui.scrubber.value = String(step);
      this.ui.scrubber.disabled = total === 0;
      this.ui.timelineFill.style.width = (exactProgress * 100).toFixed(1) + '%';

      this.ui.stepText.textContent = `${step} / ${total}`;
      this.ui.percentText.textContent = `${pct}%`;

      if (this.ui.stageLabel) {
        this.ui.stageLabel.textContent = this.getCurrentStageLabel();
      }

      const isPausedMidway = !this.isPlaying && this.isReplayMode && step > 0 && step < total;
      this.ui.playBtn.classList.toggle('is-playing', this.isPlaying);
      this.ui.playBtn.setAttribute(
        'aria-label',
        this.isPlaying ? 'Pause replay' : isPausedMidway ? 'Resume replay' : 'Play replay'
      );
      this.ui.playBtn.title = this.isPlaying
        ? 'Pause Time-Lapse (Space)'
        : isPausedMidway
          ? 'Resume Time-Lapse (Space)'
          : 'Play Time-Lapse (Space)';
      this.ui.playIconUse.setAttribute('href', this.isPlaying ? '#icon-pause' : '#icon-play');

      const hasSteps = total > 0;
      this.ui.playBtn.disabled = !hasSteps;
      this.ui.resetBtn.disabled = !hasSteps;
      this.ui.prevBtn.disabled = !hasSteps || (step <= 0 && this.subOffset === 0);
      this.ui.nextBtn.disabled = !hasSteps || step >= total;

      if (this.ui.ticks) {
        const ticks = this.ui.ticks.children;
        for (let i = 0; i < ticks.length; i++) {
          const tickStep = parseInt(ticks[i].dataset.step, 10) || 0;
          ticks[i].classList.toggle('is-past', tickStep <= step);
        }
      }
    }
  }

  global.PixelReplay = global.PixelReplay || {};
  global.PixelReplay.ReplayController = ReplayController;
})(window);
