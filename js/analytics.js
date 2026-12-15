/* ============================================================
   analytics.js — Progress Dashboard, SVG Trend Chart & Save UI
   ============================================================ */

(function (global) {
  const Storage = global.StudioStorage;
  const Drills = global.StudioDrills;

  function renderAnalyticsModal(defaultDrill) {
    const drillSelect = document.getElementById('chart-drill-select');
    const diffSelect = document.getElementById('chart-diff-select');

    if (defaultDrill && ['proportion', 'dualSegment', 'angle', 'aspect', 'triangulation'].includes(defaultDrill)) {
      drillSelect.value = defaultDrill;
    }

    renderKPIs();
    renderTrendChart(drillSelect.value, diffSelect.value);
    renderBiasCards();
    renderStorageMeta();
  }

  function renderKPIs() {
    const ov = Storage.getOverview();
    document.getElementById('kpi-total').textContent = ov.total;
    document.getElementById('kpi-today').textContent = `今日 ${ov.todayCount} 题`;
    document.getElementById('kpi-streak').textContent = `${ov.currentStreak} 天`;
    document.getElementById('kpi-best-streak').textContent = `最高 ${ov.bestStreak} 天`;
    document.getElementById('kpi-srate').textContent = ov.sRate !== null ? `${ov.sRate.toFixed(0)}%` : '--';
    document.getElementById('kpi-recent-srate').textContent = ov.recentSRate !== null ? `近20题 ${ov.recentSRate.toFixed(0)}%` : '暂无记录';

    const progEl = document.getElementById('kpi-progress');
    const progDesc = document.getElementById('kpi-progress-desc');
    const op = ov.overallProgress;

    if (op.status === 'insufficient') {
      progEl.textContent = '积累中';
      progEl.style.color = '';
      progDesc.textContent = '单项练满 6 题自动评估';
    } else if (op.status === 'improving') {
      progEl.textContent = `误差 ↓${op.avgPercent.toFixed(0)}%`;
      progEl.style.color = 'var(--accent-truth)';
      progDesc.textContent = `综合表现明显进步（${op.readyDrills} 项已评估）`;
    } else if (op.status === 'declining') {
      progEl.textContent = `波动 ↑${Math.abs(op.avgPercent).toFixed(0)}%`;
      progEl.style.color = 'var(--accent-danger)';
      progDesc.textContent = '近期略有波动，建议放慢节奏稳住眼力';
    } else {
      progEl.textContent = '保持稳定';
      progEl.style.color = 'var(--accent-primary)';
      progDesc.textContent = `误差维持在高水平（${op.readyDrills} 项已评估）`;
    }
  }

  function renderTrendChart(drill, difficulty) {
    const container = document.getElementById('trend-chart-container');
    const summaryRow = document.getElementById('chart-summary-row');
    const list = Storage.filterAttempts(drill, difficulty);
    const unit = Drills.DRILL_META[drill].unit;

    if (list.length < 2) {
      container.innerHTML = `<div class="chart-empty">当前筛选下仅有 ${list.length} 条记录，完成至少 2 题即可绘制误差下降曲线。</div>`;
      summaryRow.innerHTML = '';
      return;
    }

    const recent = list.slice(-40);
    const values = recent.map((a) => a.absError);
    const maxVal = Math.max(...values, 1) * 1.15;

    // 5-point moving average for smooth progress line
    const ma = values.map((_, idx) => {
      const start = Math.max(0, idx - 4);
      const slice = values.slice(start, idx + 1);
      return slice.reduce((s, n) => s + n, 0) / slice.length;
    });

    const W = 760;
    const H = 200;
    const padL = 42;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const xAt = (i) => padL + (i / Math.max(1, recent.length - 1)) * plotW;
    const yAt = (v) => padT + plotH - (v / maxVal) * plotH;

    const rawPoints = values.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
    const maPoints = ma.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ');
    const areaPath = `M ${xAt(0).toFixed(1)},${(padT + plotH).toFixed(1)} ` +
      ma.map((v, i) => `L ${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ') +
      ` L ${xAt(recent.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} Z`;

    const gridSteps = [0, 0.5, 1];
    const gridLines = gridSteps.map((t) => {
      const val = maxVal * t;
      const y = yAt(val).toFixed(1);
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="rgba(148,163,184,0.16)" stroke-dasharray="4 4"/>
        <text x="${padL - 8}" y="${Number(y) + 4}" text-anchor="end" font-size="10" fill="#8b92a0">${val.toFixed(1)}${unit}</text>
      `;
    }).join('');

    const dots = recent.map((a, i) => {
      const col = a.grade === 'S' ? '#34d399' : a.grade === 'A' ? '#38bdf8' : a.grade === 'B' ? '#f59e0b' : '#f87171';
      return `<circle cx="${xAt(i).toFixed(1)}" cy="${yAt(a.absError).toFixed(1)}" r="3.2" fill="${col}"><title>#${i + 1}: ${a.absError.toFixed(1)}${unit} (${a.grade})</title></circle>`;
    }).join('');

    container.innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" width="100%" height="200" style="display:block;max-height:220px;">
        <defs>
          <linearGradient id="trendGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.28"/>
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.0"/>
          </linearGradient>
        </defs>
        ${gridLines}
        <path d="${areaPath}" fill="url(#trendGrad)" />
        <polyline points="${rawPoints}" fill="none" stroke="rgba(148,163,184,0.35)" stroke-width="1.5" />
        <polyline points="${maPoints}" fill="none" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
        ${dots}
        <text x="${padL}" y="${H - 6}" font-size="10" fill="#8b92a0">较早 (${recent.length} 题前)</text>
        <text x="${W - padR}" y="${H - 6}" text-anchor="end" font-size="10" fill="#8b92a0">最新 · 蓝线为5题滑动均值</text>
      </svg>
    `;

    const avgAll = values.reduce((s, n) => s + n, 0) / values.length;
    const best = Math.min(...values);
    const trend = Storage.getProgressTrend(drill, difficulty);
    let trendText = '样本积累中';
    if (trend.status === 'improving') trendText = `近期误差下降 ${trend.percent.toFixed(0)}% ↑`;
    else if (trend.status === 'declining') trendText = `近期误差上升 ${Math.abs(trend.percent).toFixed(0)}% ↓`;
    else if (trend.status === 'stable') trendText = `发挥平稳 (${trend.percent >= 0 ? '↓' : '↑'}${Math.abs(trend.percent).toFixed(0)}%)`;

    summaryRow.innerHTML = `
      <span class="summary-pill">样本数：<strong>${list.length} 题</strong></span>
      <span class="summary-pill">平均误差：<strong>${avgAll.toFixed(2)}${unit}</strong></span>
      <span class="summary-pill">历史最佳：<strong>${best.toFixed(2)}${unit}</strong></span>
      <span class="summary-pill">趋势判断：<strong>${trendText}</strong></span>
    `;
  }

  function renderBiasCards() {
    const grid = document.getElementById('bias-grid');
    const drills = ['proportion', 'dualSegment', 'angle', 'aspect', 'triangulation'];
    grid.innerHTML = drills.map((d) => {
      const meta = Drills.DRILL_META[d];
      const diag = Storage.getBiasDiagnosis(d);
      return `
        <div class="bias-card">
          <div class="bias-card-head">
            <span>${meta.name}</span>
            <span class="bias-badge ${diag.level}">${diag.badge}</span>
          </div>
          <div class="bias-desc">${diag.text}</div>
        </div>
      `;
    }).join('');
  }

  function renderStorageMeta() {
    const ov = Storage.getOverview();
    const el = document.getElementById('storage-meta');
    el.textContent = `本地已安全存档 ${ov.total} 条练习记录`;
  }

  function bindAnalyticsEvents(onDataChanged) {
    const drillSelect = document.getElementById('chart-drill-select');
    const diffSelect = document.getElementById('chart-diff-select');

    drillSelect.addEventListener('change', () => renderTrendChart(drillSelect.value, diffSelect.value));
    diffSelect.addEventListener('change', () => renderTrendChart(drillSelect.value, diffSelect.value));

    // Export JSON
    document.getElementById('btn-export-save').addEventListener('click', () => {
      const dataStr = Storage.exportSave();
      const blob = new Blob([dataStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      const d = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `xingzhun-save-${d}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    });

    // Import JSON
    document.getElementById('input-import-save').addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const count = Storage.importSave(reader.result);
          alert(`存档导入成功！共恢复 ${count} 条练习记录。`);
          renderAnalyticsModal();
          if (onDataChanged) onDataChanged();
        } catch (err) {
          alert('导入失败：' + err.message);
        }
        e.target.value = '';
      };
      reader.readAsText(file);
    });

    // Clear Save
    document.getElementById('btn-clear-save').addEventListener('click', () => {
      if (!confirm('确定要清空所有本地练习存档吗？建议先点击“导出存档”做一份备份。')) return;
      Storage.clearSave();
      renderAnalyticsModal();
      if (onDataChanged) onDataChanged();
    });
  }

  global.StudioAnalytics = {
    renderAnalyticsModal,
    bindAnalyticsEvents
  };
})(window);
