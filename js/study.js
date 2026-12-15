/* ============================================================
   study.js — Custom Reference Image Study Canvas
   Features:
   - Upload custom reference image (+ built-in sculptural presets)
   - Polyline blocking-in, Straight-line segment, & Hard Freehand tools
   - 1-Click Overlay Comparison with adjustable opacity slider
   - 1-Click Horizontal Flip (水平反转检错) & Upside-down (倒置临摹)
   - Optional Plumb/Level Grid + Undo / Clear + Export PNG
   ============================================================ */

(function (global) {
  class StudyCanvas {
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
      this.refFrame = { x: 0, y: 0, w: 100, h: 100 };
      this.drawFrame = { x: 0, y: 0, w: 100, h: 100 };

      this.refImage = null; // HTMLImageElement or HTMLCanvasElement
      this.refAspect = 4 / 5;

      // Tools: 'polyline' | 'line' | 'freehand'
      this.tool = 'polyline';
      this.overlayEnabled = false;
      this.overlayOpacity = 0.45;
      this.flipH = false;
      this.upsideDown = false;
      this.showGrid = false;

      // Strokes stored in normalized [0..1, 0..1] unflipped frame coords:
      // { type: 'polyline'|'line'|'freehand', points: [{x, y}, ...] }
      this.strokes = [];
      this.activePolyline = null;
      this.draftLine = null;
      this.activeFreehand = null;
      this.hoverPt = null;

      this.isDrawing = false;
      this.activePointerId = null;

      this.colors = this.readThemeColors();
      this.bindEvents();
      this.loadPreset('sculptural');
    }

    readThemeColors() {
      const s = getComputedStyle(document.documentElement);
      const get = (k, fb) => (s.getPropertyValue(k) || '').trim() || fb;
      return {
        bg: get('--bg-canvas', '#17181c'),
        ref: get('--canvas-ref', '#e8eaef'),
        divider: get('--canvas-divider', 'rgba(255,255,255,0.08)'),
        grid: get('--canvas-grid', 'rgba(255,255,255,0.04)'),
        guide: get('--canvas-guide', 'rgba(148,163,184,0.28)'),
        user: get('--accent-user', '#f59e0b'),
        primary: get('--accent-primary', '#38bdf8'),
        truth: get('--accent-truth', '#34d399'),
        textMuted: get('--text-muted', '#69707d'),
        textSecondary: get('--text-secondary', '#9ba1ae'),
        frameBg: get('--bg-surface', '#1b1d22')
      };
    }

    refreshTheme() {
      this.colors = this.readThemeColors();
      this.render();
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const rect = parent.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;

      this.width = Math.max(300, rect.width);
      this.height = Math.max(260, rect.height);
      this.dpr = Math.min(window.devicePixelRatio || 1, 3);

      this.canvas.width = Math.round(this.width * this.dpr);
      this.canvas.height = Math.round(this.height * this.dpr);
      this.canvas.style.width = `${this.width}px`;
      this.canvas.style.height = `${this.height}px`;

      this.isPortrait = this.height > this.width * 1.05;
      const pad = Math.min(this.width, this.height) * 0.035;
      const labelH = 22;

      if (this.isPortrait) {
        const halfH = this.height / 2;
        this.refBox = { x: pad, y: pad + labelH, w: this.width - pad * 2, h: halfH - pad * 1.5 - labelH };
        this.drawBox = { x: pad, y: halfH + pad * 0.5 + labelH, w: this.width - pad * 2, h: halfH - pad * 1.5 - labelH };
      } else {
        const halfW = this.width / 2;
        this.refBox = { x: pad, y: pad + labelH, w: halfW - pad * 1.5, h: this.height - pad * 2 - labelH };
        this.drawBox = { x: halfW + pad * 0.5, y: pad + labelH, w: halfW - pad * 1.5, h: this.height - pad * 2 - labelH };
      }

      this.computeFrames();
      this.render();
    }

    computeFrames() {
      const aspect = this.refAspect || 1;
      const fitIn = (box) => {
        let w = box.w;
        let h = w / aspect;
        if (h > box.h) {
          h = box.h;
          w = h * aspect;
        }
        return {
          x: box.x + (box.w - w) / 2,
          y: box.y + (box.h - h) / 2,
          w,
          h
        };
      };
      this.refFrame = fitIn(this.refBox);
      this.drawFrame = fitIn(this.drawBox);
    }

    /* ---------------- Built-in Sculptural Reference Presets ---------------- */
    loadPreset(presetName) {
      const off = document.createElement('canvas');
      off.width = 640;
      off.height = 800;
      const c = off.getContext('2d');

      // Matte neutral studio backdrop
      c.fillStyle = '#20232a';
      c.fillRect(0, 0, off.width, off.height);

      if (presetName === 'sculptural') {
        // Classic Bargue-inspired geometric head/bust plane block-in silhouette
        const grad = c.createLinearGradient(160, 100, 500, 700);
        grad.addColorStop(0, '#d8dce5');
        grad.addColorStop(0.55, '#8b93a5');
        grad.addColorStop(1, '#3e4452');

        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(310, 95);
        c.lineTo(445, 130);
        c.lineTo(498, 250);
        c.lineTo(476, 395);
        c.lineTo(418, 520);
        c.lineTo(352, 578);
        c.lineTo(378, 665);
        c.lineTo(505, 725);
        c.lineTo(135, 725);
        c.lineTo(222, 650);
        c.lineTo(240, 545);
        c.lineTo(188, 455);
        c.lineTo(162, 330);
        c.lineTo(192, 180);
        c.closePath();
        c.fill();

        // Shadow plane facet
        c.fillStyle = 'rgba(22, 24, 30, 0.42)';
        c.beginPath();
        c.moveTo(310, 95);
        c.lineTo(368, 235);
        c.lineTo(355, 365);
        c.lineTo(385, 455);
        c.lineTo(352, 578);
        c.lineTo(240, 545);
        c.lineTo(188, 455);
        c.lineTo(162, 330);
        c.lineTo(192, 180);
        c.closePath();
        c.fill();

        // Subtle structural axis lines
        c.strokeStyle = 'rgba(255,255,255,0.22)';
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(175, 295);
        c.lineTo(485, 315); // brow tilt
        c.moveTo(210, 425);
        c.lineTo(458, 438); // nose base
        c.stroke();
      } else {
        // Still-life geometric vessels & negative space composition
        c.fillStyle = '#c4cbd8';
        c.beginPath();
        c.moveTo(225, 145);
        c.lineTo(315, 145);
        c.lineTo(335, 260);
        c.lineTo(395, 390);
        c.lineTo(370, 620);
        c.lineTo(175, 620);
        c.lineTo(150, 390);
        c.lineTo(205, 260);
        c.closePath();
        c.fill();

        // Handle negative space
        c.strokeStyle = '#c4cbd8';
        c.lineWidth = 26;
        c.lineJoin = 'round';
        c.beginPath();
        c.moveTo(328, 240);
        c.lineTo(455, 265);
        c.lineTo(465, 430);
        c.lineTo(380, 485);
        c.stroke();

        // Tilted geometric prism beside vessel
        c.fillStyle = '#757e92';
        c.beginPath();
        c.moveTo(355, 515);
        c.lineTo(525, 465);
        c.lineTo(555, 650);
        c.lineTo(385, 685);
        c.closePath();
        c.fill();
      }

      this.refImage = off;
      this.refAspect = off.width / off.height;
      this.computeFrames();
      this.render();
    }

    loadImageFile(file) {
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          this.refImage = img;
          this.refAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
          this.computeFrames();
          this.render();
          if (this.callbacks.onImageLoaded) this.callbacks.onImageLoaded(file.name);
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    }

    /* ---------------- Tool & View Controls ---------------- */
    setTool(tool) {
      this.finishPolyline();
      this.tool = tool;
      this.render();
    }

    finishPolyline() {
      if (this.activePolyline && this.activePolyline.points.length >= 2) {
        this.strokes.push(this.activePolyline);
      }
      this.activePolyline = null;
      this.hoverPt = null;
      this.notifyStrokeChange();
      this.render();
    }

    setOverlay(enabled) {
      this.overlayEnabled = Boolean(enabled);
      this.render();
    }

    setOverlayOpacity(val) {
      this.overlayOpacity = Math.max(0, Math.min(1, val));
      this.render();
    }

    setFlipH(enabled) {
      this.flipH = Boolean(enabled);
      this.render();
    }

    setUpsideDown(enabled) {
      this.upsideDown = Boolean(enabled);
      this.render();
    }

    setShowGrid(enabled) {
      this.showGrid = Boolean(enabled);
      this.render();
    }

    undo() {
      if (this.activePolyline) {
        this.activePolyline.points.pop();
        if (this.activePolyline.points.length === 0) {
          this.activePolyline = null;
        }
      } else if (this.strokes.length) {
        this.strokes.pop();
      }
      this.notifyStrokeChange();
      this.render();
    }

    clear() {
      this.strokes = [];
      this.activePolyline = null;
      this.draftLine = null;
      this.activeFreehand = null;
      this.notifyStrokeChange();
      this.render();
    }

    notifyStrokeChange() {
      if (this.callbacks.onStrokesChange) {
        const count = this.strokes.length + (this.activePolyline ? 1 : 0);
        this.callbacks.onStrokesChange(count, Boolean(this.activePolyline));
      }
    }

    /* ---------------- Coordinate Mapping (Respecting Flip & UpsideDown) ---------------- */
    screenToNorm(pt) {
      const f = this.drawFrame;
      let nx = (pt.x - f.x) / f.w;
      let ny = (pt.y - f.y) / f.h;
      if (this.upsideDown) {
        nx = 1 - nx;
        ny = 1 - ny;
      }
      if (this.flipH) {
        nx = 1 - nx;
      }
      return { x: nx, y: ny };
    }

    normToScreen(normPt, frame = this.drawFrame) {
      let nx = normPt.x;
      let ny = normPt.y;
      if (this.flipH) {
        nx = 1 - nx;
      }
      if (this.upsideDown) {
        nx = 1 - nx;
        ny = 1 - ny;
      }
      return {
        x: frame.x + nx * frame.w,
        y: frame.y + ny * frame.h
      };
    }

    inDrawFrame(pt) {
      const f = this.drawFrame;
      const m = 18;
      return pt.x >= f.x - m && pt.x <= f.x + f.w + m &&
             pt.y >= f.y - m && pt.y <= f.y + f.h + m;
    }

    getLocalPoint(e) {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    /* ---------------- Pointer Events ---------------- */
    bindEvents() {
      this.canvas.addEventListener('pointerdown', (e) => this.onPointerDown(e));
      this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
      this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
      this.canvas.addEventListener('pointercancel', (e) => this.onPointerUp(e));
      this.canvas.addEventListener('dblclick', (e) => {
        if (this.tool === 'polyline' && this.activePolyline) {
          e.preventDefault();
          this.finishPolyline();
        }
      });
      window.addEventListener('resize', () => this.resize());
    }

    onPointerDown(e) {
      e.preventDefault();
      const pt = this.getLocalPoint(e);
      if (!this.inDrawFrame(pt)) return;

      const norm = this.screenToNorm(pt);

      if (this.tool === 'polyline') {
        if (!this.activePolyline) {
          this.activePolyline = { type: 'polyline', points: [norm] };
        } else {
          // Snap close to starting vertex if tapped within 14px and >= 3 points
          const firstScreen = this.normToScreen(this.activePolyline.points[0]);
          if (this.activePolyline.points.length >= 3 && Math.hypot(pt.x - firstScreen.x, pt.y - firstScreen.y) <= 16) {
            this.activePolyline.points.push({ ...this.activePolyline.points[0] });
            this.finishPolyline();
            return;
          }
          this.activePolyline.points.push(norm);
        }
        this.hoverPt = norm;
        this.notifyStrokeChange();
        this.render();
        return;
      }

      this.isDrawing = true;
      this.activePointerId = e.pointerId;
      try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}

      if (this.tool === 'line') {
        this.draftLine = { type: 'line', points: [norm, norm] };
      } else if (this.tool === 'freehand') {
        this.activeFreehand = { type: 'freehand', points: [norm] };
      }
      this.render();
    }

    onPointerMove(e) {
      const pt = this.getLocalPoint(e);
      if (this.tool === 'polyline' && this.activePolyline) {
        if (this.inDrawFrame(pt)) {
          this.hoverPt = this.screenToNorm(pt);
          this.render();
        }
        return;
      }

      if (!this.isDrawing || e.pointerId !== this.activePointerId) return;
      e.preventDefault();
      const norm = this.screenToNorm(pt);

      if (this.tool === 'line' && this.draftLine) {
        this.draftLine.points[1] = norm;
        this.render();
      } else if (this.tool === 'freehand' && this.activeFreehand) {
        const pts = this.activeFreehand.points;
        const last = this.normToScreen(pts[pts.length - 1]);
        if (Math.hypot(pt.x - last.x, pt.y - last.y) >= 2.2) {
          pts.push(norm);
          this.render();
        }
      }
    }

    onPointerUp(e) {
      if (!this.isDrawing || e.pointerId !== this.activePointerId) return;
      this.isDrawing = false;
      this.activePointerId = null;

      if (this.tool === 'line' && this.draftLine) {
        const p0 = this.normToScreen(this.draftLine.points[0]);
        const p1 = this.normToScreen(this.draftLine.points[1]);
        if (Math.hypot(p1.x - p0.x, p1.y - p0.y) >= 8) {
          this.strokes.push(this.draftLine);
        }
        this.draftLine = null;
        this.notifyStrokeChange();
      } else if (this.tool === 'freehand' && this.activeFreehand) {
        if (this.activeFreehand.points.length >= 2) {
          this.strokes.push(this.activeFreehand);
        }
        this.activeFreehand = null;
        this.notifyStrokeChange();
      }
      this.render();
    }

    /* ---------------- Rendering ---------------- */
    drawTransformedImage(ctx, frame, alpha = 1) {
      if (!this.refImage) return;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.rect(frame.x, frame.y, frame.w, frame.h);
      ctx.clip();

      const cx = frame.x + frame.w / 2;
      const cy = frame.y + frame.h / 2;
      ctx.translate(cx, cy);
      if (this.upsideDown) ctx.rotate(Math.PI);
      if (this.flipH) ctx.scale(-1, 1);

      ctx.drawImage(this.refImage, -frame.w / 2, -frame.h / 2, frame.w, frame.h);
      ctx.restore();
    }

    drawAlignmentGrid(ctx, frame) {
      if (!this.showGrid) return;
      ctx.save();
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.25)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      // 2x2 center crosshair + 3x3 rule of thirds
      [0.25, 0.5, 0.75].forEach((t) => {
        const x = frame.x + frame.w * t;
        const y = frame.y + frame.h * t;
        ctx.moveTo(x, frame.y);
        ctx.lineTo(x, frame.y + frame.h);
        ctx.moveTo(frame.x, y);
        ctx.lineTo(frame.x + frame.w, y);
      });
      ctx.stroke();
      ctx.restore();
    }

    drawStrokeList(ctx, frame) {
      const all = [...this.strokes];
      if (this.activePolyline) all.push(this.activePolyline);
      if (this.draftLine) all.push(this.draftLine);
      if (this.activeFreehand) all.push(this.activeFreehand);

      ctx.save();
      ctx.beginPath();
      ctx.rect(frame.x - 2, frame.y - 2, frame.w + 4, frame.h + 4);
      ctx.clip();

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      for (const st of all) {
        if (!st.points.length) continue;
        const isActive = st === this.activePolyline || st === this.draftLine;
        ctx.strokeStyle = this.overlayEnabled ? '#38bdf8' : (isActive ? this.colors.primary : this.colors.user);
        ctx.lineWidth = this.overlayEnabled ? 2.6 : 2.25;

        ctx.beginPath();
        const p0 = this.normToScreen(st.points[0], frame);
        ctx.moveTo(p0.x, p0.y);
        for (let i = 1; i < st.points.length; i++) {
          const p = this.normToScreen(st.points[i], frame);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();

        // Draw subtle vertex nodes for polylines
        if (st.type === 'polyline') {
          for (let i = 0; i < st.points.length; i++) {
            const p = this.normToScreen(st.points[i], frame);
            ctx.beginPath();
            ctx.arc(p.x, p.y, isActive ? 4 : 2.5, 0, Math.PI * 2);
            ctx.fillStyle = isActive && i === 0 ? this.colors.truth : ctx.strokeStyle;
            ctx.fill();
          }
        }
      }

      // Live rubber-band preview for active polyline
      if (this.activePolyline && this.hoverPt && this.activePolyline.points.length) {
        const last = this.normToScreen(this.activePolyline.points[this.activePolyline.points.length - 1], frame);
        const cur = this.normToScreen(this.hoverPt, frame);
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(last.x, last.y);
        ctx.lineTo(cur.x, cur.y);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.restore();
    }

    render() {
      if (!this.width || !this.height) return;
      const ctx = this.ctx;
      const c = this.colors;
      ctx.save();
      ctx.scale(this.dpr, this.dpr);

      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, this.width, this.height);

      // Divider
      ctx.strokeStyle = c.divider;
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 6]);
      ctx.beginPath();
      if (this.isPortrait) {
        const y = Math.round(this.height / 2) + 0.5;
        ctx.moveTo(18, y);
        ctx.lineTo(this.width - 18, y);
      } else {
        const x = Math.round(this.width / 2) + 0.5;
        ctx.moveTo(x, 18);
        ctx.lineTo(x, this.height - 18);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      // Labels
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';
      ctx.fillStyle = c.textMuted;
      ctx.textBaseline = 'top';
      const statusTags = [];
      if (this.flipH) statusTags.push('已水平翻转');
      if (this.upsideDown) statusTags.push('倒置模式');
      const tagStr = statusTags.length ? ` · ${statusTags.join(' / ')}` : '';
      ctx.fillText(`参考图 · REFERENCE${tagStr}`, this.refBox.x, this.refBox.y - 18);
      ctx.fillText(
        this.overlayEnabled ? `叠图检错区 · OVERLAY (${Math.round(this.overlayOpacity * 100)}%)` : `1:1 起稿画布 · SIGHT-SIZE`,
        this.drawBox.x,
        this.drawBox.y - 18
      );

      // Frame backgrounds
      ctx.fillStyle = c.frameBg;
      ctx.fillRect(this.refFrame.x, this.refFrame.y, this.refFrame.w, this.refFrame.h);
      ctx.fillRect(this.drawFrame.x, this.drawFrame.y, this.drawFrame.w, this.drawFrame.h);

      // Reference image in refFrame
      this.drawTransformedImage(ctx, this.refFrame, 1);

      // Optional 1:1 Overlay image inside drawFrame
      if (this.overlayEnabled) {
        this.drawTransformedImage(ctx, this.drawFrame, this.overlayOpacity);
      }

      // Optional alignment grids
      this.drawAlignmentGrid(ctx, this.refFrame);
      this.drawAlignmentGrid(ctx, this.drawFrame);

      // User strokes in drawFrame
      this.drawStrokeList(ctx, this.drawFrame);

      // Frame borders
      ctx.strokeStyle = c.divider;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(this.refFrame.x, this.refFrame.y, this.refFrame.w, this.refFrame.h);
      ctx.strokeStyle = this.overlayEnabled ? 'rgba(56, 189, 248, 0.55)' : c.guide;
      ctx.strokeRect(this.drawFrame.x, this.drawFrame.y, this.drawFrame.w, this.drawFrame.h);

      // Empty hint in drawFrame
      if (!this.strokes.length && !this.activePolyline && !this.draftLine && !this.activeFreehand) {
        ctx.font = '500 13px -apple-system, "PingFang SC", sans-serif';
        ctx.fillStyle = c.textMuted;
        ctx.textAlign = 'center';
        const hint = this.tool === 'polyline'
          ? '依次点击顶点用折线概括轮廓（点起点闭合，或点下方“新起一段”）'
          : this.tool === 'line'
            ? '按住拖动拉出硬朗直线起稿'
            : '无压感硬边铅笔，自由起稿抓形';
        ctx.fillText(hint, this.drawFrame.x + this.drawFrame.w / 2, this.drawFrame.y + this.drawFrame.h / 2);
      }

      ctx.restore();
    }

    exportComparisonPNG() {
      const link = document.createElement('a');
      const d = new Date().toISOString().slice(0, 10);
      link.download = `xingzhun-study-${d}.png`;
      link.href = this.canvas.toDataURL('image/png');
      link.click();
    }
  }

  global.StudyCanvas = StudyCanvas;
})(window);
