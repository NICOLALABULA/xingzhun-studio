/* ============================================================
   canvas.js — High-DPI Responsive Canvas & iPad Pointer Engine
   Supports Apple Pencil, Touch, and Mouse across all 4 drills
   ============================================================ */

(function (global) {
  const {
    degToRad,
    radToDeg,
    clamp,
    fitLinePCA,
    fitProportionFromStroke,
    fitDualSegmentFromStroke,
    fitAspectFromStrokes,
    fitTriangulationFromStrokes
  } = global.StudioDrills;

  class PracticeCanvas {
    constructor(canvasEl, callbacks) {
      this.canvas = canvasEl;
      this.ctx = canvasEl.getContext('2d');
      this.callbacks = callbacks || {};

      this.width = 0;
      this.height = 0;
      this.dpr = window.devicePixelRatio || 1;
      this.isPortrait = false;
      this.refBox = { x: 0, y: 0, w: 0, h: 0 };
      this.drawBox = { x: 0, y: 0, w: 0, h: 0 };

      this.spec = null;
      this.userAnswer = null; // drill-specific normalized answer
      this.revealed = false;
      this.lastEval = null;

      this.sketchMode = false;
      this.sketchStrokes = [];
      this.activeStroke = null;
      this.activeDualSeg = null;

      this.isDragging = false;
      this.activePointerId = null;
      this.pointerType = 'mouse';
      this.lastPointer = null;

      this.colors = this.readThemeColors();

      this.bindEvents();
      this.resize();
    }

    readThemeColors() {
      const s = getComputedStyle(document.documentElement);
      const get = (k, fb) => (s.getPropertyValue(k) || '').trim() || fb;
      return {
        bg: get('--bg-canvas', '#17181c'),
        ref: get('--canvas-ref', '#e8eaef'),
        refDim: get('--canvas-ref-dim', 'rgba(232,234,239,0.35)'),
        divider: get('--canvas-divider', 'rgba(255,255,255,0.08)'),
        grid: get('--canvas-grid', 'rgba(255,255,255,0.035)'),
        guide: get('--canvas-guide', 'rgba(148,163,184,0.25)'),
        user: get('--accent-user', '#f59e0b'),
        truth: get('--accent-truth', '#34d399'),
        danger: get('--accent-danger', '#f87171'),
        primary: get('--accent-primary', '#38bdf8'),
        textMuted: get('--text-muted', '#69707d'),
        textSecondary: get('--text-secondary', '#9ba1ae')
      };
    }

    refreshTheme() {
      this.colors = this.readThemeColors();
      this.render();
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      this.width = Math.max(300, rect.width);
      this.height = Math.max(260, rect.height);
      this.dpr = Math.min(window.devicePixelRatio || 1, 3);

      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;

      this.isPortrait = this.height > this.width * 1.05;
      const pad = Math.min(this.width, this.height) * 0.04;

      if (this.isPortrait) {
        const halfH = this.height / 2;
        this.refBox = { x: pad, y: pad, w: this.width - pad * 2, h: halfH - pad * 1.5 };
        this.drawBox = { x: pad, y: halfH + pad * 0.5, w: this.width - pad * 2, h: halfH - pad * 1.5 };
      } else {
        const halfW = this.width / 2;
        this.refBox = { x: pad, y: pad, w: halfW - pad * 1.5, h: this.height - pad * 2 };
        this.drawBox = { x: halfW + pad * 0.5, y: pad, w: halfW - pad * 1.5, h: this.height - pad * 2 };
      }

      this.render();
    }

    setSketchMode(enabled) {
      this.sketchMode = Boolean(enabled);
      if (!this.revealed) {
        this.userAnswer = null;
        this.sketchStrokes = [];
        this.activeStroke = null;
        if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(false);
      }
      this.render();
    }

    setQuestion(spec) {
      this.spec = spec;
      this.userAnswer = null;
      this.revealed = false;
      this.lastEval = null;
      this.isDragging = false;
      this.sketchStrokes = [];
      this.activeStroke = null;
      this.render();
    }

    resetAttempt() {
      if (this.revealed) return;
      this.userAnswer = null;
      this.sketchStrokes = [];
      this.activeStroke = null;
      this.render();
      if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(false);
    }

    reveal(evalResult) {
      this.revealed = true;
      this.lastEval = evalResult;
      this.render();
    }

    hasAnswer() {
      if (!this.userAnswer) return false;
      if (this.spec && this.spec.drill === 'dualSegment') {
        return this.userAnswer.ratio1 !== null && this.userAnswer.ratio2 !== null;
      }
      return true;
    }

    getAnswer() {
      return this.userAnswer;
    }

    /* ---------------- Coordinate Helpers ---------------- */
    getLocalPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: e.clientX - rect.left,
        y: e.clientY - rect.top
      };
    }

    inDrawZone(pt) {
      const b = this.drawBox;
      const margin = 24;
      return pt.x >= b.x - margin && pt.x <= b.x + b.w + margin &&
             pt.y >= b.y - margin && pt.y <= b.y + b.h + margin;
    }

    /* ---------------- Drill Geometry Projection ---------------- */
    getProportionGeom() {
      const s = this.spec;
      const rMin = Math.min(this.refBox.w, this.refBox.h);
      const dMin = Math.min(this.drawBox.w, this.drawBox.h);

      const refCx = this.refBox.x + this.refBox.w / 2;
      const refCy = this.refBox.y + this.refBox.h / 2;
      const refHalf = (rMin * s.refLenNorm) / 2;
      const refRad = degToRad(s.refAngle);

      const refA = { x: refCx - Math.cos(refRad) * refHalf, y: refCy - Math.sin(refRad) * refHalf };
      const refB = { x: refCx + Math.cos(refRad) * refHalf, y: refCy + Math.sin(refRad) * refHalf };
      const refTarget = {
        x: refA.x + (refB.x - refA.x) * s.targetRatio,
        y: refA.y + (refB.y - refA.y) * s.targetRatio
      };

      const drawCx = this.drawBox.x + this.drawBox.w / 2;
      const drawCy = this.drawBox.y + this.drawBox.h / 2 + dMin * s.drawOffsetY;
      const drawHalf = (dMin * s.drawLenNorm) / 2;
      const drawRad = degToRad(s.drawAngle);

      const drawA = { x: drawCx - Math.cos(drawRad) * drawHalf, y: drawCy - Math.sin(drawRad) * drawHalf };
      const drawB = { x: drawCx + Math.cos(drawRad) * drawHalf, y: drawCy + Math.sin(drawRad) * drawHalf };
      const drawTruth = {
        x: drawA.x + (drawB.x - drawA.x) * s.targetRatio,
        y: drawA.y + (drawB.y - drawA.y) * s.targetRatio
      };

      return { refA, refB, refTarget, drawA, drawB, drawTruth, drawRad };
    }

    getDualSegmentGeom() {
      const s = this.spec;
      const transformPair = (box, scale, rotDeg, shift) => {
        const minDim = Math.min(box.w, box.h);
        const cx = box.x + box.w / 2 + minDim * (shift ? shift.x : 0);
        const cy = box.y + box.h / 2 + minDim * (shift ? shift.y : 0);
        const rad = degToRad(rotDeg);
        const cos = Math.cos(rad);
        const sin = Math.sin(rad);
        const len = minDim * scale;

        const mapPt = (p) => ({
          x: cx + (p.x * cos - p.y * sin) * len,
          y: cy + (p.x * sin + p.y * cos) * len
        });

        const l1a = mapPt(s.l1.a);
        const l1b = mapPt(s.l1.b);
        const l2a = mapPt(s.l2.a);
        const l2b = mapPt(s.l2.b);
        const p1 = { x: l1a.x + (l1b.x - l1a.x) * s.ratio1, y: l1a.y + (l1b.y - l1a.y) * s.ratio1 };
        const p2 = { x: l2a.x + (l2b.x - l2a.x) * s.ratio2, y: l2a.y + (l2b.y - l2a.y) * s.ratio2 };
        return { l1a, l1b, l2a, l2b, p1, p2 };
      };

      const ref = transformPair(this.refBox, s.refScale, s.refRotDeg, null);
      const draw = transformPair(this.drawBox, s.drawScale, s.drawRotDeg, s.drawShift);
      return { ref, draw };
    }

    getDualSegmentChordAngleDiff() {
      if (!this.spec || this.spec.drill !== 'dualSegment' || !this.hasAnswer()) return null;
      const g = this.getDualSegmentGeom();
      const up1 = {
        x: g.draw.l1a.x + (g.draw.l1b.x - g.draw.l1a.x) * this.userAnswer.ratio1,
        y: g.draw.l1a.y + (g.draw.l1b.y - g.draw.l1a.y) * this.userAnswer.ratio1
      };
      const up2 = {
        x: g.draw.l2a.x + (g.draw.l2b.x - g.draw.l2a.x) * this.userAnswer.ratio2,
        y: g.draw.l2a.y + (g.draw.l2b.y - g.draw.l2a.y) * this.userAnswer.ratio2
      };
      const trueDeg = radToDeg(Math.atan2(g.draw.p2.y - g.draw.p1.y, g.draw.p2.x - g.draw.p1.x));
      const userDeg = radToDeg(Math.atan2(up2.y - up1.y, up2.x - up1.x));
      let diff = ((userDeg - trueDeg + 180) % 360 + 360) % 360 - 180;
      if (diff > 90) diff -= 180;
      if (diff < -90) diff += 180;
      return diff;
    }

    getAngleGeom() {
      const s = this.spec;
      const rMin = Math.min(this.refBox.w, this.refBox.h);
      const dMin = Math.min(this.drawBox.w, this.drawBox.h);

      const refOrigin = {
        x: this.refBox.x + this.refBox.w / 2 + rMin * s.refOffset.x,
        y: this.refBox.y + this.refBox.h / 2 + rMin * s.refOffset.y
      };
      const refLen = rMin * s.refLenNorm;
      const rad = degToRad(s.targetAngle);
      const refEnd = {
        x: refOrigin.x + Math.cos(rad) * refLen,
        y: refOrigin.y + Math.sin(rad) * refLen
      };

      const drawOrigin = {
        x: this.drawBox.x + this.drawBox.w / 2 + dMin * s.drawOffset.x,
        y: this.drawBox.y + this.drawBox.h / 2 + dMin * s.drawOffset.y
      };
      const drawLen = dMin * s.drawLenNorm;
      const truthEnd = {
        x: drawOrigin.x + Math.cos(rad) * drawLen,
        y: drawOrigin.y + Math.sin(rad) * drawLen
      };

      return { refOrigin, refEnd, refLen, drawOrigin, drawLen, truthEnd, rad };
    }

    getAspectGeom() {
      const s = this.spec;
      const rMin = Math.min(this.refBox.w, this.refBox.h);
      const dMin = Math.min(this.drawBox.w, this.drawBox.h);

      // Compute reference rect fitting nicely inside refBox
      const maxDim = rMin * s.refSizeScale;
      let refW, refH;
      if (s.targetAspect >= 1) {
        refW = maxDim;
        refH = maxDim / s.targetAspect;
      } else {
        refH = maxDim;
        refW = maxDim * s.targetAspect;
      }
      const refX = this.refBox.x + (this.refBox.w - refW) / 2 + rMin * s.refOffset.x;
      const refY = this.refBox.y + (this.refBox.h - refH) / 2 + rMin * s.refOffset.y;

      const anchor = {
        x: this.drawBox.x + this.drawBox.w / 2 + dMin * s.anchorOffset.x,
        y: this.drawBox.y + this.drawBox.h / 2 + dMin * s.anchorOffset.y
      };

      return { refRect: { x: refX, y: refY, w: refW, h: refH }, anchor, dMin };
    }

    getTriangulationGeom() {
      const s = this.spec;
      const rMin = Math.min(this.refBox.w, this.refBox.h);
      const dMin = Math.min(this.drawBox.w, this.drawBox.h);
      const tilt = degToRad(s.baseTiltDeg);

      function buildTri(box, baseNorm, shift) {
        const minDim = Math.min(box.w, box.h);
        const baseLen = minDim * baseNorm;
        const cx = box.x + box.w / 2 + minDim * (shift ? shift.x : 0);
        // Shift base slightly downward if apex is above, upward if apex is below
        const cy = box.y + box.h / 2 + minDim * (s.apexSign < 0 ? 0.22 : -0.22) + minDim * (shift ? shift.y : 0);

        const ux = Math.cos(tilt);
        const uy = Math.sin(tilt);
        // Perpendicular unit vector pointing toward apex (dot product with u is 0)
        const nx = -uy * s.apexSign;
        const ny = ux * s.apexSign;

        const A = { x: cx - ux * (baseLen / 2), y: cy - uy * (baseLen / 2) };
        const B = { x: cx + ux * (baseLen / 2), y: cy + uy * (baseLen / 2) };
        const C = {
          x: A.x + ux * (s.u * baseLen) + nx * (s.v * baseLen),
          y: A.y + uy * (s.u * baseLen) + ny * (s.v * baseLen)
        };
        return { A, B, C, baseLen, ux, uy, nx, ny };
      }

      const refTri = buildTri(this.refBox, s.refBaseNorm, null);
      const drawTri = buildTri(this.drawBox, s.drawBaseNorm, s.drawShift);
      return { refTri, drawTri };
    }

    /* ---------------- Pointer Interaction ---------------- */
    bindEvents() {
      this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
      this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
      this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
      this.canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
      window.addEventListener('resize', () => this.resize());
    }

    onPointerDown(e) {
      if (!this.spec) return;
      e.preventDefault();

      // If already revealed, tapping anywhere advances to next question!
      if (this.revealed) {
        if (this.callbacks.onTapAdvance) this.callbacks.onTapAdvance();
        return;
      }

      const pt = this.getLocalPoint(e);
      if (!this.inDrawZone(pt)) return;

      this.isDragging = true;
      this.activePointerId = e.pointerId;
      this.pointerType = e.pointerType || 'mouse';
      this.lastPointer = pt;
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch (_) {}

      if (this.sketchMode) {
        this.activeStroke = [pt];
        this.render();
      } else {
        this.activeDualSeg = null;
        this.updateAnswerFromPoint(pt, true);
      }
    }

    onPointerMove(e) {
      if (!this.isDragging || e.pointerId !== this.activePointerId || this.revealed) return;
      e.preventDefault();
      const pt = this.getLocalPoint(e);
      this.lastPointer = pt;
      if (this.sketchMode) {
        if (this.activeStroke) {
          const prev = this.activeStroke[this.activeStroke.length - 1];
          if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 2.5) {
            this.activeStroke.push(pt);
            this.render();
          }
        }
      } else {
        this.updateAnswerFromPoint(pt, false);
      }
    }

    onPointerUp(e) {
      if (!this.isDragging || e.pointerId !== this.activePointerId) return;
      this.isDragging = false;
      this.activePointerId = null;
      this.activeDualSeg = null;

      if (this.sketchMode && this.activeStroke) {
        const finished = this.activeStroke;
        this.activeStroke = null;
        this.processSketchStroke(finished);
        this.render();
        const isSingleStroke = this.spec && (this.spec.drill === 'proportion' || this.spec.drill === 'dualSegment' || this.spec.drill === 'angle');
        if (this.hasAnswer() && isSingleStroke && this.callbacks.onPointerFinish) {
          this.callbacks.onPointerFinish();
        }
        return;
      }

      this.render();

      if (this.hasAnswer() && this.callbacks.onPointerFinish) {
        this.callbacks.onPointerFinish();
      }
    }

    processSketchStroke(stroke) {
      if (!this.spec || !stroke || !stroke.length) return;
      const drill = this.spec.drill;

      if (drill === 'proportion') {
        this.sketchStrokes = [stroke];
        const g = this.getProportionGeom();
        const ratio = fitProportionFromStroke(stroke, g.drawA, g.drawB);
        if (ratio !== null) {
          this.userAnswer = { ratio };
          if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(true);
        }
      } else if (drill === 'dualSegment') {
        this.sketchStrokes = [stroke];
        const g = this.getDualSegmentGeom();
        const res = fitDualSegmentFromStroke(stroke, g.draw.l1a, g.draw.l1b, g.draw.l2a, g.draw.l2b);
        if (res) {
          this.userAnswer = { ratio1: res.ratio1, ratio2: res.ratio2 };
          if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(true);
        }
      } else if (drill === 'angle') {
        this.sketchStrokes = [stroke];
        const fitted = fitLinePCA(stroke);
        if (fitted && fitted.length >= 16) {
          this.userAnswer = { angleDeg: fitted.angleDeg, fittedLine: fitted };
          if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(true);
        }
      } else if (drill === 'aspect') {
        this.sketchStrokes.push(stroke);
        const g = this.getAspectGeom();
        const box = fitAspectFromStrokes(this.sketchStrokes);
        if (box) {
          this.userAnswer = {
            wNorm: box.w / g.dMin,
            hNorm: box.h / g.dMin,
            sketchBox: box
          };
          if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(true);
        }
      } else if (drill === 'triangulation') {
        this.sketchStrokes.push(stroke);
        const g = this.getTriangulationGeom();
        const res = fitTriangulationFromStrokes(this.sketchStrokes, g.drawTri);
        if (res) {
          this.userAnswer = { u: res.u, v: res.v, fittedLines: res.fittedLines };
          if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(true);
        }
      }
    }

    drawSketchStrokes(ctx) {
      if (!this.sketchMode) return;
      const all = this.activeStroke ? [...this.sketchStrokes, this.activeStroke] : this.sketchStrokes;
      if (!all.length) return;

      ctx.save();
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const st of all) {
        if (st.length === 1) {
          this.drawDot(ctx, st[0], 3, 'rgba(245, 158, 11, 0.7)');
          continue;
        }
        ctx.beginPath();
        ctx.moveTo(st[0].x, st[0].y);
        for (let i = 1; i < st.length; i++) {
          ctx.lineTo(st[i].x, st[i].y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    updateAnswerFromPoint(pt, isDown = false) {
      const drill = this.spec.drill;
      let changed = false;

      if (drill === 'proportion') {
        const g = this.getProportionGeom();
        const vx = g.drawB.x - g.drawA.x;
        const vy = g.drawB.y - g.drawA.y;
        const lenSq = vx * vx + vy * vy;
        const t = clamp(((pt.x - g.drawA.x) * vx + (pt.y - g.drawA.y) * vy) / lenSq, 0.02, 0.98);
        this.userAnswer = { ratio: t };
        changed = true;
      } else if (drill === 'dualSegment') {
        const g = this.getDualSegmentGeom();
        const distAndRatio = (a, b) => {
          const vx = b.x - a.x;
          const vy = b.y - a.y;
          const lenSq = vx * vx + vy * vy;
          const t = clamp(((pt.x - a.x) * vx + (pt.y - a.y) * vy) / lenSq, 0.02, 0.98);
          const px = a.x + vx * t;
          const py = a.y + vy * t;
          return { dist: Math.hypot(pt.x - px, pt.y - py), ratio: t };
        };
        const r1 = distAndRatio(g.draw.l1a, g.draw.l1b);
        const r2 = distAndRatio(g.draw.l2a, g.draw.l2b);

        if (!this.userAnswer) {
          this.userAnswer = { ratio1: null, ratio2: null };
        }
        const bothPlaced = this.userAnswer.ratio1 !== null && this.userAnswer.ratio2 !== null;

        if (isDown || !this.activeDualSeg) {
          this.activeDualSeg = r1.dist <= r2.dist ? 1 : 2;
        } else if (!bothPlaced) {
          // Allow single continuous drag from line 1 directly to line 2
          const otherSeg = this.activeDualSeg === 1 ? 2 : 1;
          const distToActive = this.activeDualSeg === 1 ? r1.dist : r2.dist;
          const distToOther = otherSeg === 1 ? r1.dist : r2.dist;
          if (distToOther < distToActive * 0.85) {
            this.activeDualSeg = otherSeg;
          }
        }

        if (this.activeDualSeg === 1) {
          this.userAnswer.ratio1 = r1.ratio;
        } else {
          this.userAnswer.ratio2 = r2.ratio;
        }
        changed = true;
      } else if (drill === 'angle') {
        const g = this.getAngleGeom();
        const dx = pt.x - g.drawOrigin.x;
        const dy = pt.y - g.drawOrigin.y;
        if (Math.hypot(dx, dy) >= 14) {
          const deg = (radToDeg(Math.atan2(dy, dx)) + 360) % 360;
          this.userAnswer = { angleDeg: deg };
          changed = true;
        }
      } else if (drill === 'aspect') {
        const g = this.getAspectGeom();
        const w = Math.max(24, pt.x - g.anchor.x);
        const h = Math.max(24, pt.y - g.anchor.y);
        // Store normalized to dMin so rotating iPad preserves exact proportions
        this.userAnswer = {
          wNorm: w / g.dMin,
          hNorm: h / g.dMin
        };
        changed = true;
      } else if (drill === 'triangulation') {
        const g = this.getTriangulationGeom();
        const t = g.drawTri;
        const dx = pt.x - t.A.x;
        const dy = pt.y - t.A.y;
        const u = (dx * t.ux + dy * t.uy) / t.baseLen;
        const v = (dx * t.nx + dy * t.ny) / t.baseLen;
        this.userAnswer = { u, v };
        changed = true;
      }

      if (changed) {
        this.render();
        if (this.callbacks.onAnswerChange) this.callbacks.onAnswerChange(this.hasAnswer());
      }
    }

    /* ---------------- Rendering ---------------- */
    render() {
      const ctx = this.ctx;
      const c = this.colors;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      // Clear background
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, this.width, this.height);

      // Subtle studio dot/grid background
      this.drawStudioBackdrop(ctx);

      // Zone divider & labels
      this.drawZones(ctx);

      if (this.spec) {
        switch (this.spec.drill) {
          case 'proportion': this.renderProportion(ctx); break;
          case 'dualSegment': this.renderDualSegment(ctx); break;
          case 'angle': this.renderAngle(ctx); break;
          case 'aspect': this.renderAspect(ctx); break;
          case 'triangulation': this.renderTriangulation(ctx); break;
        }
        this.drawSketchStrokes(ctx);
      }

      ctx.restore();
    }

    drawStudioBackdrop(ctx) {
      const c = this.colors;
      const step = 36;
      ctx.fillStyle = c.grid;
      for (let x = step / 2; x < this.width; x += step) {
        for (let y = step / 2; y < this.height; y += step) {
          ctx.fillRect(x, y, 1.5, 1.5);
        }
      }
    }

    drawZones(ctx) {
      const c = this.colors;
      ctx.save();
      ctx.strokeStyle = c.divider;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      if (this.isPortrait) {
        const y = Math.round(this.height / 2) + 0.5;
        ctx.moveTo(20, y);
        ctx.lineTo(this.width - 20, y);
      } else {
        const x = Math.round(this.width / 2) + 0.5;
        ctx.moveTo(x, 20);
        ctx.lineTo(x, this.height - 20);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Zone corner tags
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillStyle = c.textMuted;
      ctx.textBaseline = 'top';
      ctx.fillText('参考区 · REFERENCE', this.refBox.x + 8, this.refBox.y + 6);
      ctx.fillText('作画区 · PRACTICE', this.drawBox.x + 8, this.drawBox.y + 6);

      if (this.revealed) {
        ctx.textAlign = 'right';
        ctx.fillStyle = c.textMuted;
        ctx.fillText('轻触画布任意处进入下一题', this.drawBox.x + this.drawBox.w - 8, this.drawBox.y + this.drawBox.h - 18);
      }
      ctx.restore();
    }

    drawEndTick(ctx, p, angleRad, len, color) {
      const nx = -Math.sin(angleRad) * (len / 2);
      const ny = Math.cos(angleRad) * (len / 2);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(p.x - nx, p.y - ny);
      ctx.lineTo(p.x + nx, p.y + ny);
      ctx.stroke();
    }

    drawDot(ctx, p, r, fill, stroke = null) {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }

    /* ---- Render 1: Proportion ---- */
    renderProportion(ctx) {
      const c = this.colors;
      const g = this.getProportionGeom();
      const refRad = degToRad(this.spec.refAngle);

      // Reference segment
      ctx.strokeStyle = c.ref;
      ctx.lineWidth = 2.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(g.refA.x, g.refA.y);
      ctx.lineTo(g.refB.x, g.refB.y);
      ctx.stroke();

      this.drawEndTick(ctx, g.refA, refRad, 16, c.ref);
      this.drawEndTick(ctx, g.refB, refRad, 16, c.ref);

      // Reference target marker
      this.drawEndTick(ctx, g.refTarget, refRad, 26, c.primary);
      this.drawDot(ctx, g.refTarget, 6, c.primary, c.bg);

      // Draw segment
      ctx.strokeStyle = c.refDim;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(g.drawA.x, g.drawA.y);
      ctx.lineTo(g.drawB.x, g.drawB.y);
      ctx.stroke();

      this.drawEndTick(ctx, g.drawA, g.drawRad, 16, c.ref);
      this.drawEndTick(ctx, g.drawB, g.drawRad, 16, c.ref);

      if (!this.userAnswer && !this.activeStroke) {
        ctx.font = '500 13px -apple-system, "PingFang SC", sans-serif';
        ctx.fillStyle = c.textMuted;
        ctx.textAlign = 'center';
        ctx.fillText(
          this.sketchMode ? '徒手划一条短刻线切过目标线段定位' : '在线段上点击或拖动定位',
          (g.drawA.x + g.drawB.x) / 2,
          Math.max(g.drawA.y, g.drawB.y) + 34
        );
      }

      // User marker
      if (this.userAnswer) {
        const up = {
          x: g.drawA.x + (g.drawB.x - g.drawA.x) * this.userAnswer.ratio,
          y: g.drawA.y + (g.drawB.y - g.drawA.y) * this.userAnswer.ratio
        };

        // Highlight left segment lightly
        ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(g.drawA.x, g.drawA.y);
        ctx.lineTo(up.x, up.y);
        ctx.stroke();

        // Revealed truth overlay
        if (this.revealed) {
          // Error gap highlight
          ctx.strokeStyle = c.danger;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(up.x, up.y);
          ctx.lineTo(g.drawTruth.x, g.drawTruth.y);
          ctx.stroke();

          this.drawEndTick(ctx, g.drawTruth, g.drawRad, 30, c.truth);
          this.drawDot(ctx, g.drawTruth, 6, c.truth, c.bg);
        }

        this.drawEndTick(ctx, up, g.drawRad, 26, c.user);
        this.drawDot(ctx, up, this.isDragging ? 8 : 6, c.user, c.bg);

        // Touch halo when dragging with finger
        if (this.isDragging && this.pointerType === 'touch') {
          ctx.beginPath();
          ctx.arc(up.x, up.y, 24, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    /* ---- Render 1.5: Dual-Segment Point & Connect ---- */
    renderDualSegment(ctx) {
      const c = this.colors;
      const { ref, draw } = this.getDualSegmentGeom();

      const drawSegWithTicks = (a, b, color, label) => {
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        this.drawEndTick(ctx, a, ang, 14, color);
        this.drawEndTick(ctx, b, ang, 14, color);
        if (label) {
          ctx.font = '700 11px -apple-system, sans-serif';
          ctx.fillStyle = c.textMuted;
          ctx.textAlign = 'center';
          ctx.fillText(label, a.x - Math.cos(ang) * 16, a.y - Math.sin(ang) * 16 + 4);
        }
      };

      // Reference pair + connecting chord
      drawSegWithTicks(ref.l1a, ref.l1b, c.ref, 'L1');
      drawSegWithTicks(ref.l2a, ref.l2b, c.ref, 'L2');

      ctx.strokeStyle = c.primary;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(ref.p1.x, ref.p1.y);
      ctx.lineTo(ref.p2.x, ref.p2.y);
      ctx.stroke();
      this.drawDot(ctx, ref.p1, 5.5, c.primary, c.bg);
      this.drawDot(ctx, ref.p2, 5.5, c.primary, c.bg);

      // Practice pair
      drawSegWithTicks(draw.l1a, draw.l1b, c.refDim, "L1'");
      drawSegWithTicks(draw.l2a, draw.l2b, c.refDim, "L2'");

      const ans = this.userAnswer;
      const hasP1 = ans && ans.ratio1 !== null;
      const hasP2 = ans && ans.ratio2 !== null;

      if (!hasP1 && !hasP2 && !this.activeStroke) {
        ctx.font = '500 13px -apple-system, "PingFang SC", sans-serif';
        ctx.fillStyle = c.textMuted;
        ctx.textAlign = 'center';
        ctx.fillText(
          this.sketchMode ? "一笔徒手画出穿过 L1' 与 L2' 的连线" : "在 L1' 与 L2' 上分别点选（或直接拖线连接）",
          this.drawBox.x + this.drawBox.w / 2,
          this.drawBox.y + this.drawBox.h - 28
        );
      }

      const up1 = hasP1 ? {
        x: draw.l1a.x + (draw.l1b.x - draw.l1a.x) * ans.ratio1,
        y: draw.l1a.y + (draw.l1b.y - draw.l1a.y) * ans.ratio1
      } : null;
      const up2 = hasP2 ? {
        x: draw.l2a.x + (draw.l2b.x - draw.l2a.x) * ans.ratio2,
        y: draw.l2a.y + (draw.l2b.y - draw.l2a.y) * ans.ratio2
      } : null;

      // Ground-truth overlay on reveal
      if (this.revealed) {
        if (up1) {
          ctx.strokeStyle = c.danger;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(up1.x, up1.y);
          ctx.lineTo(draw.p1.x, draw.p1.y);
          ctx.stroke();
        }
        if (up2) {
          ctx.strokeStyle = c.danger;
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(up2.x, up2.y);
          ctx.lineTo(draw.p2.x, draw.p2.y);
          ctx.stroke();
        }

        ctx.strokeStyle = c.truth;
        ctx.lineWidth = 2.75;
        ctx.beginPath();
        ctx.moveTo(draw.p1.x, draw.p1.y);
        ctx.lineTo(draw.p2.x, draw.p2.y);
        ctx.stroke();
        this.drawDot(ctx, draw.p1, 6, c.truth, c.bg);
        this.drawDot(ctx, draw.p2, 6, c.truth, c.bg);
      }

      // User connecting line + markers
      if (up1 && up2) {
        ctx.strokeStyle = c.user;
        ctx.lineWidth = this.sketchMode ? 2 : 2.5;
        ctx.setLineDash(this.sketchMode ? [6, 4] : []);
        ctx.beginPath();
        ctx.moveTo(up1.x, up1.y);
        ctx.lineTo(up2.x, up2.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (up1) this.drawDot(ctx, up1, 6, c.user, c.bg);
      if (up2) this.drawDot(ctx, up2, 6, c.user, c.bg);
    }

    /* ---- Render 2: Angle Sighting ---- */
    renderAngle(ctx) {
      const c = this.colors;
      const g = this.getAngleGeom();

      // Easy mode: subtle horizontal/vertical reference crosshair
      if (this.spec.showRefCross) {
        ctx.strokeStyle = c.guide;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(g.refOrigin.x - g.refLen * 0.9, g.refOrigin.y);
        ctx.lineTo(g.refOrigin.x + g.refLen * 0.9, g.refOrigin.y);
        ctx.moveTo(g.refOrigin.x, g.refOrigin.y - g.refLen * 0.9);
        ctx.lineTo(g.refOrigin.x, g.refOrigin.y + g.refLen * 0.9);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Hard mode: subtle tilted distractor frame around reference
      if (this.spec.distractorAngle !== null) {
        ctx.save();
        ctx.translate(g.refOrigin.x, g.refOrigin.y);
        ctx.rotate(degToRad(this.spec.distractorAngle));
        const sz = g.refLen * 1.45;
        ctx.strokeStyle = c.guide;
        ctx.lineWidth = 1;
        ctx.strokeRect(-sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }

      // Reference segment
      ctx.strokeStyle = c.ref;
      ctx.lineWidth = 2.75;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(g.refOrigin.x, g.refOrigin.y);
      ctx.lineTo(g.refEnd.x, g.refEnd.y);
      ctx.stroke();
      this.drawDot(ctx, g.refOrigin, 5, c.primary, c.bg);

      // Practice subtle guide circle (precision mode only)
      if (!this.sketchMode) {
        ctx.beginPath();
        ctx.arc(g.drawOrigin.x, g.drawOrigin.y, g.drawLen, 0, Math.PI * 2);
        ctx.strokeStyle = c.divider;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      if (!this.userAnswer && !this.activeStroke) {
        ctx.font = '500 13px -apple-system, "PingFang SC", sans-serif';
        ctx.fillStyle = c.textMuted;
        ctx.textAlign = 'center';
        ctx.fillText(
          this.sketchMode ? '在作画区任意位置一笔徒手画出平行直线（自动拟合角度）' : '从中心向外拖动，复刻相同倾斜角度',
          g.drawOrigin.x,
          g.drawOrigin.y + g.drawLen + 26
        );
      }

      if (this.userAnswer) {
        const uRad = degToRad(this.userAnswer.angleDeg);
        const origin = (this.sketchMode && this.userAnswer.fittedLine)
          ? this.userAnswer.fittedLine.startPt
          : g.drawOrigin;
        const rayLen = (this.sketchMode && this.userAnswer.fittedLine)
          ? Math.max(40, this.userAnswer.fittedLine.length)
          : g.drawLen;
        const uEnd = {
          x: origin.x + Math.cos(uRad) * rayLen,
          y: origin.y + Math.sin(uRad) * rayLen
        };
        const tEnd = {
          x: origin.x + Math.cos(g.rad) * rayLen,
          y: origin.y + Math.sin(g.rad) * rayLen
        };

        // Revealed truth overlay + error wedge
        if (this.revealed) {
          let diff = uRad - g.rad;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;

          ctx.beginPath();
          ctx.moveTo(origin.x, origin.y);
          ctx.arc(origin.x, origin.y, rayLen * 0.65, g.rad, g.rad + diff, diff < 0);
          ctx.closePath();
          ctx.fillStyle = 'rgba(248, 113, 113, 0.22)';
          ctx.fill();

          ctx.strokeStyle = c.truth;
          ctx.lineWidth = 2.75;
          ctx.beginPath();
          ctx.moveTo(origin.x, origin.y);
          ctx.lineTo(tEnd.x, tEnd.y);
          ctx.stroke();
        }

        // User fitted ray
        ctx.strokeStyle = c.user;
        ctx.lineWidth = this.sketchMode ? 2 : 2.75;
        ctx.setLineDash(this.sketchMode ? [6, 4] : []);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(origin.x, origin.y);
        ctx.lineTo(uEnd.x, uEnd.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (!this.sketchMode) {
          this.drawDot(ctx, uEnd, this.isDragging ? 7 : 5, c.user, c.bg);
        }
      }

      if (!this.sketchMode) {
        this.drawDot(ctx, g.drawOrigin, 5.5, c.ref, c.bg);
      }
    }

    /* ---- Render 3: Aspect Ratio ---- */
    renderAspect(ctx) {
      const c = this.colors;
      const g = this.getAspectGeom();
      const r = g.refRect;

      // Reference rectangle
      ctx.fillStyle = 'rgba(232, 234, 239, 0.06)';
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeStyle = c.ref;
      ctx.lineWidth = 2.25;
      ctx.strokeRect(r.x, r.y, r.w, r.h);

      // Subtle center cross in easy mode
      if (this.spec.showGuide) {
        ctx.strokeStyle = c.guide;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(r.x + r.w / 2, r.y);
        ctx.lineTo(r.x + r.w / 2, r.y + r.h);
        ctx.moveTo(r.x, r.y + r.h / 2);
        ctx.lineTo(r.x + r.w, r.y + r.h / 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Draw zone anchor corner (precision mode only)
      if (!this.sketchMode) {
        this.drawDot(ctx, g.anchor, 5.5, c.primary, c.bg);
      }

      if (!this.userAnswer && !this.activeStroke) {
        if (!this.sketchMode) {
          ctx.strokeStyle = c.refDim;
          ctx.lineWidth = 1.5;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.moveTo(g.anchor.x + 48, g.anchor.y);
          ctx.lineTo(g.anchor.x, g.anchor.y);
          ctx.lineTo(g.anchor.x, g.anchor.y + 48);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        ctx.font = '500 13px -apple-system, "PingFang SC", sans-serif';
        ctx.fillStyle = c.textMuted;
        ctx.textAlign = 'center';
        ctx.fillText(
          this.sketchMode ? '在作画区徒手画出一个同比例矩形（支持多笔勾勒，画完点提交）' : '向右下方拖动，拉出相同宽高比的矩形',
          this.drawBox.x + this.drawBox.w / 2,
          this.drawBox.y + this.drawBox.h * 0.72
        );
      }

      if (this.userAnswer) {
        const isSketchBox = this.sketchMode && this.userAnswer.sketchBox;
        const bx = isSketchBox ? this.userAnswer.sketchBox.x : g.anchor.x;
        const by = isSketchBox ? this.userAnswer.sketchBox.y : g.anchor.y;
        const uw = isSketchBox ? this.userAnswer.sketchBox.w : this.userAnswer.wNorm * g.dMin;
        const uh = isSketchBox ? this.userAnswer.sketchBox.h : this.userAnswer.hNorm * g.dMin;

        // Revealed truth rectangle matched to the exact same area as user's box
        if (this.revealed) {
          const area = uw * uh;
          const tw = Math.sqrt(area * this.spec.targetAspect);
          const th = Math.sqrt(area / this.spec.targetAspect);
          const tx = isSketchBox ? bx + (uw - tw) / 2 : bx;
          const ty = isSketchBox ? by + (uh - th) / 2 : by;

          ctx.fillStyle = 'rgba(52, 211, 153, 0.1)';
          ctx.fillRect(tx, ty, tw, th);
          ctx.strokeStyle = c.truth;
          ctx.lineWidth = 2.25;
          ctx.setLineDash([6, 4]);
          ctx.strokeRect(tx, ty, tw, th);
          ctx.setLineDash([]);
        }

        // User rectangle (fitted bounding box in sketch mode)
        ctx.fillStyle = 'rgba(245, 158, 11, 0.06)';
        ctx.fillRect(bx, by, uw, uh);
        ctx.strokeStyle = c.user;
        ctx.lineWidth = isSketchBox ? 1.5 : 2.25;
        ctx.setLineDash(isSketchBox ? [5, 4] : []);
        ctx.strokeRect(bx, by, uw, uh);
        ctx.setLineDash([]);

        if (!isSketchBox) {
          this.drawDot(ctx, { x: bx + uw, y: by + uh }, this.isDragging ? 8 : 6, c.user, c.bg);
        }
      }
    }

    /* ---- Render 4: Triangulation ---- */
    renderTriangulation(ctx) {
      const c = this.colors;
      const { refTri, drawTri } = this.getTriangulationGeom();

      // Reference triangle
      ctx.beginPath();
      ctx.moveTo(refTri.A.x, refTri.A.y);
      ctx.lineTo(refTri.B.x, refTri.B.y);
      ctx.lineTo(refTri.C.x, refTri.C.y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(232, 234, 239, 0.06)';
      ctx.fill();
      ctx.strokeStyle = c.ref;
      ctx.lineWidth = 2.25;
      ctx.lineJoin = 'round';
      ctx.stroke();

      this.drawDot(ctx, refTri.A, 4.5, c.ref);
      this.drawDot(ctx, refTri.B, 4.5, c.ref);
      this.drawDot(ctx, refTri.C, 6, c.primary, c.bg);

      ctx.font = '700 12px -apple-system, sans-serif';
      ctx.fillStyle = c.textSecondary;
      ctx.textAlign = 'center';
      ctx.fillText('A', refTri.A.x - 14, refTri.A.y + 4);
      ctx.fillText('B', refTri.B.x + 14, refTri.B.y + 4);
      ctx.fillStyle = c.primary;
      ctx.fillText('C', refTri.C.x, refTri.C.y + (this.spec.apexSign < 0 ? -14 : 18));

      // Draw base A'B'
      ctx.strokeStyle = c.ref;
      ctx.lineWidth = 2.75;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(drawTri.A.x, drawTri.A.y);
      ctx.lineTo(drawTri.B.x, drawTri.B.y);
      ctx.stroke();

      this.drawDot(ctx, drawTri.A, 5, c.ref);
      this.drawDot(ctx, drawTri.B, 5, c.ref);
      ctx.fillStyle = c.textSecondary;
      ctx.fillText("A'", drawTri.A.x - 14, drawTri.A.y + 4);
      ctx.fillText("B'", drawTri.B.x + 14, drawTri.B.y + 4);

      if (!this.userAnswer && !this.activeStroke) {
        ctx.font = '500 13px -apple-system, "PingFang SC", sans-serif';
        ctx.fillStyle = c.textMuted;
        ctx.textAlign = 'center';
        ctx.fillText(
          this.sketchMode ? "从 A'、B' 徒手画两条斜线交汇定 C'（画完点提交）" : "在作画区点击或拖动，定位顶点 C'",
          this.drawBox.x + this.drawBox.w / 2,
          this.drawBox.y + this.drawBox.h * 0.25
        );
      }

      if (this.userAnswer) {
        const uPt = {
          x: drawTri.A.x + drawTri.ux * (this.userAnswer.u * drawTri.baseLen) + drawTri.nx * (this.userAnswer.v * drawTri.baseLen),
          y: drawTri.A.y + drawTri.uy * (this.userAnswer.u * drawTri.baseLen) + drawTri.ny * (this.userAnswer.v * drawTri.baseLen)
        };

        // Revealed truth triangle
        if (this.revealed) {
          ctx.beginPath();
          ctx.moveTo(drawTri.A.x, drawTri.A.y);
          ctx.lineTo(drawTri.B.x, drawTri.B.y);
          ctx.lineTo(drawTri.C.x, drawTri.C.y);
          ctx.closePath();
          ctx.fillStyle = 'rgba(52, 211, 153, 0.1)';
          ctx.fill();
          ctx.strokeStyle = c.truth;
          ctx.lineWidth = 2.25;
          ctx.stroke();

          // Error vector between user C' and true C'
          ctx.strokeStyle = c.danger;
          ctx.lineWidth = 2;
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(uPt.x, uPt.y);
          ctx.lineTo(drawTri.C.x, drawTri.C.y);
          ctx.stroke();
          ctx.setLineDash([]);

          this.drawDot(ctx, drawTri.C, 6, c.truth, c.bg);
        }

        // User triangle lines
        ctx.strokeStyle = c.user;
        ctx.lineWidth = 2;
        ctx.setLineDash(this.revealed ? [] : [6, 4]);
        ctx.beginPath();
        ctx.moveTo(drawTri.A.x, drawTri.A.y);
        ctx.lineTo(uPt.x, uPt.y);
        ctx.lineTo(drawTri.B.x, drawTri.B.y);
        ctx.stroke();
        ctx.setLineDash([]);

        this.drawDot(ctx, uPt, this.isDragging ? 8 : 6, c.user, c.bg);

        if (this.isDragging && this.pointerType === 'touch') {
          ctx.beginPath();
          ctx.arc(uPt.x, uPt.y, 24, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(245, 158, 11, 0.45)';
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }
  }

  global.PracticeCanvas = PracticeCanvas;
})(window);
