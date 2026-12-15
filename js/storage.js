/* ============================================================
   storage.js — Persistent Save System, Progress Delta & Bias Diagnosis
   ============================================================ */

(function (global) {
  const STORAGE_KEY = 'xingzhun_studio_save_v1';
  const MAX_ATTEMPTS = 4000;

  function todayStr(date = new Date()) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function defaultData() {
    return {
      version: 1,
      settings: {
        theme: 'studio',
        difficulty: 'normal',
        instantMode: false,
        sketchMode: false
      },
      attempts: [],
      warmupSessions: []
    };
  }

  let state = load();

  function load() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultData();
      const parsed = JSON.parse(raw);
      return {
        version: 1,
        settings: Object.assign(defaultData().settings, parsed.settings || {}),
        attempts: Array.isArray(parsed.attempts) ? parsed.attempts : [],
        warmupSessions: Array.isArray(parsed.warmupSessions) ? parsed.warmupSessions : []
      };
    } catch (err) {
      console.warn('Failed to load save data, resetting:', err);
      return defaultData();
    }
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch (err) {
      console.warn('Failed to persist save data:', err);
      return false;
    }
  }

  function getSettings() {
    return { ...state.settings };
  }

  function updateSettings(patch) {
    state.settings = Object.assign({}, state.settings, patch);
    persist();
    return state.settings;
  }

  function filterAttempts(drill, difficulty = 'all') {
    return state.attempts.filter((a) => {
      if (drill && drill !== 'all' && a.drill !== drill) return false;
      if (difficulty && difficulty !== 'all' && a.difficulty !== difficulty) return false;
      return true;
    });
  }

  function mean(nums) {
    if (!nums.length) return 0;
    return nums.reduce((s, n) => s + n, 0) / nums.length;
  }

  /**
   * Record a completed drill attempt and compute immediate progress feedback
   */
  function recordAttempt(entry) {
    const prevList = filterAttempts(entry.drill, entry.difficulty);
    const prevAvg = prevList.length ? mean(prevList.map((a) => a.absError)) : null;
    const prevBest = prevList.length ? Math.min(...prevList.map((a) => a.absError)) : null;

    const record = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: Date.now(),
      day: todayStr(),
      drill: entry.drill,
      difficulty: entry.difficulty,
      absError: Number(entry.absError.toFixed(3)),
      signedError: Number(entry.signedError.toFixed(3)),
      secondarySigned: entry.secondarySigned != null ? Number(entry.secondarySigned.toFixed(3)) : null,
      grade: entry.grade,
      unit: entry.unit
    };

    state.attempts.push(record);
    if (state.attempts.length > MAX_ATTEMPTS) {
      state.attempts = state.attempts.slice(-MAX_ATTEMPTS);
    }
    persist();

    const isPersonalBest = prevList.length >= 3 && record.absError < prevBest;
    const deltaFromAvg = prevAvg !== null ? prevAvg - record.absError : null;
    const trend = getProgressTrend(entry.drill, entry.difficulty);

    return {
      record,
      prevAvg,
      prevCount: prevList.length,
      isPersonalBest,
      deltaFromAvg,
      trend
    };
  }

  function recordWarmupSession(summary) {
    state.warmupSessions.push({
      ts: Date.now(),
      day: todayStr(),
      ...summary
    });
    if (state.warmupSessions.length > 500) {
      state.warmupSessions = state.warmupSessions.slice(-500);
    }
    persist();
  }

  /**
   * Compare recent performance (last 5-10 attempts) vs earlier baseline
   */
  function getProgressTrend(drill, difficulty = 'all') {
    const list = filterAttempts(drill, difficulty);
    const count = list.length;
    if (count < 6) {
      return {
        status: 'insufficient',
        count,
        recentAvg: count ? mean(list.map((a) => a.absError)) : null,
        baselineAvg: null,
        percent: 0
      };
    }

    const recentSize = Math.min(10, Math.floor(count / 2));
    const recent = list.slice(-recentSize);
    const earlier = list.slice(Math.max(0, count - recentSize - 20), count - recentSize);

    const recentAvg = mean(recent.map((a) => a.absError));
    const baselineAvg = mean(earlier.map((a) => a.absError));

    if (baselineAvg <= 0.001) {
      return { status: 'stable', count, recentAvg, baselineAvg, percent: 0 };
    }

    // Positive percent = error dropped = improvement
    const percent = ((baselineAvg - recentAvg) / baselineAvg) * 100;
    let status = 'stable';
    if (percent >= 8) status = 'improving';
    else if (percent <= -12) status = 'declining';

    return {
      status,
      count,
      recentAvg,
      baselineAvg,
      percent
    };
  }

  function getOverallProgress() {
    const drills = ['proportion', 'dualSegment', 'angle', 'aspect', 'triangulation'];
    const valid = drills
      .map((d) => getProgressTrend(d, 'all'))
      .filter((t) => t.status !== 'insufficient');

    if (!valid.length) {
      return { status: 'insufficient', avgPercent: 0, readyDrills: 0 };
    }
    const avgPercent = mean(valid.map((t) => t.percent));
    let status = 'stable';
    if (avgPercent >= 8) status = 'improving';
    else if (avgPercent <= -10) status = 'declining';

    return { status, avgPercent, readyDrills: valid.length };
  }

  /**
   * Compute systematic bias diagnosis for a drill
   */
  function getBiasDiagnosis(drill) {
    const list = filterAttempts(drill, 'all').slice(-30);
    if (list.length < 5) {
      return {
        ready: false,
        count: list.length,
        badge: `还差 ${5 - list.length} 题`,
        level: 'neutral',
        text: '完成至少 5 题后，系统将分析你是否存在固定的视觉偏移习惯。'
      };
    }

    const avgSigned = mean(list.map((a) => a.signedError));
    const avgAbs = mean(list.map((a) => a.absError));

    if (drill === 'proportion') {
      if (Math.abs(avgSigned) < 0.8) {
        return {
          ready: true,
          count: list.length,
          badge: '比例均衡',
          level: 'good',
          text: `左右偏差均值仅 ${avgSigned >= 0 ? '+' : ''}${avgSigned.toFixed(1)}%（平均误差 ${avgAbs.toFixed(1)}%），没有明显单边拉长或压缩倾向。`
        };
      }
      const dir = avgSigned > 0 ? '偏右/偏长' : '偏左/偏短';
      const fix = avgSigned > 0 ? '落点时尝试往回略收一点' : '落点时尝试往外略放一点';
      return {
        ready: true,
        count: list.length,
        badge: `习惯${dir}`,
        level: 'warn',
        text: `近 ${list.length} 题平均偏移 ${avgSigned > 0 ? '+' : ''}${avgSigned.toFixed(1)}%，倾向把比例估得${dir}。建议：${fix}，多看剩余负线段长度。`
      };
    }

    if (drill === 'dualSegment') {
      if (Math.abs(avgSigned) < 1.0) {
        return {
          ready: true,
          count: list.length,
          badge: '双线均衡',
          level: 'good',
          text: `双线连点整体偏移均值 ${avgSigned >= 0 ? '+' : ''}${avgSigned.toFixed(1)}%（平均误差 ${avgAbs.toFixed(1)}%），两端比例与连线斜率把控稳定。`
        };
      }
      const dir = avgSigned > 0 ? '整体偏终点' : '整体偏起点';
      return {
        ready: true,
        count: list.length,
        badge: `连线${dir}`,
        level: 'warn',
        text: `近 ${list.length} 题双线落点倾向${dir}（${avgSigned > 0 ? '+' : ''}${avgSigned.toFixed(1)}%）。建议先核对连线本身的倾斜角度，再微调两端比例。`
      };
    }

    if (drill === 'angle') {
      if (Math.abs(avgSigned) < 1.0) {
        return {
          ready: true,
          count: list.length,
          badge: '斜率均衡',
          level: 'good',
          text: `角度方向偏差均值 ${avgSigned >= 0 ? '+' : ''}${avgSigned.toFixed(1)}°（平均误差 ${avgAbs.toFixed(1)}°），顺逆时针判断非常稳健。`
        };
      }
      const dir = avgSigned > 0 ? '偏顺时针' : '偏逆时针';
      const fix = avgSigned > 0 ? '画斜线时试着刻意往逆时针微压' : '画斜线时试着刻意往顺时针微压';
      return {
        ready: true,
        count: list.length,
        badge: `习惯${dir}`,
        level: 'warn',
        text: `近 ${list.length} 题平均偏转 ${avgSigned > 0 ? '+' : ''}${avgSigned.toFixed(1)}°（${dir}）。建议：${fix}，借助假想时钟指针核对斜率。`
      };
    }

    if (drill === 'aspect') {
      if (Math.abs(avgSigned) < 2.0) {
        return {
          ready: true,
          count: list.length,
          badge: '宽高均衡',
          level: 'good',
          text: `宽高比偏移均值 ${avgSigned >= 0 ? '+' : ''}${avgSigned.toFixed(1)}%（平均误差 ${avgAbs.toFixed(1)}%），长宽比例把控很稳定。`
        };
      }
      const dir = avgSigned > 0 ? '偏宽/偏扁' : '偏高/偏瘦';
      const fix = avgSigned > 0 ? '拉框时注意收窄宽度或加高' : '起稿时注意把整体宽度适当放宽';
      return {
        ready: true,
        count: list.length,
        badge: `习惯画得${dir}`,
        level: 'warn',
        text: `近 ${list.length} 题平均宽高偏移 ${avgSigned > 0 ? '+' : ''}${avgSigned.toFixed(1)}%，容易把形体画得${dir}。建议：${fix}。`
      };
    }

    if (drill === 'triangulation') {
      const avgY = mean(list.filter((a) => a.secondarySigned !== null).map((a) => a.secondarySigned));
      const xBias = Math.abs(avgSigned) >= 2.0;
      const yBias = Math.abs(avgY) >= 2.0;
      if (!xBias && !yBias) {
        return {
          ready: true,
          count: list.length,
          badge: '定位精准',
          level: 'good',
          text: `三角定点无明显单方向漂移（平均误差 ${avgAbs.toFixed(1)}%），双角交汇直觉良好。`
        };
      }
      const parts = [];
      if (xBias) parts.push(avgSigned > 0 ? `偏右 +${avgSigned.toFixed(1)}%` : `偏左 ${avgSigned.toFixed(1)}%`);
      if (yBias) parts.push(avgY > 0 ? `高度偏高 +${avgY.toFixed(1)}%` : `高度偏低 ${avgY.toFixed(1)}%`);
      return {
        ready: true,
        count: list.length,
        badge: parts[0],
        level: 'warn',
        text: `近 ${list.length} 题顶点落点倾向于 ${parts.join('，')}。建议先目测顶点与底边中点的铅垂关系，再用两条斜边锁死交点。`
      };
    }

    return { ready: false, count: list.length, badge: '--', level: 'neutral', text: '' };
  }

  function getStreaks() {
    const daysSet = new Set(state.attempts.map((a) => a.day));
    const sorted = Array.from(daysSet).sort();
    if (!sorted.length) return { current: 0, best: 0, todayCount: 0 };

    const today = todayStr();
    const todayCount = state.attempts.filter((a) => a.day === today).length;

    // Best streak
    let best = 1;
    let run = 1;
    for (let i = 1; i < sorted.length; i++) {
      const prev = new Date(sorted[i - 1] + 'T00:00:00');
      const curr = new Date(sorted[i] + 'T00:00:00');
      const diffDays = Math.round((curr - prev) / 86400000);
      if (diffDays === 1) {
        run++;
        if (run > best) best = run;
      } else if (diffDays > 1) {
        run = 1;
      }
    }

    // Current streak (includes today or yesterday)
    let current = 0;
    const cursor = new Date();
    if (!daysSet.has(todayStr(cursor))) {
      cursor.setDate(cursor.getDate() - 1);
    }
    while (daysSet.has(todayStr(cursor))) {
      current++;
      cursor.setDate(cursor.getDate() - 1);
    }

    return { current, best, todayCount };
  }

  function getOverview() {
    const total = state.attempts.length;
    const streaks = getStreaks();
    const sTotal = state.attempts.filter((a) => a.grade === 'S').length;
    const recent20 = state.attempts.slice(-20);
    const recentS = recent20.filter((a) => a.grade === 'S').length;
    const overallProgress = getOverallProgress();

    return {
      total,
      todayCount: streaks.todayCount,
      currentStreak: streaks.current,
      bestStreak: streaks.best,
      sRate: total ? (sTotal / total) * 100 : null,
      recentSRate: recent20.length ? (recentS / recent20.length) * 100 : null,
      overallProgress
    };
  }

  function exportSave() {
    return JSON.stringify({
      exportedAt: new Date().toISOString(),
      app: 'XingzhunStudio',
      ...state
    }, null, 2);
  }

  function importSave(jsonStr) {
    const parsed = JSON.parse(jsonStr);
    if (!parsed || !Array.isArray(parsed.attempts)) {
      throw new Error('无效的存档文件格式');
    }
    state = {
      version: 1,
      settings: Object.assign(defaultData().settings, parsed.settings || {}),
      attempts: parsed.attempts.slice(-MAX_ATTEMPTS),
      warmupSessions: Array.isArray(parsed.warmupSessions) ? parsed.warmupSessions : []
    };
    persist();
    return state.attempts.length;
  }

  function clearSave() {
    const keepSettings = { ...state.settings };
    state = defaultData();
    state.settings = keepSettings;
    persist();
  }

  global.StudioStorage = {
    getSettings,
    updateSettings,
    recordAttempt,
    recordWarmupSession,
    filterAttempts,
    getProgressTrend,
    getBiasDiagnosis,
    getOverview,
    exportSave,
    importSave,
    clearSave
  };
})(window);
