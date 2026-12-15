/* ============================================================
   app.js — Main Studio Controller
   Manages Drills, Difficulty Tiers, Daily Warmup & Real-time Feedback
   ============================================================ */

(function () {
  const Storage = window.StudioStorage;
  const Drills = window.StudioDrills;
  const Analytics = window.StudioAnalytics;

  const WARMUP_PLAN = [
    'proportion', 'proportion', 'proportion',
    'dualSegment', 'dualSegment', 'dualSegment',
    'angle', 'angle', 'angle',
    'aspect', 'aspect', 'aspect',
    'triangulation', 'triangulation', 'triangulation'
  ];

  const settings = Storage.getSettings();

  const appState = {
    mode: 'proportion', // proportion | angle | aspect | triangulation | warmup | study
    difficulty: settings.difficulty || 'normal',
    instantMode: Boolean(settings.instantMode),
    sketchMode: Boolean(settings.sketchMode),
    theme: settings.theme || 'studio',
    currentSpec: null,
    revealed: false,
    sessionCount: 0,
    sStreak: 0,
    warmupIndex: 0,
    warmupResults: []
  };

  // DOM Elements
  const canvasEl = document.getElementById('practice-canvas');
  const studyCanvasEl = document.getElementById('study-canvas');
  const drillStrip = document.getElementById('drill-strip');
  const studyToolbar = document.getElementById('study-toolbar');
  const drillDock = document.getElementById('drill-dock');
  const studyDock = document.getElementById('study-dock');
  const diffGroup = document.getElementById('difficulty-group');

  const promptEl = document.getElementById('drill-prompt');
  const btnReset = document.getElementById('btn-reset-attempt');
  const btnSubmit = document.getElementById('btn-submit');
  const btnNext = document.getElementById('btn-next');
  const btnSketchMode = document.getElementById('btn-sketch-mode');
  const btnInstant = document.getElementById('btn-instant');
  const btnTheme = document.getElementById('btn-theme');
  const btnAnalytics = document.getElementById('btn-analytics');
  const resultBanner = document.getElementById('result-banner');
  const saveIndicator = document.getElementById('save-status');

  const warmupWrap = document.getElementById('warmup-progress-wrap');
  const warmupCounter = document.getElementById('warmup-counter');
  const warmupBar = document.getElementById('warmup-bar');

  const analyticsModal = document.getElementById('analytics-modal');
  const warmupModal = document.getElementById('warmup-modal');

  // Initialize Canvas
  const stage = new window.PracticeCanvas(canvasEl, {
    onAnswerChange: (hasAns) => {
      if (appState.revealed) return;
      btnReset.disabled = !hasAns;
      btnSubmit.disabled = !hasAns;
    },
    onPointerFinish: () => {
      if (appState.instantMode && !appState.revealed && stage.hasAnswer()) {
        submitCurrentAnswer();
      }
    },
    onTapAdvance: () => {
      if (appState.revealed) {
        nextQuestion();
      }
    }
  });

  // Initialize Study Canvas (Custom Reference Image Mode)
  const btnStudyUndo = document.getElementById('btn-study-undo');
  const btnStudyBreak = document.getElementById('btn-study-break');
  const btnStudyClear = document.getElementById('btn-study-clear');

  const studyStage = new window.StudyCanvas(studyCanvasEl, {
    onStrokesChange: (count, hasActivePoly) => {
      btnStudyUndo.disabled = count === 0;
      btnStudyClear.disabled = count === 0;
      btnStudyBreak.disabled = !hasActivePoly;
    },
    onImageLoaded: () => {
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
    }
  });

  function applyTheme(theme) {
    appState.theme = theme;
    document.documentElement.setAttribute('data-theme', theme);
    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) metaTheme.setAttribute('content', theme === 'studio' ? '#141518' : '#efeae1');
    Storage.updateSettings({ theme });
    stage.refreshTheme();
    studyStage.refreshTheme();
  }

  function applyInstantMode(enabled) {
    appState.instantMode = enabled;
    btnInstant.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    Storage.updateSettings({ instantMode: enabled });
  }

  function applySketchMode(enabled) {
    appState.sketchMode = enabled;
    btnSketchMode.setAttribute('aria-pressed', enabled ? 'true' : 'false');
    Storage.updateSettings({ sketchMode: enabled });
    stage.setSketchMode(enabled);
  }

  function setStudyModeVisible(isStudy) {
    drillStrip.classList.toggle('hidden', isStudy);
    drillDock.classList.toggle('hidden', isStudy);
    canvasEl.classList.toggle('hidden', isStudy);
    diffGroup.classList.toggle('hidden', isStudy);
    btnSketchMode.classList.toggle('hidden', isStudy);
    btnInstant.classList.toggle('hidden', isStudy);

    studyToolbar.classList.toggle('hidden', !isStudy);
    studyDock.classList.toggle('hidden', !isStudy);
    studyCanvasEl.classList.toggle('hidden', !isStudy);

    if (isStudy) {
      resultBanner.classList.add('hidden');
      requestAnimationFrame(() => studyStage.resize());
    } else {
      requestAnimationFrame(() => stage.resize());
    }
  }

  function activeDrillName() {
    if (appState.mode === 'warmup') {
      return WARMUP_PLAN[appState.warmupIndex] || 'proportion';
    }
    return appState.mode;
  }

  function updateTelemetryBar() {
    const drill = activeDrillName();
    const meta = Drills.DRILL_META[drill];
    const diff = appState.difficulty;

    promptEl.textContent = meta.prompt[diff];
    document.getElementById('val-session-count').textContent = appState.sessionCount;

    const hist = Storage.filterAttempts(drill, diff);
    const avgEl = document.getElementById('val-hist-avg');
    if (hist.length) {
      const avg = hist.reduce((s, a) => s + a.absError, 0) / hist.length;
      avgEl.textContent = `${avg.toFixed(1)}${meta.unit}`;
    } else {
      avgEl.textContent = '--';
    }

    const trend = Storage.getProgressTrend(drill, diff);
    const trendChip = document.getElementById('chip-trend');
    const trendBadge = document.getElementById('val-trend-badge');
    trendChip.classList.remove('improving', 'declining');

    if (trend.status === 'insufficient') {
      trendBadge.textContent = `再练 ${Math.max(1, 6 - trend.count)} 题出趋势`;
    } else if (trend.status === 'improving') {
      trendChip.classList.add('improving');
      trendBadge.textContent = `近期进步 ↓${trend.percent.toFixed(0)}%`;
    } else if (trend.status === 'declining') {
      trendChip.classList.add('declining');
      trendBadge.textContent = `近期波动 ↑${Math.abs(trend.percent).toFixed(0)}%`;
    } else {
      trendBadge.textContent = '发挥稳定';
    }

    if (appState.mode === 'warmup') {
      warmupWrap.classList.remove('hidden');
      const idx = Math.min(appState.warmupIndex + 1, WARMUP_PLAN.length);
      warmupCounter.textContent = `${idx} / ${WARMUP_PLAN.length}`;
      warmupBar.style.width = `${(idx / WARMUP_PLAN.length) * 100}%`;
    } else {
      warmupWrap.classList.add('hidden');
    }
  }

  function loadNewQuestion() {
    const drill = activeDrillName();
    appState.currentSpec = Drills.createQuestion(drill, appState.difficulty);
    appState.revealed = false;

    stage.setQuestion(appState.currentSpec);
    resultBanner.classList.add('hidden');

    btnReset.disabled = true;
    btnSubmit.disabled = true;
    btnSubmit.classList.remove('hidden');
    btnReset.classList.remove('hidden');
    btnNext.classList.add('hidden');

    updateTelemetryBar();
  }

  function evaluateCurrent() {
    const spec = appState.currentSpec;
    const ans = stage.getAnswer();
    if (!spec || !ans) return null;

    switch (spec.drill) {
      case 'proportion':
        return Drills.evaluateProportion(spec, ans.ratio);
      case 'dualSegment':
        return Drills.evaluateDualSegment(spec, ans.ratio1, ans.ratio2, stage.getDualSegmentChordAngleDiff());
      case 'angle':
        return Drills.evaluateAngle(spec, ans.angleDeg);
      case 'aspect':
        return Drills.evaluateAspect(spec, ans.wNorm, ans.hNorm);
      case 'triangulation':
        return Drills.evaluateTriangulation(spec, ans.u, ans.v);
      default:
        return null;
    }
  }

  function flashSaveIndicator() {
    saveIndicator.textContent = '● 存档已更新';
    saveIndicator.style.opacity = '1';
    clearTimeout(flashSaveIndicator._t);
    flashSaveIndicator._t = setTimeout(() => {
      saveIndicator.textContent = '● 已自动存档';
      saveIndicator.style.opacity = '0.8';
    }, 1200);
  }

  function showResultBanner(evalRes, saveFeedback) {
    const gradeEl = document.getElementById('res-grade');
    const errorEl = document.getElementById('res-error');
    const deltaEl = document.getElementById('res-delta');
    const hintEl = document.getElementById('res-hint');

    gradeEl.textContent = evalRes.grade;
    gradeEl.className = `result-grade grade-${evalRes.grade}`;
    errorEl.textContent = evalRes.errorText;

    // Live progress delta vs historical average / personal best
    deltaEl.className = 'result-delta';
    if (saveFeedback.isPersonalBest) {
      deltaEl.classList.add('better');
      deltaEl.textContent = '🏆 刷新个人最佳！';
    } else if (saveFeedback.deltaFromAvg !== null && saveFeedback.prevCount >= 2) {
      const diff = saveFeedback.deltaFromAvg;
      if (diff > 0.15) {
        deltaEl.classList.add('better');
        deltaEl.textContent = `比历史均值准 ${diff.toFixed(1)}${evalRes.unit} ↑`;
      } else if (diff < -0.15) {
        deltaEl.classList.add('worse');
        deltaEl.textContent = `略逊于均值 ${Math.abs(diff).toFixed(1)}${evalRes.unit}`;
      } else {
        deltaEl.classList.add('neutral');
        deltaEl.textContent = '与历史均值持平';
      }
    } else {
      deltaEl.classList.add('neutral');
      deltaEl.textContent = appState.sStreak >= 2 ? `🔥 连续 ${appState.sStreak} 次 S 级` : '已记入进步档案';
    }

    hintEl.textContent = evalRes.hintText;
    resultBanner.classList.remove('hidden');
  }

  function submitCurrentAnswer() {
    if (appState.revealed || !stage.hasAnswer()) return;
    const evalRes = evaluateCurrent();
    if (!evalRes) return;

    appState.revealed = true;
    appState.sessionCount += 1;
    appState.sStreak = evalRes.grade === 'S' ? appState.sStreak + 1 : 0;

    const saveFeedback = Storage.recordAttempt(evalRes);
    flashSaveIndicator();

    stage.reveal(evalRes);
    showResultBanner(evalRes, saveFeedback);
    updateTelemetryBar();

    if (appState.mode === 'warmup') {
      appState.warmupResults.push(evalRes);
      const isLast = appState.warmupIndex >= WARMUP_PLAN.length - 1;
      btnNext.textContent = isLast ? '查看热身报告 →' : '下一题 →';
    } else {
      btnNext.textContent = '下一题 →';
    }

    btnSubmit.classList.add('hidden');
    btnReset.classList.add('hidden');
    btnNext.classList.remove('hidden');
  }

  function nextQuestion() {
    if (appState.mode === 'warmup') {
      if (appState.warmupIndex >= WARMUP_PLAN.length - 1) {
        finishWarmup();
        return;
      }
      appState.warmupIndex += 1;
    }
    loadNewQuestion();
  }

  function startWarmup() {
    appState.warmupIndex = 0;
    appState.warmupResults = [];
    loadNewQuestion();
  }

  function finishWarmup() {
    const results = appState.warmupResults;
    const sCount = results.filter((r) => r.grade === 'S').length;
    const aCount = results.filter((r) => r.grade === 'A').length;

    Storage.recordWarmupSession({
      difficulty: appState.difficulty,
      count: results.length,
      sCount
    });

    const grouped = {};
    results.forEach((r) => {
      if (!grouped[r.drill]) grouped[r.drill] = [];
      grouped[r.drill].push(r);
    });

    const rowsHtml = Object.keys(grouped).map((d) => {
      const list = grouped[d];
      const avg = list.reduce((s, x) => s + x.absError, 0) / list.length;
      const meta = Drills.DRILL_META[d];
      const hist = Storage.filterAttempts(d, appState.difficulty);
      const histAvg = hist.length ? hist.reduce((s, x) => s + x.absError, 0) / hist.length : avg;
      const better = avg <= histAvg;
      return `
        <div class="warmup-row">
          <div>
            <strong>${meta.name}</strong>
            <div style="font-size:11px;color:var(--text-muted)">历史均值 ${histAvg.toFixed(1)}${meta.unit}</div>
          </div>
          <div style="text-align:right">
            <strong style="color:${better ? 'var(--accent-truth)' : 'var(--accent-user)'}">${avg.toFixed(1)}${meta.unit}</strong>
            <div style="font-size:11px;color:${better ? 'var(--accent-truth)' : 'var(--text-muted)'}">${better ? '优于历史均值 ↑' : '继续保持'}</div>
          </div>
        </div>
      `;
    }).join('');

    document.getElementById('warmup-summary-sub').textContent =
      `本次完成 ${results.length} 题 · S级 ${sCount} 题 · A级 ${aCount} 题`;
    document.getElementById('warmup-summary-body').innerHTML = rowsHtml;
    warmupModal.classList.remove('hidden');
  }

  /* ---------------- UI Event Bindings ---------------- */
  document.querySelectorAll('.drill-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.drill-tab').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      appState.mode = btn.dataset.mode;
      if (appState.mode === 'study') {
        setStudyModeVisible(true);
      } else {
        setStudyModeVisible(false);
        if (appState.mode === 'warmup') {
          startWarmup();
        } else {
          loadNewQuestion();
        }
      }
    });
  });

  document.querySelectorAll('.diff-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.diff-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      appState.difficulty = btn.dataset.diff;
      Storage.updateSettings({ difficulty: appState.difficulty });
      if (appState.mode === 'warmup') {
        startWarmup();
      } else {
        loadNewQuestion();
      }
    });
  });

  btnReset.addEventListener('click', () => stage.resetAttempt());
  btnSubmit.addEventListener('click', () => submitCurrentAnswer());
  btnNext.addEventListener('click', () => nextQuestion());

  btnSketchMode.addEventListener('click', () => applySketchMode(!appState.sketchMode));
  btnInstant.addEventListener('click', () => applyInstantMode(!appState.instantMode));
  btnTheme.addEventListener('click', () => applyTheme(appState.theme === 'studio' ? 'paper' : 'studio'));

  /* ---------------- Study Mode Event Bindings ---------------- */
  document.getElementById('input-study-image').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (file) studyStage.loadImageFile(file);
    e.target.value = '';
  });

  // Drag & drop custom reference image onto study canvas
  studyCanvasEl.addEventListener('dragover', (e) => e.preventDefault());
  studyCanvasEl.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
    if (file && file.type.startsWith('image/')) {
      studyStage.loadImageFile(file);
    }
  });

  document.querySelectorAll('.preset-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.preset-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      studyStage.loadPreset(btn.dataset.preset);
    });
  });

  document.querySelectorAll('.tool-seg-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tool-seg-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      studyStage.setTool(btn.dataset.tool);
    });
  });

  const btnStudyGrid = document.getElementById('btn-study-grid');
  btnStudyGrid.addEventListener('click', () => {
    const next = btnStudyGrid.getAttribute('aria-pressed') !== 'true';
    btnStudyGrid.setAttribute('aria-pressed', next ? 'true' : 'false');
    studyStage.setShowGrid(next);
  });

  btnStudyUndo.addEventListener('click', () => studyStage.undo());
  btnStudyBreak.addEventListener('click', () => studyStage.finishPolyline());
  btnStudyClear.addEventListener('click', () => studyStage.clear());

  const btnStudyOverlay = document.getElementById('btn-study-overlay');
  const overlaySliderWrap = document.getElementById('overlay-slider-wrap');
  const inputOverlayOpacity = document.getElementById('input-overlay-opacity');
  const valOverlayOpacity = document.getElementById('val-overlay-opacity');

  btnStudyOverlay.addEventListener('click', () => {
    const next = btnStudyOverlay.getAttribute('aria-pressed') !== 'true';
    btnStudyOverlay.setAttribute('aria-pressed', next ? 'true' : 'false');
    overlaySliderWrap.classList.toggle('hidden', !next);
    studyStage.setOverlay(next);
  });

  inputOverlayOpacity.addEventListener('input', () => {
    const pct = Number(inputOverlayOpacity.value);
    valOverlayOpacity.textContent = `${pct}%`;
    studyStage.setOverlayOpacity(pct / 100);
  });

  const btnStudyFlip = document.getElementById('btn-study-flip');
  btnStudyFlip.addEventListener('click', () => {
    const next = btnStudyFlip.getAttribute('aria-pressed') !== 'true';
    btnStudyFlip.setAttribute('aria-pressed', next ? 'true' : 'false');
    studyStage.setFlipH(next);
  });

  const btnStudyUpside = document.getElementById('btn-study-upside');
  btnStudyUpside.addEventListener('click', () => {
    const next = btnStudyUpside.getAttribute('aria-pressed') !== 'true';
    btnStudyUpside.setAttribute('aria-pressed', next ? 'true' : 'false');
    studyStage.setUpsideDown(next);
  });

  document.getElementById('btn-study-export').addEventListener('click', () => {
    studyStage.exportComparisonPNG();
  });

  // Analytics Modal
  btnAnalytics.addEventListener('click', () => {
    Analytics.renderAnalyticsModal(activeDrillName());
    analyticsModal.classList.remove('hidden');
  });
  document.getElementById('btn-close-modal').addEventListener('click', () => {
    analyticsModal.classList.add('hidden');
  });
  analyticsModal.addEventListener('click', (e) => {
    if (e.target === analyticsModal) analyticsModal.classList.add('hidden');
  });

  // Warmup Summary Modal
  document.getElementById('btn-close-warmup').addEventListener('click', () => {
    warmupModal.classList.add('hidden');
    startWarmup();
  });
  document.getElementById('btn-warmup-again').addEventListener('click', () => {
    warmupModal.classList.add('hidden');
    startWarmup();
  });
  document.getElementById('btn-warmup-stats').addEventListener('click', () => {
    warmupModal.classList.add('hidden');
    Analytics.renderAnalyticsModal('proportion');
    analyticsModal.classList.remove('hidden');
  });

  // Keyboard shortcuts for desktop users
  window.addEventListener('keydown', (e) => {
    if (!analyticsModal.classList.contains('hidden') || !warmupModal.classList.contains('hidden')) {
      if (e.key === 'Escape') {
        analyticsModal.classList.add('hidden');
        warmupModal.classList.add('hidden');
      }
      return;
    }

    if (appState.mode === 'study') {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        studyStage.undo();
      } else if (e.key === 'Escape' || e.key === 'Enter') {
        studyStage.finishPolyline();
      } else if (e.key.toLowerCase() === 'f') {
        btnStudyFlip.click();
      } else if (e.key.toLowerCase() === 'o') {
        btnStudyOverlay.click();
      }
      return;
    }

    if (e.code === 'Space' || e.key === 'Enter') {
      e.preventDefault();
      if (appState.revealed) nextQuestion();
      else if (stage.hasAnswer()) submitCurrentAnswer();
    } else if (e.key === 'r' || e.key === 'R') {
      stage.resetAttempt();
    }
  });

  Analytics.bindAnalyticsEvents(() => updateTelemetryBar());

  // Apply saved preferences on boot
  document.querySelectorAll('.diff-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.diff === appState.difficulty);
  });
  applyTheme(appState.theme);
  applyInstantMode(appState.instantMode);
  applySketchMode(appState.sketchMode);
  loadNewQuestion();
})();
