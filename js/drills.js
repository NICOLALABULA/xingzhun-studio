/* ============================================================
   drills.js — Geometry Generators & Precision Evaluators
   Drills: proportion, angle, aspect, triangulation
   ============================================================ */

(function (global) {
  function rand(min, max) {
    return min + Math.random() * (max - min);
  }

  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function degToRad(deg) {
    return (deg * Math.PI) / 180;
  }

  function radToDeg(rad) {
    return (rad * 180) / Math.PI;
  }

  function normalizeAngleDeg(deg) {
    let a = ((deg + 180) % 360 + 360) % 360 - 180;
    return a;
  }

  function pickNonUnitScale(min, max, minGap = 0.14) {
    for (let i = 0; i < 20; i++) {
      const s = rand(min, max);
      if (Math.abs(s - 1) >= minGap) return s;
    }
    return min;
  }

  const DRILL_META = {
    proportion: {
      name: '线段比例复刻',
      unit: '%',
      prompt: {
        easy: '观察参考线上的标记点，在右侧等长线段上复刻完全相同的比例位置',
        normal: '注意缩放变化！将参考线的比例关系精准复刻到不同长度的目标线段上',
        hard: '硬核模式：参考线与目标线长度、倾角均不同，凭纯比例直觉定点'
      }
    },
    dualSegment: {
      name: '双线连点',
      unit: '%',
      prompt: {
        easy: '判断两点在双线（平行/相交）上的比例，在作画区定位两点并连线',
        normal: '双线已缩放！同时判断两条线段上的比例与连线斜率，拖动或点选连线',
        hard: '硬核模式：缩放 + 旋转双线，综合考验双边比例与连线倾角直觉'
      }
    },
    angle: {
      name: '角度精准复刻',
      unit: '°',
      prompt: {
        easy: '观察参考线的倾斜角度，从作画区起点拖出完全平行的方向',
        normal: '忽略线段长度与位置差异，从起点拖出与参考线完全一致的斜率角度',
        hard: '硬核模式：跨尺寸与干扰框下的高精度角度复刻（S级需 ≤ 1.5°）'
      }
    },
    aspect: {
      name: '矩形宽高比',
      unit: '%',
      prompt: {
        easy: '观察参考矩形的长宽比例，在作画区拖出相同宽高比的矩形框',
        normal: '忽略绝对大小！在作画区自由拖出与参考矩形长宽比完全一致的方框',
        hard: '硬核模式：大跨度宽高比与缩放差异，精准复刻整体“四至”比例'
      }
    },
    triangulation: {
      name: '三角定位定点',
      unit: '%',
      prompt: {
        easy: '观察参考三角形的顶点位置，在作画区点出精确的顶点 C’',
        normal: '底边已缩放！结合两侧斜率角度与比例，在作画区定位缩放后的顶点 C’',
        hard: '硬核模式：倾斜底边 + 缩放 + 钝角形态，经典学院派三角定位挑战'
      }
    }
  };

  function gradeFromThresholds(absVal, thresholds) {
    if (absVal <= thresholds[0]) return 'S';
    if (absVal <= thresholds[1]) return 'A';
    if (absVal <= thresholds[2]) return 'B';
    return 'C';
  }

  /* -------------------- 1. Proportion Transfer -------------------- */
  function createProportion(difficulty) {
    const targetRatio = rand(0.16, 0.84);
    let refAngle = 0;
    let drawAngle = 0;
    let refLenNorm = 0.68;
    let drawLenNorm = 0.68;
    let drawOffsetY = 0;

    if (difficulty === 'normal') {
      const scale = pickNonUnitScale(0.64, 1.36, 0.14);
      refLenNorm = scale > 1 ? 0.54 : 0.72;
      drawLenNorm = clamp(refLenNorm * scale, 0.36, 0.78);
      drawOffsetY = rand(-0.14, 0.14);
    } else if (difficulty === 'hard') {
      const scale = pickNonUnitScale(0.56, 1.44, 0.16);
      refLenNorm = scale > 1 ? 0.5 : 0.72;
      drawLenNorm = clamp(refLenNorm * scale, 0.34, 0.78);
      refAngle = rand(-30, 30);
      drawAngle = rand(-30, 30);
      if (Math.abs(refAngle - drawAngle) < 12) {
        drawAngle = -refAngle + (refAngle >= 0 ? -15 : 15);
      }
      drawOffsetY = rand(-0.14, 0.14);
    }

    return {
      drill: 'proportion',
      difficulty,
      targetRatio,
      refLenNorm,
      drawLenNorm,
      refAngle,
      drawAngle,
      drawOffsetY
    };
  }

  function evaluateProportion(spec, userRatio) {
    const signedError = (userRatio - spec.targetRatio) * 100;
    const absError = Math.abs(signedError);
    const thresholds = spec.difficulty === 'hard' ? [1.8, 4.0, 8.0] : [1.5, 3.5, 7.0];
    const grade = gradeFromThresholds(absError, thresholds);
    const dirLabel = absError < 0.4 ? '几乎零偏差！' : (signedError > 0 ? `略偏终点 (+${absError.toFixed(1)}%)` : `略偏起点 (-${absError.toFixed(1)}%)`);
    return {
      drill: 'proportion',
      difficulty: spec.difficulty,
      absError,
      signedError,
      secondarySigned: null,
      grade,
      unit: '%',
      errorText: `比例误差 ${absError.toFixed(1)}%`,
      hintText: `目标 ${(spec.targetRatio * 100).toFixed(1)}% · 你的 ${(userRatio * 100).toFixed(1)}% · ${dirLabel}`
    };
  }

  /* -------------------- 2. Angle Sighting -------------------- */
  function createAngle(difficulty) {
    // Avoid exact cardinals (0, 90, 180, 270) by +/- 6 deg
    let targetAngle = rand(0, 360);
    while (Math.min(targetAngle % 90, 90 - (targetAngle % 90)) < 6) {
      targetAngle = rand(0, 360);
    }

    let refLenNorm = 0.34;
    let drawLenNorm = 0.34;
    let refOffset = { x: 0, y: 0 };
    let drawOffset = { x: 0, y: 0 };
    let showRefCross = difficulty === 'easy';
    let distractorAngle = null;

    if (difficulty === 'normal') {
      refLenNorm = rand(0.24, 0.38);
      drawLenNorm = rand(0.24, 0.38);
      refOffset = { x: rand(-0.08, 0.08), y: rand(-0.08, 0.08) };
      drawOffset = { x: rand(-0.08, 0.08), y: rand(-0.08, 0.08) };
    } else if (difficulty === 'hard') {
      refLenNorm = rand(0.22, 0.38);
      drawLenNorm = rand(0.24, 0.38);
      refOffset = { x: rand(-0.1, 0.1), y: rand(-0.1, 0.1) };
      drawOffset = { x: rand(-0.1, 0.1), y: rand(-0.1, 0.1) };
      distractorAngle = rand(-18, 18);
    }

    return {
      drill: 'angle',
      difficulty,
      targetAngle,
      refLenNorm,
      drawLenNorm,
      refOffset,
      drawOffset,
      showRefCross,
      distractorAngle
    };
  }

  function evaluateAngle(spec, userAngleDeg) {
    const signedError = normalizeAngleDeg(userAngleDeg - spec.targetAngle);
    const absError = Math.abs(signedError);
    const thresholds = spec.difficulty === 'hard' ? [1.5, 3.2, 6.5] : [1.8, 4.0, 8.0];
    const grade = gradeFromThresholds(absError, thresholds);
    const dirLabel = absError < 0.35
      ? '角度几乎完全平行！'
      : (signedError > 0 ? `偏顺时针 +${absError.toFixed(1)}°` : `偏逆时针 -${absError.toFixed(1)}°`);
    return {
      drill: 'angle',
      difficulty: spec.difficulty,
      absError,
      signedError,
      secondarySigned: null,
      grade,
      unit: '°',
      errorText: `角度误差 ${absError.toFixed(1)}°`,
      hintText: `偏差方向：${dirLabel}`
    };
  }

  /* -------------------- 3. Aspect Ratio -------------------- */
  function createAspect(difficulty) {
    // Choose either wide (>1) or tall (<1)
    const isWide = Math.random() > 0.5;
    let ratio;
    if (difficulty === 'easy') {
      ratio = isWide ? rand(1.18, 2.0) : rand(0.5, 0.85);
    } else if (difficulty === 'normal') {
      ratio = isWide ? rand(1.15, 2.35) : rand(0.43, 0.87);
    } else {
      ratio = isWide ? rand(1.1, 2.75) : rand(0.36, 0.91);
    }

    const refSizeScale = difficulty === 'easy' ? 0.56 : rand(0.42, 0.62);
    const refOffset = difficulty === 'easy' ? { x: 0, y: 0 } : { x: rand(-0.08, 0.08), y: rand(-0.08, 0.08) };
    const anchorOffset = difficulty === 'easy'
      ? { x: -0.22, y: -0.22 }
      : { x: rand(-0.28, -0.14), y: rand(-0.28, -0.14) };

    return {
      drill: 'aspect',
      difficulty,
      targetAspect: ratio, // width / height
      refSizeScale,
      refOffset,
      anchorOffset,
      showGuide: difficulty === 'easy'
    };
  }

  function evaluateAspect(spec, userWidth, userHeight) {
    const userAspect = userWidth / Math.max(1e-6, userHeight);
    // Symmetric log-ratio percentage: + means too wide/flat, - means too tall/narrow
    const signedError = Math.log(userAspect / spec.targetAspect) * 100;
    const absError = Math.abs(signedError);
    const thresholds = spec.difficulty === 'hard' ? [2.8, 6.0, 11.0] : [3.2, 6.8, 12.5];
    const grade = gradeFromThresholds(absError, thresholds);
    const dirLabel = absError < 0.8
      ? '宽高比例精准！'
      : (signedError > 0 ? `偏宽/偏扁 (+${absError.toFixed(1)}%)` : `偏高/偏瘦 (-${absError.toFixed(1)}%)`);
    return {
      drill: 'aspect',
      difficulty: spec.difficulty,
      absError,
      signedError,
      secondarySigned: null,
      grade,
      unit: '%',
      errorText: `宽高比误差 ${absError.toFixed(1)}%`,
      hintText: `目标 ${spec.targetAspect.toFixed(2)}:1 · 你的 ${userAspect.toFixed(2)}:1 · ${dirLabel}`
    };
  }

  /* -------------------- 4. Triangulation -------------------- */
  function createTriangulation(difficulty) {
    let u, v, baseTiltDeg, refBaseNorm, drawBaseNorm;
    let drawShift = { x: 0, y: 0 };

    if (difficulty === 'easy') {
      u = rand(0.18, 0.82);
      v = rand(0.42, 0.86);
      baseTiltDeg = 0;
      refBaseNorm = 0.56;
      drawBaseNorm = 0.56;
    } else if (difficulty === 'normal') {
      u = rand(0.12, 0.88);
      v = rand(0.36, 0.92);
      baseTiltDeg = 0;
      const scale = pickNonUnitScale(0.65, 1.32, 0.14);
      refBaseNorm = scale > 1 ? 0.45 : 0.58;
      drawBaseNorm = clamp(refBaseNorm * scale, 0.32, 0.62);
      drawShift = { x: rand(-0.06, 0.06), y: rand(-0.08, 0.08) };
    } else {
      // Hard: tilted base + possible obtuse vertex + scale
      u = rand(-0.12, 1.12);
      v = rand(0.35, 0.95);
      baseTiltDeg = rand(-26, 26);
      if (Math.abs(baseTiltDeg) < 7) baseTiltDeg = baseTiltDeg >= 0 ? 12 : -12;
      const scale = pickNonUnitScale(0.6, 1.38, 0.15);
      refBaseNorm = scale > 1 ? 0.42 : 0.56;
      drawBaseNorm = clamp(refBaseNorm * scale, 0.3, 0.6);
      drawShift = { x: rand(-0.06, 0.06), y: rand(-0.08, 0.08) };
    }

    // Flip apex above or below occasionally in hard
    const apexSign = (difficulty === 'hard' && Math.random() > 0.72) ? 1 : -1;

    return {
      drill: 'triangulation',
      difficulty,
      u, // projection along AB (0 = A, 1 = B)
      v, // perpendicular distance as multiple of |AB|
      apexSign, // -1 means above AB in screen coords, +1 means below
      baseTiltDeg,
      refBaseNorm,
      drawBaseNorm,
      drawShift
    };
  }

  function evaluateTriangulation(spec, userLocalU, userLocalV) {
    const du = userLocalU - spec.u;
    const dv = userLocalV - spec.v;
    const distPct = Math.hypot(du, dv) * 100;
    const signedX = du * 100;
    const signedY = dv * 100;
    const thresholds = spec.difficulty === 'hard' ? [3.8, 8.0, 14.5] : [3.5, 7.2, 13.5];
    const grade = gradeFromThresholds(distPct, thresholds);

    let hintParts = [];
    if (Math.abs(signedX) >= 1.5) hintParts.push(signedX > 0 ? `偏右 ${Math.abs(signedX).toFixed(1)}%` : `偏左 ${Math.abs(signedX).toFixed(1)}%`);
    if (Math.abs(signedY) >= 1.5) hintParts.push(signedY > 0 ? `偏高 ${Math.abs(signedY).toFixed(1)}%` : `偏低 ${Math.abs(signedY).toFixed(1)}%`);
    const dirLabel = hintParts.length ? hintParts.join('，') : '顶点位置非常精准！';

    return {
      drill: 'triangulation',
      difficulty: spec.difficulty,
      absError: distPct,
      signedError: signedX,
      secondarySigned: signedY,
      grade,
      unit: '%',
      errorText: `定点误差 ${distPct.toFixed(1)}%`,
      hintText: `偏移解析：${dirLabel}`
    };
  }

  /* -------------------- 5. Dual-Segment Point & Connect -------------------- */
  function createDualSegment(difficulty) {
    const relation = Math.random() > 0.48 ? 'parallel' : 'intersecting';
    const ratio1 = rand(0.16, 0.84);
    const ratio2 = rand(0.16, 0.84);

    // Define normalized line pair in local unit space [-0.5..0.5]
    let l1, l2;
    if (relation === 'parallel') {
      const gap = rand(0.38, 0.56);
      const shear = difficulty === 'easy' ? 0 : rand(-0.14, 0.14);
      const len2Factor = difficulty === 'easy' ? 1 : rand(0.78, 1.12);
      l1 = { a: { x: -0.45, y: -gap / 2 }, b: { x: 0.45, y: -gap / 2 } };
      l2 = {
        a: { x: -0.45 * len2Factor + shear, y: gap / 2 },
        b: { x: 0.45 * len2Factor + shear, y: gap / 2 }
      };
    } else {
      // Intersecting V or X pair
      const isX = difficulty !== 'easy' && Math.random() > 0.55;
      const spreadDeg = rand(52, 118);
      const halfRad = degToRad(spreadDeg / 2);
      if (isX) {
        // Crossing X lines near center
        const len1 = 0.88;
        const len2 = rand(0.76, 0.92);
        const cx = rand(-0.08, 0.08);
        const cy = rand(-0.08, 0.08);
        l1 = {
          a: { x: cx - Math.cos(halfRad) * len1 * 0.5, y: cy - Math.sin(halfRad) * len1 * 0.5 },
          b: { x: cx + Math.cos(halfRad) * len1 * 0.5, y: cy + Math.sin(halfRad) * len1 * 0.5 }
        };
        l2 = {
          a: { x: cx - Math.cos(-halfRad) * len2 * 0.5, y: cy - Math.sin(-halfRad) * len2 * 0.5 },
          b: { x: cx + Math.cos(-halfRad) * len2 * 0.5, y: cy + Math.sin(-halfRad) * len2 * 0.5 }
        };
      } else {
        // V-corner meeting at a vertex
        const vx = -0.34;
        const vy = 0.24;
        const baseAngle = rand(-12, 12);
        const a1 = degToRad(baseAngle - spreadDeg * 0.72);
        const a2 = degToRad(baseAngle + spreadDeg * 0.28);
        const len1 = 0.78;
        const len2 = rand(0.68, 0.82);
        l1 = { a: { x: vx, y: vy }, b: { x: vx + Math.cos(a1) * len1, y: vy + Math.sin(a1) * len1 } };
        l2 = { a: { x: vx, y: vy }, b: { x: vx + Math.cos(a2) * len2, y: vy + Math.sin(a2) * len2 } };
      }
    }

    let refScale = 0.66;
    let drawScale = 0.66;
    let refRotDeg = 0;
    let drawRotDeg = 0;
    let drawShift = { x: 0, y: 0 };

    if (difficulty === 'normal') {
      const s = pickNonUnitScale(0.66, 1.32, 0.14);
      refScale = s > 1 ? 0.52 : 0.68;
      drawScale = clamp(refScale * s, 0.42, 0.74);
      drawShift = { x: rand(-0.06, 0.06), y: rand(-0.06, 0.06) };
    } else if (difficulty === 'hard') {
      const s = pickNonUnitScale(0.58, 1.38, 0.15);
      refScale = s > 1 ? 0.5 : 0.68;
      drawScale = clamp(refScale * s, 0.4, 0.74);
      refRotDeg = rand(-22, 22);
      drawRotDeg = refRotDeg + (Math.random() > 0.5 ? 1 : -1) * rand(12, 26);
      drawShift = { x: rand(-0.06, 0.06), y: rand(-0.06, 0.06) };
    }

    return {
      drill: 'dualSegment',
      difficulty,
      relation,
      l1,
      l2,
      ratio1,
      ratio2,
      refScale,
      drawScale,
      refRotDeg,
      drawRotDeg,
      drawShift
    };
  }

  function evaluateDualSegment(spec, userRatio1, userRatio2, chordAngleErrDeg = null) {
    const err1 = (userRatio1 - spec.ratio1) * 100;
    const err2 = (userRatio2 - spec.ratio2) * 100;
    const absError = (Math.abs(err1) + Math.abs(err2)) / 2;
    const signedError = (err1 + err2) / 2;
    const thresholds = spec.difficulty === 'hard' ? [2.4, 5.2, 9.5] : [2.0, 4.5, 8.5];
    const grade = gradeFromThresholds(absError, thresholds);

    const fmt = (v) => `${v >= 0 ? '+' : ''}${v.toFixed(1)}%`;
    const anglePart = chordAngleErrDeg !== null ? ` · 连线倾角差 ${Math.abs(chordAngleErrDeg).toFixed(1)}°` : '';

    return {
      drill: 'dualSegment',
      difficulty: spec.difficulty,
      absError,
      signedError,
      secondarySigned: err2 - err1,
      grade,
      unit: '%',
      errorText: `双线均值误差 ${absError.toFixed(1)}%`,
      hintText: `线1 ${fmt(err1)} · 线2 ${fmt(err2)}${anglePart}`
    };
  }

  function createQuestion(drill, difficulty) {
    switch (drill) {
      case 'proportion': return createProportion(difficulty);
      case 'dualSegment': return createDualSegment(difficulty);
      case 'angle': return createAngle(difficulty);
      case 'aspect': return createAspect(difficulty);
      case 'triangulation': return createTriangulation(difficulty);
      default: return createProportion(difficulty);
    }
  }

  /* -------------------- Freehand Geometric Fitting -------------------- */
  function fitLinePCA(points) {
    if (!points || points.length < 2) return null;
    let mx = 0, my = 0;
    for (const p of points) { mx += p.x; my += p.y; }
    mx /= points.length;
    my /= points.length;

    let sxx = 0, syy = 0, sxy = 0;
    for (const p of points) {
      const dx = p.x - mx;
      const dy = p.y - my;
      sxx += dx * dx;
      syy += dy * dy;
      sxy += dx * dy;
    }

    // Principal axis angle of 2x2 symmetric covariance matrix
    const theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    let vx = Math.cos(theta);
    let vy = Math.sin(theta);

    // Align direction with overall start -> end stroke vector
    const first = points[0];
    const last = points[points.length - 1];
    const netX = last.x - first.x;
    const netY = last.y - first.y;
    if (netX * vx + netY * vy < 0) {
      vx = -vx;
      vy = -vy;
    }

    // Project extents along principal axis
    let minT = Infinity, maxT = -Infinity;
    for (const p of points) {
      const t = (p.x - mx) * vx + (p.y - my) * vy;
      if (t < minT) minT = t;
      if (t > maxT) maxT = t;
    }

    const startPt = { x: mx + vx * minT, y: my + vy * minT };
    const endPt = { x: mx + vx * maxT, y: my + vy * maxT };
    const length = maxT - minT;
    const angleDeg = (radToDeg(Math.atan2(vy, vx)) + 360) % 360;

    return {
      centroid: { x: mx, y: my },
      dir: { x: vx, y: vy },
      startPt,
      endPt,
      length,
      angleDeg
    };
  }

  function lineIntersection(p1, d1, p2, d2) {
    const cross = d1.x * d2.y - d1.y * d2.x;
    if (Math.abs(cross) < 1e-4) return null;
    const dx = p2.x - p1.x;
    const dy = p2.y - p1.y;
    const t = (dx * d2.y - dy * d2.x) / cross;
    return { x: p1.x + d1.x * t, y: p1.y + d1.y * t };
  }

  function fitProportionFromStroke(points, drawA, drawB) {
    if (!points || !points.length) return null;
    const vx = drawB.x - drawA.x;
    const vy = drawB.y - drawA.y;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1) return null;

    // Check if any consecutive segment of the stroke crosses the infinite line AB
    const nx = -vy;
    const ny = vx;
    for (let i = 1; i < points.length; i++) {
      const p0 = points[i - 1];
      const p1 = points[i];
      const s0 = (p0.x - drawA.x) * nx + (p0.y - drawA.y) * ny;
      const s1 = (p1.x - drawA.x) * nx + (p1.y - drawA.y) * ny;
      if ((s0 <= 0 && s1 >= 0) || (s0 >= 0 && s1 <= 0)) {
        const denom = Math.abs(s0) + Math.abs(s1);
        const frac = denom > 1e-6 ? Math.abs(s0) / denom : 0.5;
        const ix = p0.x + (p1.x - p0.x) * frac;
        const iy = p0.y + (p1.y - p0.y) * frac;
        const t = ((ix - drawA.x) * vx + (iy - drawA.y) * vy) / lenSq;
        return clamp(t, 0.02, 0.98);
      }
    }

    // Fallback: project stroke centroid onto AB
    let mx = 0, my = 0;
    for (const p of points) { mx += p.x; my += p.y; }
    mx /= points.length;
    my /= points.length;
    const t = ((mx - drawA.x) * vx + (my - drawA.y) * vy) / lenSq;
    return clamp(t, 0.02, 0.98);
  }

  function fitAspectFromStrokes(strokes) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let count = 0;
    for (const st of strokes) {
      for (const p of st) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        count++;
      }
    }
    if (count < 2) return null;
    const w = maxX - minX;
    const h = maxY - minY;
    if (w < 16 || h < 16) return null;
    return { x: minX, y: minY, w, h };
  }

  function fitTriangulationFromStrokes(strokes, drawTri) {
    if (!strokes || !strokes.length) return null;

    if (strokes.length >= 2) {
      const l1 = fitLinePCA(strokes[strokes.length - 2]);
      const l2 = fitLinePCA(strokes[strokes.length - 1]);
      if (l1 && l2 && l1.length >= 18 && l2.length >= 18) {
        const inter = lineIntersection(l1.centroid, l1.dir, l2.centroid, l2.dir);
        if (inter) {
          const dx = inter.x - drawTri.A.x;
          const dy = inter.y - drawTri.A.y;
          const u = (dx * drawTri.ux + dy * drawTri.uy) / drawTri.baseLen;
          const v = (dx * drawTri.nx + dy * drawTri.ny) / drawTri.baseLen;
          if (Math.hypot(u - 0.5, v) < 2.8) {
            return { u, v, pt: inter, fittedLines: [l1, l2] };
          }
        }
      }
    }

    // Single stroke: either a small dot/mark (centroid) or a V-stroke (farthest point from base)
    const st = strokes[strokes.length - 1];
    const box = fitAspectFromStrokes([st]);
    let chosen;
    if (!box || (box.w < 28 && box.h < 28)) {
      let mx = 0, my = 0;
      for (const p of st) { mx += p.x; my += p.y; }
      chosen = { x: mx / st.length, y: my / st.length };
    } else {
      let bestDist = -Infinity;
      chosen = st[0];
      for (const p of st) {
        const dist = (p.x - drawTri.A.x) * drawTri.nx + (p.y - drawTri.A.y) * drawTri.ny;
        if (dist > bestDist) {
          bestDist = dist;
          chosen = p;
        }
      }
    }

    const dx = chosen.x - drawTri.A.x;
    const dy = chosen.y - drawTri.A.y;
    const u = (dx * drawTri.ux + dy * drawTri.uy) / drawTri.baseLen;
    const v = (dx * drawTri.nx + dy * drawTri.ny) / drawTri.baseLen;
    return { u, v, pt: chosen, fittedLines: null };
  }

  function fitDualSegmentFromStroke(points, seg1A, seg1B, seg2A, seg2B) {
    if (!points || points.length < 2) return null;
    const fitted = fitLinePCA(points);
    if (!fitted || fitted.length < 12) return null;

    const projectRatio = (pt, a, b) => {
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const lenSq = vx * vx + vy * vy;
      if (lenSq < 1) return 0.5;
      return clamp(((pt.x - a.x) * vx + (pt.y - a.y) * vy) / lenSq, 0.02, 0.98);
    };

    const intersectOrEndpoint = (a, b) => {
      // First try exact stroke crossing with segment AB
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const nx = -vy;
      const ny = vx;
      for (let i = 1; i < points.length; i++) {
        const p0 = points[i - 1];
        const p1 = points[i];
        const s0 = (p0.x - a.x) * nx + (p0.y - a.y) * ny;
        const s1 = (p1.x - a.x) * nx + (p1.y - a.y) * ny;
        if ((s0 <= 0 && s1 >= 0) || (s0 >= 0 && s1 <= 0)) {
          const denom = Math.abs(s0) + Math.abs(s1);
          const frac = denom > 1e-6 ? Math.abs(s0) / denom : 0.5;
          const ix = p0.x + (p1.x - p0.x) * frac;
          const iy = p0.y + (p1.y - p0.y) * frac;
          return projectRatio({ x: ix, y: iy }, a, b);
        }
      }
      // Next try infinite line intersection with PCA fitted line
      const inter = lineIntersection(fitted.centroid, fitted.dir, a, { x: vx, y: vy });
      if (inter) {
        const rawT = ((inter.x - a.x) * vx + (inter.y - a.y) * vy) / (vx * vx + vy * vy);
        if (rawT >= -0.2 && rawT <= 1.2) {
          return clamp(rawT, 0.02, 0.98);
        }
      }
      // Fallback: project closer stroke endpoint onto AB
      const first = points[0];
      const last = points[points.length - 1];
      const distSqToSeg = (p) => {
        const t = projectRatio(p, a, b);
        const px = a.x + vx * t;
        const py = a.y + vy * t;
        return (p.x - px) ** 2 + (p.y - py) ** 2;
      };
      const closer = distSqToSeg(first) <= distSqToSeg(last) ? first : last;
      return projectRatio(closer, a, b);
    };

    const ratio1 = intersectOrEndpoint(seg1A, seg1B);
    const ratio2 = intersectOrEndpoint(seg2A, seg2B);
    return { ratio1, ratio2, fittedLine: fitted };
  }

  global.StudioDrills = {
    DRILL_META,
    createQuestion,
    evaluateProportion,
    evaluateDualSegment,
    evaluateAngle,
    evaluateAspect,
    evaluateTriangulation,
    fitLinePCA,
    fitProportionFromStroke,
    fitDualSegmentFromStroke,
    fitAspectFromStrokes,
    fitTriangulationFromStrokes,
    degToRad,
    radToDeg,
    clamp
  };
})(window);
