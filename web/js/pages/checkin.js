// pages/checkin.js - 习惯系统 v2：列表、详情、日历、统计、成就、复盘
import {
  HABIT_COLORS, REASONS, MILESTONES,
  todayStr, isDateStr, parseDateStr, addDays, fmtMonthDay, monthLabel, weekStart, weekdayOf,
  isScheduled, isRestDay, isPausedOn, periodUnit, dayAmount, daySlipAmount,
  dayStatus, computeStats, todaySummary, addHabitEvent, updateHabitEvent, deleteHabitEvent,
  setDayMeta, toggleComplete, quickComplete, addProgress, addSlip,
  pauseHabit, resumeHabit, archiveHabit, restoreHabit, addRestDate, removeRestDate,
  createHabit, updateHabit, monthCells, yearHeatmap, trendBuckets, reasonStats,
  achievements, scheduleLabel, targetLabel, failWord, rateLabel, progressLine, detailLine,
  progressText, colorInk, unitLabel, kindLabel,
} from '../checkin-core.js';
import { loadCheckinData, saveCheckinData, habitById } from '../checkin-store.js';
import { WEEKDAY_NAMES_SHORT } from '../config.js';
import { escapeHtml, showToast, showConfirm, Modal } from '../ui.js';
import {
  ICON_PLUS, ICON_EDIT, ICON_TRASH, ICON_BACK, ICON_CHECK, ICON_X, ICON_CHEVRON,
  ICON_CHART, ICON_TROPHY, ICON_PAUSE, ICON_PLAY, ICON_FLAME, ICON_TARGET,
  ICON_NOTE, ICON_MORE, ICON_SHIELD, ICON_BELL, ICON_LINK, ICON_CALENDAR,
} from '../icons.js';
import { MASCOT_PEEK } from '../mascot.js';
import { switchTab } from '../app.js';
import { loadTodos } from './todos.js';

let view = 'list';       // list | detail | stats
let detailId = null;
let detailTab = 'overview';
let calYear = null;
let calMonth = null;
let heatYear = null;
let statsRange = 'week';
let flash = null;

export function resetCheckinView() {
  view = 'list';
  detailId = null;
  detailTab = 'overview';
  calYear = null;
  calMonth = null;
  heatYear = null;
}

export function openHabitDetail(id) {
  const data = loadCheckinData();
  if (!habitById(data, id)) return;
  detailId = id;
  view = 'detail';
  detailTab = 'overview';
  calYear = null;
  calMonth = null;
  heatYear = null;
  rerender(false);
}

export function renderCheckinPage(container) {
  if (!container) return;
  const data = loadCheckinData();
  let habit = detailId ? habitById(data, detailId) : null;
  if (detailId && !habit) { detailId = null; view = 'list'; }
  if (view === 'stats') return renderStatsCenter(container, data);
  if (view === 'detail' && habit) return renderDetail(container, data, habit);
  return renderList(container, data);
}

function rerender(keepScroll = true) {
  const c = document.getElementById('page-content');
  if (!c) return;
  const top = keepScroll ? c.scrollTop : 0;
  renderCheckinPage(c);
  c.scrollTop = top;
}

const vars = (habit) => `--habit:${habit.color};--habit-ink:${colorInk(habit.color)}`;
const n = (v) => Math.round((Number(v) || 0) * 10) / 10;
const pct = (a, b) => (b > 0 ? Math.min(100, Math.round((a / b) * 100)) : 0);

function beforeLongest(habit, data) {
  try { return achievements(habit, data.records[habit.id] || {}, todayStr()).longest; }
  catch { return 0; }
}

function commit(data, habitId, date, prevLongest, toast = '') {
  saveCheckinData(data);
  const habit = habitById(data, habitId);
  if (habit) {
    const after = achievements(habit, data.records[habitId] || {}, todayStr());
    if (prevLongest != null && after.longest > prevLongest && MILESTONES.includes(after.longest)) {
      flash = { id: habitId, value: after.longest };
      showToast(`解锁：连续 ${after.longest} ${after.unit === 'week' ? '周' : '天'}`, 'success');
      setTimeout(() => { flash = null; }, 1600);
    } else if (toast) {
      showToast(toast, 'info');
    }
    import('../checkin-bridge.js')
      .then((m) => m.syncTodosFromHabit(habitId, date))
      .catch(() => {});
  } else if (toast) {
    showToast(toast, 'info');
  }
}

// ---------------- 列表 ----------------
function renderList(container, data) {
  const today = todayStr();
  const habits = [...data.habits].sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  const active = habits.filter((h) => !h.archived_at);
  const archived = habits.filter((h) => h.archived_at);
  const build = active.filter((h) => h.kind === 'build');
  const quit = active.filter((h) => h.kind === 'quit');
  const summary = todaySummary(data, today);
  const weekPct = summary.weekRate == null ? null : Math.round(summary.weekRate * 100);

  const dateLabel = `${Number(today.slice(5, 7))}月${Number(today.slice(8, 10))}日`;
  let body = '';

  if (!active.length) {
    body = `
      <div class="todo-empty">
        ${MASCOT_PEEK}
        <div class="empty-text">还没有习惯</div>
        <div class="empty-subtext">先建一个想坚持或想戒掉的事，记录会一直留在本机。</div>
        <button class="btn btn-primary btn-sm" id="empty-add-habit" type="button">新建习惯</button>
      </div>
    `;
  } else {
    const summaryCards = [];
    if (build.length) {
      summaryCards.push(`
        <div class="habit-summary-card is-build">
          <div class="habit-summary-label">坚持</div>
          <div class="habit-summary-main">${summary.buildMet}<span>/${summary.buildTotal}</span></div>
          <div class="habit-summary-sub">今日已达标</div>
        </div>
      `);
    }
    if (quit.length) {
      summaryCards.push(`
        <div class="habit-summary-card is-quit">
          <div class="habit-summary-label">戒除</div>
          <div class="habit-summary-main">${summary.quitHolding}<span> 项守住</span></div>
          <div class="habit-summary-sub">${summary.quitOver ? `${summary.quitOver} 项有记录` : '今天都没破'}</div>
        </div>
      `);
    }
    body = `
      <div class="habit-summary ${summaryCards.length === 1 ? 'is-single' : ''}">${summaryCards.join('')}</div>
      <div class="habit-weekline">
        <span>${dateLabel} · 本周达标率</span>
        <strong>${weekPct == null ? '—' : weekPct + '%'}</strong>
      </div>
    `;

    if (build.length) {
      body += `
        <section class="habit-section is-build">
          <div class="habit-section-head">
            <span class="habit-section-dot"></span>
            <h3>坚持</h3>
            <span>${build.length} 项</span>
          </div>
          <div class="habit-cards">${build.map((h) => renderBuildCard(h, data, today)).join('')}</div>
        </section>
      `;
    }
    if (quit.length) {
      body += `
        <section class="habit-section is-quit">
          <div class="habit-section-head">
            <span class="habit-section-dot"></span>
            <h3>戒除</h3>
            <span>${quit.length} 项</span>
          </div>
          <div class="habit-cards">${quit.map((h) => renderQuitCard(h, data, today)).join('')}</div>
        </section>
      `;
    }
  }

  if (archived.length) body += renderArchived(archived);

  container.innerHTML = `
    <div class="page-header habit-page-head">
      <div class="page-heading">
        <h2 class="page-title">习惯</h2>
        <span class="page-meta">${active.length ? `${dateLabel} · 本周达标 ${weekPct == null ? '—' : weekPct + '%'}` : '坚持与戒除'}</span>
      </div>
      <div class="page-header-actions">
        <button class="btn btn-secondary btn-sm" id="open-habit-stats" type="button">${ICON_CHART}<span>统计</span></button>
        <button class="btn btn-primary btn-sm" id="add-habit-btn" type="button">${ICON_PLUS}<span>新建</span></button>
      </div>
    </div>
    <div class="habit-page">${body}</div>
  `;

  bindList(container, data);
}

function habitSubLabel(habit) {
  const s = scheduleLabel(habit);
  const t = targetLabel(habit);
  if (s === t || t.startsWith(s)) return t;
  return `${s} · ${t}`;
}

function renderBuildCard(habit, data, today) {
  const stats = computeStats(habit, data.records[habit.id] || {}, today);
  const unit = periodUnit(habit);
  const amount = unit === 'week' ? stats.weekProgress : stats.todayAmount;
  const target = unit === 'week' ? stats.weekTarget : stats.todayTarget;
  const percent = pct(amount, target);
  const state = cardState(habit, stats);
  const done = stats.todayStatus === 'done';
  const status = state === 'normal' ? progressLine(habit, stats, habit.id + today) : stateText(state);
  const action = buildActions(habit, stats, state, done);
  return `
    <article class="habit-card is-build ${done ? 'is-done' : ''} ${state !== 'normal' ? 'is-muted' : ''}" style="${vars(habit)}" data-open="${habit.id}">
      <div class="habit-card-head">
        <span class="habit-dot"></span>
        <div class="habit-title-wrap">
          <div class="habit-name">${escapeHtml(habit.name)}</div>
          <div class="habit-meta">${habitSubLabel(habit)}</div>
        </div>
        <span class="habit-streak">${streakText(habit, stats)}</span>
      </div>
      <div class="habit-progress">
        <div class="habit-progress-bar"><div class="habit-progress-fill" style="width:${percent}%"></div></div>
        <span class="habit-progress-num">${n(amount)}/${n(target)} ${unitLabel(habit)}</span>
      </div>
      <div class="habit-foot">
        <span class="habit-status">${status}</span>
        ${action}
      </div>
    </article>
  `;
}

function renderQuitCard(habit, data, today) {
  const stats = computeStats(habit, data.records[habit.id] || {}, today);
  const state = cardState(habit, stats);
  const limit = habit.quit_mode !== 'abstain';
  let status;
  if (state !== 'normal') status = stateText(state);
  else if (habit.quit_mode === 'abstain') status = stats.todayStatus === 'slip' ? progressLine(habit, stats, habit.id + today) : '今天还没破。';
  else if (stats.todayStatus === 'over') status = `${habit.limit_scope === 'weekly' ? '本周' : '今日'}已超限`;
  else status = progressText(habit, stats);
  const used = habit.limit_scope === 'weekly' ? stats.weekProgress : stats.todayUsage;
  const percent = limit ? pct(used, habit.limit) : 0;
  const action = quitActions(habit, stats, state);
  return `
    <article class="habit-card is-quit ${stats.todayStatus === 'over' || stats.todayStatus === 'slip' ? 'is-alert' : ''} ${state !== 'normal' ? 'is-muted' : ''}" style="${vars(habit)}" data-open="${habit.id}">
      <div class="habit-card-head">
        <span class="habit-dot"></span>
        <div class="habit-title-wrap">
          <div class="habit-name">${escapeHtml(habit.name)}</div>
          <div class="habit-meta">${habitSubLabel(habit)}</div>
        </div>
        <span class="habit-streak">${streakText(habit, stats)}</span>
      </div>
      ${limit ? `<div class="habit-progress">
        <div class="habit-progress-bar ${used > habit.limit ? 'is-over' : ''}"><div class="habit-progress-fill" style="width:${percent}%"></div></div>
        <span class="habit-progress-num">${n(used)}/${n(habit.limit)} ${unitLabel(habit)}</span>
      </div>` : `<div class="habit-quit-line"><span>${ICON_SHIELD} ${state === 'normal' ? (stats.todayStatus === 'slip' ? '今天破戒' : '今天守住中') : stateText(state)}</span><span>最长 ${stats.longest} 天</span></div>`}
      <div class="habit-foot">
        <span class="habit-status">${status}</span>
        ${action}
      </div>
    </article>
  `;
}

function cardState(habit, stats) {
  if (habit.archived_at) return 'archived';
  if (stats.restToday) return 'rest';
  if (stats.pausedToday) return 'paused';
  if (!stats.todayEligible) return 'off';
  return 'normal';
}
function stateText(state) {
  return state === 'rest' ? '今天休息' : state === 'paused' ? '已暂停' : state === 'off' ? '今天不安排' : '已归档';
}
function streakText(habit, stats) {
  const unit = stats.unit === 'week' ? '周' : '天';
  if (habit.kind === 'quit') {
    return habit.quit_mode === 'abstain' ? `守住 ${stats.current} 天` : `达标 ${stats.current} ${unit}`;
  }
  return stats.current > 0 ? `连续 ${stats.current} ${unit}` : '还没开始';
}

function buildActions(habit, stats, state, done) {
  if (state !== 'normal') return '';
  if (habit.track === 'completion') {
    return `<button class="habit-check ${done ? 'is-done' : ''}" data-action="complete" data-id="${habit.id}" aria-pressed="${done}" aria-label="${done ? '取消完成' : '完成'} ${escapeHtml(habit.name)}">${ICON_CHECK}</button>`;
  }
  return `<div class="habit-actions-inline">
    <button class="habit-mini-btn" data-action="log" data-id="${habit.id}" type="button">${ICON_PLUS}记录</button>
    ${done ? `<button class="habit-mini-btn is-ghost" data-action="undo" data-id="${habit.id}" type="button">撤销</button>` : `<button class="habit-mini-btn is-soft" data-action="fill" data-id="${habit.id}" type="button">做完</button>`}
  </div>`;
}

function quitActions(habit, stats, state) {
  if (state !== 'normal') return '';
  if (habit.quit_mode === 'abstain') {
    return stats.todayStatus === 'slip'
      ? `<button class="habit-mini-btn is-ghost" data-action="undo-slip" data-id="${habit.id}" type="button">撤销</button>`
      : `<button class="habit-mini-btn is-warn" data-action="slip" data-id="${habit.id}" type="button">破戒</button>`;
  }
  return `<button class="habit-mini-btn" data-action="log" data-id="${habit.id}" type="button">${ICON_PLUS}记录</button>`;
}

function renderArchived(habits) {
  return `
    <details class="habit-archived">
      <summary>已归档 ${habits.length} 个</summary>
      ${habits.map((h) => `
        <button class="habit-archived-row" data-open="${h.id}" type="button">
          <span class="habit-dot" style="background:${h.color}"></span>
          <span>${escapeHtml(h.name)}</span>
          <span>${h.kind === 'build' ? '坚持' : '戒除'}</span>
          <span>${ICON_CHEVRON}</span>
        </button>
      `).join('')}
    </details>
  `;
}

function bindList(container, data) {
  container.querySelector('#add-habit-btn')?.addEventListener('click', () => openHabitForm(null, () => rerender(false)));
  container.querySelector('#empty-add-habit')?.addEventListener('click', () => openHabitForm(null, () => rerender(false)));
  container.querySelector('#open-habit-stats')?.addEventListener('click', () => { view = 'stats'; rerender(false); });

  container.querySelectorAll('[data-open]').forEach((el) => {
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-action]')) return;
      detailId = el.dataset.open;
      view = 'detail';
      detailTab = 'overview';
      calYear = null; calMonth = null; heatYear = null;
      rerender(false);
    });
  });

  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleQuickAction(btn.dataset.action, btn.dataset.id, todayStr());
    });
  });
}

function handleQuickAction(action, id, date) {
  const data = loadCheckinData();
  const habit = habitById(data, id);
  if (!habit) return;
  const prev = beforeLongest(habit, data);
  if (action === 'complete') {
    toggleComplete(data, id, date, todayStr());
    commit(data, id, date, prev);
    rerender(false);
  } else if (action === 'fill') {
    quickComplete(data, id, date, todayStr());
    commit(data, id, date, prev);
    rerender(false);
  } else if (action === 'undo') {
    const day = data.records[id]?.[date];
    if (day) day.events = day.events.filter((e) => e.type !== 'progress' && e.type !== 'complete');
    commit(data, id, date, prev, '已撤销');
    rerender(false);
  } else if (action === 'log') {
    openLogSheet(habit, date);
  } else if (action === 'slip') {
    openSlipSheet(habit, date);
  } else if (action === 'undo-slip') {
    const day = data.records[id]?.[date];
    if (day) day.events = day.events.filter((e) => e.type !== 'slip');
    commit(data, id, date, prev, '已撤销');
    rerender(false);
  } else if (action === 'resume') {
    resumeHabit(habit, date);
    saveCheckinData(data);
    showToast('已恢复', 'success');
    rerender(false);
  }
}

// ---------------- 详情 ----------------
function renderDetail(container, data, habit) {
  const today = todayStr();
  const stats = computeStats(habit, data.records[habit.id] || {}, today);
  if (calYear == null) {
    const d = parseDateStr(today);
    calYear = d.getFullYear(); calMonth = d.getMonth(); heatYear = d.getFullYear();
  }
  const archived = !!habit.archived_at;
  const tabs = [
    ['overview', '概览'], ['calendar', '日历'], ['stats', '统计'], ['ach', '成就'], ['notes', '复盘'],
  ];

  container.innerHTML = `
    <div class="page-header habit-detail-head">
      <div class="page-heading habit-detail-title">
        <button class="habit-back" id="habit-back" aria-label="返回习惯列表" type="button">${ICON_BACK}</button>
        <div class="habit-title-wrap">
          <div class="habit-detail-name">${escapeHtml(habit.name)}</div>
          <div class="page-meta">${kindLabel(habit)} · ${habitSubLabel(habit)}</div>
        </div>
      </div>
      <div class="page-header-actions">
        ${archived ? '' : `<button class="btn btn-secondary btn-sm" id="habit-edit" type="button">${ICON_EDIT}<span>编辑</span></button>`}
      </div>
    </div>
    <div class="habit-detail ${habit.kind === 'build' ? 'is-build' : 'is-quit'}" style="${vars(habit)}">
      <div class="habit-tabs">
        ${tabs.map(([key, label]) => `<button class="habit-tab ${detailTab === key ? 'active' : ''}" data-tab="${key}" type="button">${label}</button>`).join('')}
      </div>
      <div class="habit-tab-body" id="habit-tab-body"></div>
    </div>
  `;

  const body = container.querySelector('#habit-tab-body');
  if (detailTab === 'calendar') body.innerHTML = renderCalendarTab(habit, data, today);
  else if (detailTab === 'stats') body.innerHTML = renderHabitStatsTab(habit, data, today);
  else if (detailTab === 'ach') body.innerHTML = renderAchievementsTab(habit, data, today);
  else if (detailTab === 'notes') body.innerHTML = renderNotesTab(habit, data, today);
  else body.innerHTML = renderOverviewTab(habit, data, today);

  bindDetail(container, data, habit, today);
}

function bindDetail(container, data, habit, today) {
  container.querySelector('#habit-back')?.addEventListener('click', () => { view = 'list'; detailId = null; rerender(false); });
  container.querySelector('#habit-edit')?.addEventListener('click', () => openHabitForm(habit, () => rerender(true)));
  container.querySelectorAll('.habit-tab').forEach((btn) => {
    btn.addEventListener('click', () => {
      detailTab = btn.dataset.tab;
      rerender(true);
    });
  });
  container.querySelectorAll('[data-action]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      handleQuickAction(btn.dataset.action, btn.dataset.id || habit.id, today);
    });
  });
  container.querySelector('#habit-pause')?.addEventListener('click', () => {
    const latest = loadCheckinData();
    const h = habitById(latest, habit.id);
    if (!h) return;
    if (isPausedOn(h, today)) resumeHabit(h, today);
    else {
      showConfirm('暂停期间不计入失败，也不产生提醒。确定暂停？', () => {
        pauseHabit(h, today);
        saveCheckinData(latest);
        rerender(true);
        showToast('已暂停', 'success');
      });
      return;
    }
    saveCheckinData(latest);
    rerender(true);
  });
  container.querySelector('#habit-rest')?.addEventListener('click', () => openRestSheet(habit));
  container.querySelector('#habit-archive')?.addEventListener('click', () => {
    if (habit.archived_at) {
      const latest = loadCheckinData();
      const h = habitById(latest, habit.id);
      restoreHabit(h, today);
      saveCheckinData(latest);
      rerender(true);
      showToast('已恢复', 'success');
      return;
    }
    showConfirm('归档后不再出现在今日列表，历史记录会保留。', () => {
      const latest = loadCheckinData();
      const h = habitById(latest, habit.id);
      archiveHabit(h, today);
      saveCheckinData(latest);
      import('../checkin-bridge.js').then((m) => m.removeHabitTodos(habit.id)).catch(() => {});
      view = 'list'; detailId = null;
      rerender(false);
      showToast('已归档', 'success');
    });
  });
  container.querySelector('#habit-delete')?.addEventListener('click', () => {
    showConfirm('删除后，这个习惯和全部历史记录都会消失，且不能恢复。想保留历史可以改用归档。', () => {
      const latest = loadCheckinData();
      latest.habits = latest.habits.filter((h) => h.id !== habit.id);
      delete latest.records[habit.id];
      saveCheckinData(latest);
      import('../checkin-bridge.js').then((m) => m.removeHabitTodos(habit.id)).catch(() => {});
      view = 'list'; detailId = null;
      rerender(false);
      showToast('已删除', 'success');
    });
  });

  container.querySelector('#cal-prev')?.addEventListener('click', () => {
    calMonth -= 1;
    if (calMonth < 0) { calMonth = 11; calYear -= 1; }
    rerender(true);
  });
  container.querySelector('#cal-next')?.addEventListener('click', () => {
    const now = parseDateStr(today);
    if (calYear === now.getFullYear() && calMonth === now.getMonth()) return;
    calMonth += 1;
    if (calMonth > 11) { calMonth = 0; calYear += 1; }
    rerender(true);
  });
  container.querySelector('#heat-prev')?.addEventListener('click', () => { heatYear -= 1; rerender(true); });
  container.querySelector('#heat-next')?.addEventListener('click', () => {
    const now = parseDateStr(today);
    if (heatYear >= now.getFullYear()) return;
    heatYear += 1;
    rerender(true);
  });
  container.querySelectorAll('[data-day]').forEach((el) => {
    el.addEventListener('click', () => openDaySheet(habit.id, el.dataset.day));
  });
  if (detailTab === 'calendar') {
    const hm = container.querySelector('.habit-heatmap');
    if (hm) hm.scrollLeft = hm.scrollWidth;
  }
  container.querySelector('#habit-add-note')?.addEventListener('click', () => openDaySheet(habit.id, today));
  container.querySelectorAll('[data-range]').forEach((btn) => {
    btn.addEventListener('click', () => { statsRange = btn.dataset.range; rerender(true); });
  });
}

function renderOverviewTab(habit, data, today) {
  const stats = computeStats(habit, data.records[habit.id] || {}, today);
  const state = cardState(habit, stats);
  const unit = stats.unit === 'week' ? '周' : '天';
  const totalLabel = habit.kind === 'build'
    ? (habit.track === 'completion' ? '累计达标' : '累计数量')
    : (habit.quit_mode === 'abstain' ? '累计成功' : '累计达标');
  const totalValue = habit.kind === 'build' && habit.track !== 'completion'
    ? `${n(stats.totalAmount)} ${unitLabel(habit)}`
    : `${stats.total} ${unit}`;
  const rate = stats.rate == null ? '—' : Math.round(stats.rate * 100) + '%';
  const todo = habit.todo_id ? loadTodos().find((t) => t.id === habit.todo_id) : null;
  return `
    <div class="habit-hero ${flash && flash.id === habit.id && flash.value === stats.current ? 'is-flash' : ''}">
      <div class="habit-hero-top">
        <div>
          <div class="habit-hero-label">${habit.kind === 'build' ? '当前连续达标' : (habit.quit_mode === 'abstain' ? '当前连续守住' : '当前连续达标')}</div>
          <div class="habit-hero-num">${stats.current}<span>${unit}</span></div>
          <div class="habit-hero-line">${detailLine(habit, stats)}</div>
        </div>
        <div class="habit-hero-actions">${habit.kind === 'build' ? buildActions(habit, stats, state, stats.todayStatus === 'done') : quitActions(habit, stats, state)}</div>
      </div>
      <div class="habit-today">
        <div class="habit-today-top">
          <span>今天</span>
          <span>${state === 'normal' ? progressText(habit, stats) : stateText(state)}</span>
        </div>
        ${habit.kind === 'build'
          ? `<div class="habit-progress"><div class="habit-progress-bar"><div class="habit-progress-fill" style="width:${pct(stats.unit === 'week' ? stats.weekProgress : stats.todayAmount, stats.unit === 'week' ? stats.weekTarget : stats.todayTarget)}%"></div></div><span class="habit-progress-num">${n(stats.unit === 'week' ? stats.weekProgress : stats.todayAmount)}/${n(stats.unit === 'week' ? stats.weekTarget : stats.todayTarget)} ${unitLabel(habit)}</span></div>`
          : habit.quit_mode !== 'abstain'
            ? `<div class="habit-progress"><div class="habit-progress-bar ${stats.todayStatus === 'over' ? 'is-over' : ''}"><div class="habit-progress-fill" style="width:${pct(habit.limit_scope === 'weekly' ? stats.weekProgress : stats.todayUsage, habit.limit)}%"></div></div><span class="habit-progress-num">${n(habit.limit_scope === 'weekly' ? stats.weekProgress : stats.todayUsage)}/${n(habit.limit)} ${unitLabel(habit)}</span></div>`
            : `<div class="habit-quit-line"><span>${ICON_SHIELD} ${stats.todayStatus === 'slip' ? '今天已破戒' : '今天守住中'}</span><span>最长 ${stats.longest} 天</span></div>`}
      </div>
    </div>

    <div class="habit-stat-grid">
      ${statCell('当前连续', `${stats.current} ${unit}`)}
      ${statCell('历史最长', `${stats.longest} ${unit}`)}
      ${statCell(totalLabel, totalValue)}
      ${statCell(rateLabel(habit), rate)}
    </div>
    ${habit.kind === 'quit' && stats.lastFail ? `<p class="habit-last-fail">上次${failWord(habit)}：${fmtMonthDay(stats.lastFail)}</p>` : ''}

    <div class="habit-info-card">
      ${infoRow('执行计划', scheduleLabel(habit))}
      ${infoRow('目标', targetLabel(habit))}
      ${infoRow('提醒', habit.reminder_time ? `每天 ${habit.reminder_time}（使用待办通知权限）` : '未设置')}
      ${infoRow('待办联动', habit.generate_todo ? '每天自动生成待办' : todo ? `关联：${escapeHtml(todo.title)}` : '未联动')}
      ${habit.rest_weekdays.length ? infoRow('固定休息', '周' + habit.rest_weekdays.map((d) => WEEKDAY_NAMES_SHORT[d - 1]).join('·')) : ''}
      ${habit.rest_dates.length ? infoRow('临时休息', habit.rest_dates.slice(-4).map(fmtMonthDay).join('、')) : ''}
      ${habit.note ? infoRow('备注', escapeHtml(habit.note)) : ''}
    </div>

    <div class="habit-manage">
      <button class="btn btn-secondary btn-sm" id="habit-pause" type="button">${isPausedOn(habit, today) ? ICON_PLAY + '<span>恢复</span>' : ICON_PAUSE + '<span>暂停</span>'}</button>
      <button class="btn btn-secondary btn-sm" id="habit-rest" type="button">${ICON_CALENDAR}<span>休息日</span></button>
      <button class="btn btn-secondary btn-sm" id="habit-archive" type="button">${habit.archived_at ? '恢复归档' : '归档'}</button>
      <button class="btn btn-danger btn-sm" id="habit-delete" type="button">${ICON_TRASH}<span>删除</span></button>
    </div>
  `;
}

function statCell(label, value) {
  return `<div class="habit-stat"><span class="habit-stat-num">${value}</span><span class="habit-stat-label">${label}</span></div>`;
}
function infoRow(label, value) {
  return `<div class="habit-info-row"><span>${label}</span><strong>${value}</strong></div>`;
}

// ---------------- 日历 ----------------
function renderCalendarTab(habit, data, today) {
  const now = parseDateStr(today);
  if (heatYear == null) heatYear = now.getFullYear();
  const canNext = calYear < now.getFullYear() || (calYear === now.getFullYear() && calMonth < now.getMonth());
  const cells = monthCells(calYear, calMonth, today);
  return `
    <div class="habit-cal-card">
      <div class="habit-cal-head">
        <button class="habit-cal-btn" id="cal-prev" type="button" aria-label="上个月">‹</button>
        <strong>${monthLabel(calYear, calMonth)}</strong>
        <button class="habit-cal-btn" id="cal-next" type="button" aria-label="下个月" ${canNext ? '' : 'disabled'}>›</button>
      </div>
      <div class="habit-cal-week">${WEEKDAY_NAMES_SHORT.map((d) => `<span>${d}</span>`).join('')}</div>
      <div class="habit-cal-grid">
        ${cells.map((cell) => calendarCell(cell, habit, data, today)).join('')}
      </div>
      <div class="habit-legend">
        ${habit.kind === 'build'
          ? `<span><i class="lg-done"></i>达标</span><span><i class="lg-part"></i>部分</span><span><i class="lg-miss"></i>未达标</span>`
          : `<span><i class="lg-clean"></i>${habit.quit_mode === 'abstain' ? '守住' : '未超限'}</span><span><i class="lg-slip"></i>${failWord(habit)}</span>`}
        <span><i class="lg-rest"></i>休息/暂停</span>
      </div>
      <p class="habit-cal-hint">点击日期可以查看或补录当天记录。未安排的日期不计入失败。</p>
    </div>

    <div class="habit-heat-card">
      <div class="habit-heat-head">
        <strong>${heatYear} 年</strong>
        <div>
          <button class="habit-cal-btn" id="heat-prev" type="button" aria-label="上一年">‹</button>
          <button class="habit-cal-btn" id="heat-next" type="button" aria-label="下一年" ${heatYear >= now.getFullYear() ? 'disabled' : ''}>›</button>
        </div>
      </div>
      ${heatmapHtml(habit, data, heatYear, today)}
      <div class="habit-legend">
        <span><i class="heat-0"></i>少</span><span><i class="heat-2"></i></span><span><i class="heat-3"></i></span><span><i class="heat-4"></i>多</span>
        ${habit.kind === 'quit' ? `<span><i class="heat-slip"></i>${failWord(habit)}</span>` : ''}
      </div>
    </div>
  `;
}

function calendarCell(cell, habit, data, today) {
  if (!cell) return '<span class="habit-cal-cell is-empty"></span>';
  const status = dayStatus(habit, data.records[habit.id] || {}, cell.date, today);
  const clickable = !cell.future;
  return `<button type="button" class="habit-cal-cell is-${status} ${cell.isToday ? 'is-today' : ''}" data-day="${cell.date}" ${clickable ? '' : 'disabled'} aria-label="${fmtMonthDay(cell.date)} ${status}">${cell.day}</button>`;
}

function heatmapHtml(habit, data, year, today) {
  const hm = yearHeatmap(habit, data.records[habit.id] || {}, year, today);
  return `<div class="habit-heatmap">${hm.weeks.map((week) => `
    <div class="heat-col">${week.map((cell) => {
      const suffix = cell.status === 'slip' || cell.status === 'over' ? 'is-slip' : cell.level ? `l${cell.level}` : '';
      return `<button type="button" class="heat-cell ${suffix}" data-day="${cell.date}" ${cell.inYear && cell.date <= today ? '' : 'disabled'} title="${cell.date} ${cell.status}"></button>`;
    }).join('')}</div>
  `).join('')}</div>`;
}

// ---------------- 单个习惯统计 ----------------
function renderHabitStatsTab(habit, data, today) {
  const range = statsRange;
  const from = range === 'week' ? weekStart(today) : range === 'month' ? `${today.slice(0, 8)}01` : `${today.slice(0, 4)}-01-01`;
  const trend = trendBuckets(habit, data.records[habit.id] || {}, range, today);
  const reasons = reasonStats(habit, data.records[habit.id] || {}, from, today);
  const stats = computeStats(habit, data.records[habit.id] || {}, today);
  const unit = stats.unit === 'week' ? '周' : '天';
  return `
    <div class="habit-range">${rangeButtons(range)}</div>
    <div class="habit-stat-grid">
      ${habit.kind === 'build'
        ? [
          statCell('达标次数', `${stats.total} ${unit}`),
          statCell('累计数量', `${n(stats.totalAmount)} ${unitLabel(habit)}`),
          statCell('达标率', stats.rate == null ? '—' : Math.round(stats.rate * 100) + '%'),
          statCell('历史最长', `${stats.longest} ${unit}`),
        ].join('')
        : [
          statCell(habit.quit_mode === 'abstain' ? '累计成功' : '累计达标', `${stats.total} ${unit}`),
          statCell('历史最长', `${stats.longest} ${unit}`),
          statCell('累计记录', `${stats.slipCount} 次`),
          statCell(rateLabel(habit), stats.rate == null ? '—' : Math.round(stats.rate * 100) + '%'),
        ].join('')}
    </div>
    <div class="habit-chart-card">
      <div class="habit-chart-head"><strong>${range === 'week' ? '本周' : range === 'month' ? '本月' : '全年'}趋势</strong><span>${trend.unit || ''}</span></div>
      ${barChart(trend.labels, trend.values, trend.target, habit.kind === 'build' ? 'build' : 'quit')}
    </div>
    <div class="habit-reason-card">
      <div class="habit-chart-head"><strong>复盘原因</strong><span>${from.slice(5)} 起</span></div>
      ${reasonBars(reasons)}
    </div>
  `;
}

function rangeButtons(active) {
  return [['week', '本周'], ['month', '本月'], ['year', '本年度']].map(([key, label]) =>
    `<button class="habit-range-btn ${active === key ? 'active' : ''}" data-range="${key}" type="button">${label}</button>`).join('');
}

function barChart(labels, values, target, tone) {
  const max = Math.max(target || 0, ...values, 1);
  const width = 320;
  const height = 120;
  const left = 8;
  const right = 8;
  const top = 8;
  const bottom = 22;
  const plot = width - left - right;
  const n = values.length || 1;
  const step = plot / n;
  const barW = Math.max(3, Math.min(18, step * 0.55));
  const bars = values.map((v, i) => {
    const h = Math.max(0, (v / max) * (height - top - bottom));
    const x = left + step * i + (step - barW) / 2;
    return `<rect x="${x.toFixed(1)}" y="${(height - bottom - h).toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="2" class="bar-${tone}"></rect>`;
  }).join('');
  const lineY = (height - bottom) - Math.max(0, (target / max) * (height - top - bottom));
  const targetLine = target > 0 ? `<line x1="${left}" y1="${lineY.toFixed(1)}" x2="${width - right}" y2="${lineY.toFixed(1)}" class="bar-target"></line>` : '';
  const labelEvery = n > 20 ? Math.ceil(n / 10) : n > 12 ? 2 : 1;
  const text = labels.map((label, i) => (i % labelEvery === 0
    ? `<text x="${(left + step * i + step / 2).toFixed(1)}" y="${height - 6}" text-anchor="middle" class="bar-label">${escapeHtml(label)}</text>`
    : '')).join('');
  return `<svg class="habit-chart-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="趋势图">${bars}${targetLine}${text}</svg>`;
}

function reasonBars(reasons) {
  if (!reasons.length) return '<p class="habit-empty-line">还没有记录原因。</p>';
  const max = Math.max(...reasons.map((r) => r.count), 1);
  return `<div class="habit-reason-bars">${reasons.map((r) => `
    <div class="habit-reason-row">
      <span>${escapeHtml(r.reason)}</span>
      <div><i style="width:${Math.round((r.count / max) * 100)}%"></i></div>
      <strong>${r.count}</strong>
    </div>
  `).join('')}</div>`;
}

// ---------------- 成就 ----------------
function renderAchievementsTab(habit, data, today) {
  const ach = achievements(habit, data.records[habit.id] || {}, today);
  const unit = ach.unit === 'week' ? '周' : '天';
  return `
    <div class="habit-ach-head">
      <div><strong>${ach.learned}/${MILESTONES.length}</strong><span>已解锁</span></div>
      <div><strong>${ach.current} ${unit}</strong><span>当前连续</span></div>
      <div><strong>${ach.longest} ${unit}</strong><span>历史最长</span></div>
    </div>
    <div class="habit-ach-grid">
      ${ach.milestones.map((m) => `
        <div class="habit-ach ${m.unlocked ? 'is-unlocked' : ''} ${flash && flash.id === habit.id && flash.value === m.value ? 'is-flash' : ''}">
          <span class="habit-ach-icon">${m.unlocked ? ICON_TROPHY : ICON_TARGET}</span>
          <span class="habit-ach-value">${m.value} ${unit}</span>
          <span class="habit-ach-meta">${m.unlocked ? (m.date ? fmtMonthDay(m.date) : '已解锁') : (m.current ? '即将解锁' : '未解锁')}</span>
        </div>
      `).join('')}
    </div>
    <p class="habit-ach-hint">${ach.next ? `下一档：${ach.next} ${unit}，还差 ${Math.max(0, ach.next - ach.current)} ${unit}。` : '全部里程碑已解锁。'}</p>
  `;
}

// ---------------- 复盘 ----------------
function renderNotesTab(habit, data, today) {
  const days = Object.entries(data.records[habit.id] || {})
    .filter(([, day]) => day.note || day.reason || (day.events || []).some((e) => e.note || e.reason))
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 20);
  return `
    <div class="habit-notes-head">
      <strong>最近复盘</strong>
      <button class="btn btn-primary btn-sm" id="habit-add-note" type="button">${ICON_NOTE}<span>写今天</span></button>
    </div>
    ${days.length ? `<div class="habit-reflection-list">${days.map(([date, day]) => {
      const reasons = [...new Set([day.reason, ...(day.events || []).map((e) => e.reason)].filter(Boolean))];
      return `<button class="habit-reflection" data-day="${date}" type="button">
        <div class="habit-reflection-date">${fmtMonthDay(date)}</div>
        ${day.note ? `<div class="habit-reflection-note">${escapeHtml(day.note)}</div>` : ''}
        ${reasons.length ? `<div class="habit-reflection-reason">${reasons.map((r) => `<span>${escapeHtml(r)}</span>`).join('')}</div>` : ''}
      </button>`;
    }).join('')}</div>` : '<p class="habit-empty-line">还没有备注或原因。点「写今天」记一笔。</p>'}
  `;
}

// ---------------- 全局统计 ----------------
function renderStatsCenter(container, data) {
  const today = todayStr();
  const habits = data.habits.filter((h) => !h.archived_at);
  const summary = todaySummary(data, today);
  const from = statsRange === 'week' ? weekStart(today) : statsRange === 'month' ? `${today.slice(0, 8)}01` : `${today.slice(0, 4)}-01-01`;
  const rows = habits.map((h) => {
    const st = computeStats(h, data.records[h.id] || {}, today);
    return { h, st };
  });
  const reasonMap = new Map();
  for (const h of habits) {
    for (const r of reasonStats(h, data.records[h.id] || {}, from, today)) {
      reasonMap.set(r.reason, (reasonMap.get(r.reason) || 0) + r.count);
    }
  }
  const reasons = [...reasonMap.entries()].map(([reason, count]) => ({ reason, count })).sort((a, b) => b.count - a.count);
  const buildTrend = { labels: [], values: [] };
  const quitTrend = { labels: [], values: [] };
  const sample = habits.find((h) => h.kind === 'build') || habits[0];
  if (sample) {
    const t = trendBuckets(sample, {}, statsRange, today);
    buildTrend.labels = t.labels;
    quitTrend.labels = t.labels;
  }
  for (const h of habits.filter((x) => x.kind === 'build')) {
    const t = trendBuckets(h, data.records[h.id] || {}, statsRange, today);
    t.values.forEach((v, i) => { buildTrend.values[i] = (buildTrend.values[i] || 0) + v; });
  }
  for (const h of habits.filter((x) => x.kind === 'quit')) {
    const t = trendBuckets(h, data.records[h.id] || {}, statsRange, today);
    t.values.forEach((v, i) => { quitTrend.values[i] = (quitTrend.values[i] || 0) + v; });
  }

  container.innerHTML = `
    <div class="page-header habit-page-head">
      <div class="page-heading habit-detail-title">
        <button class="habit-back" id="stats-back" type="button" aria-label="返回">${ICON_BACK}</button>
        <div class="habit-title-wrap">
          <h2 class="page-title">统计</h2>
          <span class="page-meta">全部习惯 · 真实记录</span>
        </div>
      </div>
    </div>
    <div class="habit-stats-center">
      <div class="habit-range">${rangeButtons(statsRange)}</div>
      <div class="habit-summary">
        <div class="habit-summary-card is-build"><div class="habit-summary-label">今日坚持</div><div class="habit-summary-main">${summary.buildMet}<span>/${summary.buildTotal}</span></div><div class="habit-summary-sub">已达标</div></div>
        <div class="habit-summary-card is-quit"><div class="habit-summary-label">今日戒除</div><div class="habit-summary-main">${summary.quitHolding}<span> 项</span></div><div class="habit-summary-sub">${summary.quitOver ? `${summary.quitOver} 项有记录` : '守住中'}</div></div>
      </div>
      ${habits.length ? `<div class="habit-overview-list">${rows.map(({ h, st }) => `
        <button class="habit-overview-row" data-open-habit="${h.id}" type="button">
          <span class="habit-dot" style="background:${h.color}"></span>
          <div><strong>${escapeHtml(h.name)}</strong><span>${h.kind === 'build' ? '坚持' : '戒除'} · ${targetLabel(h)}</span></div>
          <div class="habit-overview-nums"><strong>${st.current}</strong><span>${st.unit === 'week' ? '周' : '天'}连续</span></div>
          <div class="habit-overview-rate">${st.rate == null ? '—' : Math.round(st.rate * 100) + '%'}</div>
        </button>
      `).join('')}</div>` : '<p class="habit-empty-line">还没有习惯。</p>'}
      <div class="habit-chart-card"><div class="habit-chart-head"><strong>坚持完成量</strong><span>${statsRange === 'week' ? '本周' : statsRange === 'month' ? '本月' : '全年'}</span></div>${barChart(buildTrend.labels, buildTrend.values, 0, 'build')}</div>
      <div class="habit-chart-card"><div class="habit-chart-head"><strong>戒除记录量</strong><span>越少越好</span></div>${barChart(quitTrend.labels, quitTrend.values, 0, 'quit')}</div>
      <div class="habit-reason-card"><div class="habit-chart-head"><strong>原因分布</strong><span>全部习惯</span></div>${reasonBars(reasons)}</div>
    </div>
  `;

  container.querySelector('#stats-back')?.addEventListener('click', () => { view = 'list'; rerender(false); });
  container.querySelectorAll('[data-range]').forEach((btn) => btn.addEventListener('click', () => { statsRange = btn.dataset.range; rerender(true); }));
  container.querySelectorAll('[data-open-habit]').forEach((btn) => btn.addEventListener('click', () => {
    detailId = btn.dataset.openHabit; view = 'detail'; detailTab = 'stats'; calYear = null; calMonth = null; heatYear = null;
    rerender(false);
  }));
}

// ---------------- 快速记录 / 破戒 ----------------
function suggestAmounts(habit) {
  if (habit.kind === 'quit') return [1, 2, 3, 5];
  if (habit.track === 'duration') return [5, 10, 15, 30];
  if (habit.track === 'quantity') return [1, 2, 3, 5];
  return [1];
}

function openLogSheet(habit, date, after) {
  const isQuit = habit.kind === 'quit';
  const presets = suggestAmounts(habit);
  const modal = new Modal(isQuit ? '记录一次' : '记录进度', `
    <div class="habit-sheet" style="${vars(habit)}">
      <div class="habit-sheet-meta">${fmtMonthDay(date)} · ${escapeHtml(habit.name)}</div>
      <div class="habit-sheet-target">${isQuit ? progressText(habit, computeStats(habit, loadCheckinData().records[habit.id] || {}, todayStr())) : `今天目标 ${n(computeStats(habit, loadCheckinData().records[habit.id] || {}, todayStr()).todayTarget)} ${unitLabel(habit)}`}</div>
      <div class="habit-presets">${presets.map((v) => `<button type="button" class="habit-preset" data-amount="${v}">${v}${unitLabel(habit)}</button>`).join('')}</div>
      <label class="habit-field"><span>数量</span><input class="form-input" id="habit-log-amount" type="number" min="0.1" step="0.1" inputmode="decimal" placeholder="输入数量"></label>
      ${isQuit ? `<label class="habit-field"><span>原因</span><select class="form-select" id="habit-log-reason"><option value="">不选</option>${REASONS.map((r) => `<option value="${r}">${r}</option>`).join('')}</select></label>` : ''}
      <label class="habit-field"><span>备注</span><textarea class="form-textarea" id="habit-log-note" maxlength="200" placeholder="可选"></textarea></label>
      <div class="form-actions"><button class="btn btn-secondary" id="habit-log-cancel" type="button">取消</button><button class="btn btn-primary" id="habit-log-save" type="button">保存</button></div>
    </div>
  `);
  modal.show();
  const body = modal.getContent();
  body.querySelectorAll('.habit-preset').forEach((btn) => btn.addEventListener('click', () => {
    body.querySelector('#habit-log-amount').value = btn.dataset.amount;
    body.querySelectorAll('.habit-preset').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  body.querySelector('#habit-log-cancel')?.addEventListener('click', () => modal.close());
  body.querySelector('#habit-log-save')?.addEventListener('click', () => {
    const amount = Number(body.querySelector('#habit-log-amount').value);
    if (!amount || amount <= 0) { showToast('请输入数量', 'error'); return; }
    const latest = loadCheckinData();
    const h = habitById(latest, habit.id);
    if (!h) return;
    const prev = beforeLongest(h, latest);
    const note = body.querySelector('#habit-log-note').value.trim();
    const reason = body.querySelector('#habit-log-reason')?.value || '';
    if (isQuit) addSlip(latest, habit.id, date, amount, { note, reason }, todayStr());
    else addProgress(latest, habit.id, date, amount, { note }, todayStr());
    commit(latest, habit.id, date, prev, isQuit ? '已记录' : '已记下');
    modal.close();
    if (after) after(); else rerender(false);
  });
}

function openSlipSheet(habit, date) {
  const modal = new Modal('记录破戒', `
    <div class="habit-sheet" style="${vars(habit)}">
      <p class="habit-sheet-hint">记一笔破戒不会抹掉过去的历史，当前连续会从明天重新开始。</p>
      <div class="habit-reason-chips" id="slip-reasons">
        ${REASONS.map((r) => `<button type="button" class="habit-reason-chip" data-reason="${r}">${r}</button>`).join('')}
      </div>
      <label class="habit-field"><span>备注</span><textarea class="form-textarea" id="slip-note" maxlength="200" placeholder="可选，比如当时的场景"></textarea></label>
      <div class="form-actions"><button class="btn btn-secondary" id="slip-cancel" type="button">取消</button><button class="btn btn-primary" id="slip-save" type="button">记录</button></div>
    </div>
  `);
  modal.show();
  const body = modal.getContent();
  let reason = '';
  body.querySelectorAll('#slip-reasons [data-reason]').forEach((btn) => btn.addEventListener('click', () => {
    reason = btn.dataset.reason;
    body.querySelectorAll('#slip-reasons [data-reason]').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  body.querySelector('#slip-cancel')?.addEventListener('click', () => modal.close());
  body.querySelector('#slip-save')?.addEventListener('click', () => {
    const latest = loadCheckinData();
    const h = habitById(latest, habit.id);
    if (!h) return;
    const prev = beforeLongest(h, latest);
    addSlip(latest, habit.id, date, 1, { reason, note: body.querySelector('#slip-note').value.trim() }, todayStr());
    commit(latest, habit.id, date, prev, '记下了，明天重新开始');
    modal.close();
    rerender(false);
  });
}

// ---------------- 某一天 ----------------
function openDaySheet(habitId, date) {
  const modal = new Modal(` ${fmtMonthDay(date)}`, '');
  modal.show();
  const body = modal.getContent();
  const render = () => {
    const data = loadCheckinData();
    const habit = habitById(data, habitId);
    if (!habit) { modal.close(); return; }
    const status = dayStatus(habit, data.records[habitId] || {}, date, todayStr());
    const day = data.records[habitId]?.[date] || { events: [], note: '', reason: '' };
    const events = day.events || [];
    const stats = computeStats(habit, data.records[habitId] || {}, todayStr());
    const future = date > todayStr();
    const canEdit = !future;
    body.innerHTML = `
      <div class="habit-sheet" style="${vars(habit)}">
        <div class="habit-sheet-status"><span class="habit-pill is-${status}">${dayStatusText(status)}</span><span>${escapeHtml(habit.name)}</span></div>
        <div class="habit-sheet-target">${habit.kind === 'build' ? `${n(dayAmount(habit, day))} / ${n(stats.todayTarget)} ${unitLabel(habit)}` : `${n(daySlipAmount(habit, day))} ${unitLabel(habit)} ${habit.quit_mode === 'abstain' ? '记录' : '用量'}`}</div>
        ${events.length ? `<div class="habit-event-list">${events.map((ev) => `
          <div class="habit-event">
            <div><strong>${eventLabel(ev, habit)}</strong><span>${ev.at ? ev.at.slice(11, 16) : ''} ${ev.reason ? '· ' + escapeHtml(ev.reason) : ''}</span>${ev.note ? `<p>${escapeHtml(ev.note)}</p>` : ''}</div>
            ${canEdit ? `<div class="habit-event-actions"><button data-edit="${ev.id}" type="button" aria-label="编辑">${ICON_EDIT}</button><button data-del="${ev.id}" type="button" aria-label="删除">${ICON_TRASH}</button></div>` : ''}
          </div>
        `).join('')}</div>` : '<p class="habit-empty-line">这一天还没有记录。</p>'}
        ${canEdit ? `
          <div class="habit-day-add">
            <label class="habit-field"><span>${habit.kind === 'quit' ? '记录数量' : '记录进度'}</span><input class="form-input" id="day-amount" type="number" min="0.1" step="0.1" placeholder="${habit.kind === 'quit' ? '1' : '数量'}"></label>
            ${habit.kind === 'quit' ? `<label class="habit-field"><span>原因</span><select class="form-select" id="day-reason"><option value="">不选</option>${REASONS.map((r) => `<option value="${r}">${r}</option>`).join('')}</select></label>` : ''}
            <label class="habit-field"><span>备注</span><input class="form-input" id="day-note" maxlength="200" placeholder="可选"></label>
            <div class="form-actions"><button class="btn btn-secondary" id="day-add-btn" type="button">记一笔</button>${habit.kind === 'build' ? `<button class="btn btn-primary" id="day-fill-btn" type="button">补齐目标</button>` : ''}</div>
          </div>
        ` : '<p class="habit-empty-line">未来日期不能补录。</p>'}
        <div class="habit-day-reflection">
          <label class="habit-field"><span>当天复盘</span><textarea class="form-textarea" id="day-reflection" maxlength="500" placeholder="写下感受、原因或明天怎么调整">${escapeHtml(day.note || '')}</textarea></label>
          <label class="habit-field"><span>原因</span><select class="form-select" id="day-reflection-reason"><option value="">不选</option>${REASONS.map((r) => `<option value="${r}" ${day.reason === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
          <button class="btn btn-secondary btn-sm" id="day-save-reflection" type="button">保存复盘</button>
        </div>
      </div>
    `;
    body.querySelectorAll('[data-edit]').forEach((btn) => btn.addEventListener('click', () => {
      const ev = events.find((e) => e.id === btn.dataset.edit);
      if (ev) openEventEditor(habit, date, ev, render);
    }));
    body.querySelectorAll('[data-del]').forEach((btn) => btn.addEventListener('click', () => {
      showConfirm('删除这条记录？', () => {
        const latest = loadCheckinData();
        const h = habitById(latest, habitId);
        const prev = beforeLongest(h, latest);
        deleteHabitEvent(latest, habitId, date, btn.dataset.del);
        commit(latest, habitId, date, prev, '已删除');
        rerender(true);
        render();
      });
    }));
    body.querySelector('#day-add-btn')?.addEventListener('click', () => {
      const amount = Number(body.querySelector('#day-amount').value);
      if (!amount || amount <= 0) { showToast('请输入数量', 'error'); return; }
      const latest = loadCheckinData();
      const h = habitById(latest, habitId);
      const prev = beforeLongest(h, latest);
      const note = body.querySelector('#day-note').value.trim();
      const reason = body.querySelector('#day-reason')?.value || '';
      if (habit.kind === 'quit') addSlip(latest, habitId, date, amount, { note, reason }, todayStr());
      else addProgress(latest, habitId, date, amount, { note }, todayStr());
      commit(latest, habitId, date, prev, '已记下');
      rerender(true);
      render();
    });
    body.querySelector('#day-fill-btn')?.addEventListener('click', () => {
      const latest = loadCheckinData();
      const h = habitById(latest, habitId);
      const prev = beforeLongest(h, latest);
      quickComplete(latest, habitId, date, todayStr());
      commit(latest, habitId, date, prev, '已补齐');
      rerender(true);
      render();
    });
    body.querySelector('#day-save-reflection')?.addEventListener('click', () => {
      const latest = loadCheckinData();
      const note = body.querySelector('#day-reflection').value.trim();
      const reason = body.querySelector('#day-reflection-reason').value;
      setDayMeta(latest, habitId, date, { note, reason });
      saveCheckinData(latest);
      showToast('复盘已保存', 'success');
      rerender(true);
      render();
    });
  };
  render();
}

function dayStatusText(status) {
  const map = {
    done: '已达标', partial: '部分完成', pending: '进行中', missed: '未达标', 'none': '未安排',
    clean: '守住', holding: '守住中', slip: '破戒', within: '未超限', over: '超限',
    rest: '休息', paused: '暂停', off: '未安排', extra: '额外记录', future: '未来', archived: '归档',
  };
  return map[status] || status;
}
function eventLabel(ev, habit) {
  if (ev.type === 'complete') return '完成';
  if (ev.type === 'progress') return `进度 +${n(ev.amount)}${unitLabel(habit)}`;
  if (ev.type === 'slip') return `${habit.quit_mode === 'abstain' ? '破戒' : '记录'} ${n(ev.amount)}${unitLabel(habit)}`;
  if (ev.type === 'kept') return '确认守住';
  if (ev.type === 'miss') return '没做到';
  return ev.type;
}

function openEventEditor(habit, date, ev, onDone) {
  const modal = new Modal('编辑记录', `
    <div class="habit-sheet" style="${vars(habit)}">
      <label class="habit-field"><span>数量</span><input class="form-input" id="ev-amount" type="number" min="0" step="0.1" value="${ev.amount}"></label>
      <label class="habit-field"><span>原因</span><select class="form-select" id="ev-reason"><option value="">不选</option>${REASONS.map((r) => `<option value="${r}" ${ev.reason === r ? 'selected' : ''}>${r}</option>`).join('')}</select></label>
      <label class="habit-field"><span>备注</span><textarea class="form-textarea" id="ev-note" maxlength="200">${escapeHtml(ev.note || '')}</textarea></label>
      <div class="form-actions"><button class="btn btn-secondary" id="ev-cancel" type="button">取消</button><button class="btn btn-primary" id="ev-save" type="button">保存</button></div>
    </div>
  `);
  modal.show();
  const body = modal.getContent();
  body.querySelector('#ev-cancel')?.addEventListener('click', () => modal.close());
  body.querySelector('#ev-save')?.addEventListener('click', () => {
    const latest = loadCheckinData();
    updateHabitEvent(latest, habit.id, date, ev.id, {
      amount: Number(body.querySelector('#ev-amount').value),
      note: body.querySelector('#ev-note').value,
      reason: body.querySelector('#ev-reason').value,
    });
    saveCheckinData(latest);
    modal.close();
    showToast('已保存', 'success');
    rerender(true);
    onDone?.();
  });
}

// ---------------- 休息日 ----------------
function openRestSheet(habit) {
  const modal = new Modal('休息日', '');
  modal.show();
  const body = modal.getContent();
  const render = () => {
    const data = loadCheckinData();
    const h = habitById(data, habit.id);
    if (!h) { modal.close(); return; }
    body.innerHTML = `
      <div class="habit-sheet" style="${vars(habit)}">
        <p class="habit-sheet-hint">固定休息日每周生效；临时休息日只跳过指定日期。休息日不计入失败，也不产生提醒。</p>
        <div class="habit-field"><span>固定休息</span><div class="habit-chip-row" id="rest-weekdays">
          ${WEEKDAY_NAMES_SHORT.map((label, i) => `<button type="button" class="habit-chip ${h.rest_weekdays.includes(i + 1) ? 'active' : ''}" data-rest-weekday="${i + 1}">${label}</button>`).join('')}
        </div></div>
        <div class="habit-field"><span>临时休息</span><div class="habit-rest-list">
          ${h.rest_dates.length ? h.rest_dates.map((d) => `<span class="habit-rest-chip">${fmtMonthDay(d)}<button type="button" data-rest-del="${d}" aria-label="移除">×</button></span>`).join('') : '<span class="habit-empty-line">暂无</span>'}
        </div></div>
        <div class="habit-field"><span>添加日期</span><div class="habit-inline-form"><input type="date" class="form-input" id="rest-date" min="${todayStr()}"><button class="btn btn-secondary btn-sm" id="rest-add" type="button">添加</button></div></div>
      </div>
    `;
    body.querySelectorAll('[data-rest-weekday]').forEach((btn) => btn.addEventListener('click', () => {
      const latest = loadCheckinData();
      const target = habitById(latest, habit.id);
      const d = Number(btn.dataset.restWeekday);
      if (target.rest_weekdays.includes(d)) target.rest_weekdays = target.rest_weekdays.filter((x) => x !== d);
      else target.rest_weekdays.push(d);
      target.rest_weekdays.sort((a, b) => a - b);
      saveCheckinData(latest);
      rerender(true);
      render();
    }));
    body.querySelectorAll('[data-rest-del]').forEach((btn) => btn.addEventListener('click', () => {
      const latest = loadCheckinData();
      removeRestDate(habitById(latest, habit.id), btn.dataset.restDel);
      saveCheckinData(latest);
      rerender(true);
      render();
    }));
    body.querySelector('#rest-add')?.addEventListener('click', () => {
      const value = body.querySelector('#rest-date').value;
      if (!value) return;
      if (value < todayStr()) { showToast('不能添加过去的临时休息日', 'error'); return; }
      const latest = loadCheckinData();
      addRestDate(habitById(latest, habit.id), value);
      saveCheckinData(latest);
      rerender(true);
      render();
    });
  };
  render();
}

// ---------------- 新建/编辑表单 ----------------
function openHabitForm(habit, onSaved) {
  const isEdit = !!habit;
  const data = loadCheckinData();
  const today = todayStr();
  const todos = loadTodos();
  const initial = habit || {
    name: '', color: HABIT_COLORS[data.habits.length % HABIT_COLORS.length].value,
    kind: 'build', track: 'completion', unit: '次', target: 1, target_scope: 'daily',
    quit_mode: 'abstain', limit: 1, limit_scope: 'daily',
    schedule: { type: 'daily', weekdays: [], weekly_count: 3, interval: 2, anchor: today },
    start_date: today, rest_weekdays: [], rest_dates: [],
    reminder_time: null, todo_id: null, generate_todo: false, note: '',
  };
  let kind = initial.kind;
  let track = initial.track;
  let quitMode = initial.quit_mode;
  let color = initial.color;
  let scheduleType = initial.schedule?.type || 'daily';
  let todoMode = initial.generate_todo ? 'generate' : (initial.todo_id ? 'link' : 'none');
  let restWeekdays = new Set(initial.rest_weekdays || []);
  let restDates = [...(initial.rest_dates || [])];

  const modal = new Modal(isEdit ? '编辑习惯' : '新建习惯', `
    <div class="habit-form" style="--habit:${color};--habit-ink:${colorInk(color)}">
      <div class="habit-form-section">
        <label class="habit-field"><span>名称</span><input class="form-input" id="hf-name" maxlength="20" value="${isEdit ? escapeHtml(habit.name) : ''}" placeholder="比如：阅读 30 分钟 / 不玩手机"></label>
        <div class="habit-field"><span>颜色</span><div class="habit-color-picker" id="hf-colors">
          ${HABIT_COLORS.map((c) => `<button type="button" class="habit-color ${c.value === color ? 'active' : ''}" data-color="${c.value}" style="--swatch:${c.value}" aria-label="${c.name}"></button>`).join('')}
        </div></div>
        <div class="habit-field"><span>类型</span><div class="seg habit-form-seg" id="hf-kind">
          <button type="button" class="seg-item ${kind === 'build' ? 'active' : ''}" data-kind="build">坚持</button>
          <button type="button" class="seg-item ${kind === 'quit' ? 'active' : ''}" data-kind="quit">戒除</button>
        </div></div>
      </div>

      <div class="habit-form-section" id="hf-build">
        <div class="habit-field"><span>记录什么</span><div class="seg habit-form-seg" id="hf-track">
          <button type="button" class="seg-item ${track === 'completion' ? 'active' : ''}" data-track="completion">完成</button>
          <button type="button" class="seg-item ${track === 'quantity' ? 'active' : ''}" data-track="quantity">数量</button>
          <button type="button" class="seg-item ${track === 'duration' ? 'active' : ''}" data-track="duration">时长</button>
        </div></div>
        <div class="habit-inline-form">
          <label class="habit-field"><span>单位</span><input class="form-input" id="hf-unit" maxlength="8" value="${escapeHtml(initial.unit || '次')}" placeholder="次 / 分钟 / 杯"></label>
          <label class="habit-field"><span>目标</span><input class="form-input" id="hf-target" type="number" min="0.1" step="0.1" value="${initial.target || 1}"></label>
        </div>
        <div class="habit-field"><span>目标周期</span><div class="seg habit-form-seg" id="hf-scope">
          <button type="button" class="seg-item ${initial.target_scope === 'daily' ? 'active' : ''}" data-scope="daily">每天</button>
          <button type="button" class="seg-item ${initial.target_scope === 'weekly' ? 'active' : ''}" data-scope="weekly">每周</button>
        </div></div>
      </div>

      <div class="habit-form-section" id="hf-quit">
        <div class="habit-field"><span>限制方式</span><div class="seg habit-form-seg" id="hf-quitmode">
          <button type="button" class="seg-item ${quitMode === 'abstain' ? 'active' : ''}" data-quit="abstain">完全戒除</button>
          <button type="button" class="seg-item ${quitMode === 'count' ? 'active' : ''}" data-quit="count">次数</button>
          <button type="button" class="seg-item ${quitMode === 'quantity' ? 'active' : ''}" data-quit="quantity">数量</button>
        </div></div>
        <div class="habit-inline-form" id="hf-quit-limit">
          <label class="habit-field"><span>单位</span><input class="form-input" id="hf-quit-unit" maxlength="8" value="${escapeHtml(initial.unit || '次')}" placeholder="次 / 杯"></label>
          <label class="habit-field"><span>上限</span><input class="form-input" id="hf-limit" type="number" min="0.1" step="0.1" value="${initial.limit || 1}"></label>
        </div>
        <div class="habit-field" id="hf-limit-scope"><span>限制周期</span><div class="seg habit-form-seg" id="hf-limitscope">
          <button type="button" class="seg-item ${initial.limit_scope === 'daily' ? 'active' : ''}" data-limitscope="daily">每天</button>
          <button type="button" class="seg-item ${initial.limit_scope === 'weekly' ? 'active' : ''}" data-limitscope="weekly">每周</button>
        </div></div>
      </div>

      <div class="habit-form-section">
        <div class="habit-field"><span>执行计划</span><div class="seg habit-form-seg" id="hf-schedule">
          <button type="button" class="seg-item ${scheduleType === 'daily' ? 'active' : ''}" data-schedule="daily">每天</button>
          <button type="button" class="seg-item ${scheduleType === 'weekdays' ? 'active' : ''}" data-schedule="weekdays">星期</button>
          <button type="button" class="seg-item ${scheduleType === 'weekly_count' ? 'active' : ''}" data-schedule="weekly_count">每周N次</button>
          <button type="button" class="seg-item ${scheduleType === 'every_n_days' ? 'active' : ''}" data-schedule="every_n_days">隔N天</button>
        </div></div>
        <div class="habit-field" id="hf-weekdays"><span>执行星期</span><div class="habit-chip-row" id="hf-weekday-chips">
          ${WEEKDAY_NAMES_SHORT.map((label, i) => `<button type="button" class="habit-chip ${(initial.schedule?.weekdays || []).includes(i + 1) ? 'active' : ''}" data-weekday="${i + 1}">${label}</button>`).join('')}
        </div></div>
        <div class="habit-field" id="hf-weekly-count"><span>每周次数</span><input class="form-input" id="hf-weekly" type="number" min="1" max="7" value="${initial.schedule?.weekly_count || 3}"></div>
        <div class="habit-inline-form" id="hf-interval">
          <label class="habit-field"><span>每隔几天</span><input class="form-input" id="hf-interval-n" type="number" min="2" max="365" value="${initial.schedule?.interval || 2}"></label>
          <label class="habit-field"><span>从哪天开始</span><input class="form-input" id="hf-anchor" type="date" max="${today}" value="${initial.schedule?.anchor || today}"></label>
        </div>
      </div>

      <div class="habit-form-section">
        <label class="habit-field"><span>提醒时间</span><input class="form-input" id="hf-reminder" type="time" value="${initial.reminder_time || ''}"></label>
        <p class="settings-hint">提醒沿用待办通知权限；暂停、休息和已归档时不会提醒。</p>
        <div class="habit-field"><span>待办联动</span><div class="seg habit-form-seg" id="hf-todomode">
          <button type="button" class="seg-item ${todoMode === 'none' ? 'active' : ''}" data-todomode="none">不联动</button>
          <button type="button" class="seg-item ${todoMode === 'generate' ? 'active' : ''}" data-todomode="generate">生成待办</button>
          <button type="button" class="seg-item ${todoMode === 'link' ? 'active' : ''}" data-todomode="link">关联待办</button>
        </div></div>
        <div class="habit-field" id="hf-todo-link"><span>选择待办</span><select class="form-select" id="hf-todo">
          <option value="">不关联</option>
          ${todos.map((t) => `<option value="${t.id}" ${initial.todo_id === t.id ? 'selected' : ''}>${escapeHtml(t.title)}</option>`).join('')}
        </select></div>
      </div>

      <div class="habit-form-section">
        <div class="habit-field"><span>固定休息</span><div class="habit-chip-row" id="hf-rest">
          ${WEEKDAY_NAMES_SHORT.map((label, i) => `<button type="button" class="habit-chip ${restWeekdays.has(i + 1) ? 'active' : ''}" data-rest="${i + 1}">${label}</button>`).join('')}
        </div></div>
        <div class="habit-field"><span>临时休息</span><div class="habit-rest-list" id="hf-rest-list">${restDates.map((d) => `<span class="habit-rest-chip">${fmtMonthDay(d)}<button type="button" data-restdel="${d}" aria-label="移除">×</button></span>`).join('') || '<span class="habit-empty-line">暂无</span>'}</div></div>
        <div class="habit-inline-form"><input type="date" class="form-input" id="hf-rest-date" min="${today}"><button class="btn btn-secondary btn-sm" id="hf-rest-add" type="button">加休息日</button></div>
        ${isEdit ? '' : `<label class="habit-field"><span>开始日期</span><input class="form-input" id="hf-start" type="date" max="${today}" value="${initial.start_date}"></label>`}
        <label class="habit-field"><span>备注</span><textarea class="form-textarea" id="hf-note" maxlength="500" placeholder="为什么做这件事（可选）">${isEdit ? escapeHtml(habit.note || '') : ''}</textarea></label>
      </div>

      <div class="form-actions">
        <button class="btn btn-secondary" id="hf-cancel" type="button">取消</button>
        <button class="btn btn-primary" id="hf-save" type="button">${isEdit ? '保存' : '创建'}</button>
      </div>
    </div>
  `);
  modal.show();
  const body = modal.getContent();
  const $ = (id) => body.querySelector(id);

  const refresh = () => {
    body.querySelector('.habit-form').style.setProperty('--habit', color);
    body.querySelector('.habit-form').style.setProperty('--habit-ink', colorInk(color));
    $('#hf-build').hidden = kind !== 'build';
    $('#hf-quit').hidden = kind !== 'quit';
    const weeklyCountBtn = body.querySelector('#hf-schedule [data-schedule="weekly_count"]');
    if (weeklyCountBtn) weeklyCountBtn.disabled = kind === 'quit';
    if (kind === 'quit' && scheduleType === 'weekly_count') {
      scheduleType = 'daily';
      body.querySelectorAll('#hf-schedule [data-schedule]').forEach((b) => b.classList.toggle('active', b.dataset.schedule === 'daily'));
    }
    $('#hf-weekdays').hidden = !['weekdays', 'weekly_count'].includes(scheduleType);
    $('#hf-weekly-count').hidden = scheduleType !== 'weekly_count';
    $('#hf-interval').hidden = scheduleType !== 'every_n_days';
    $('#hf-quit-limit').hidden = quitMode === 'abstain';
    $('#hf-limit-scope').hidden = quitMode === 'abstain';
    if (kind === 'build' && track === 'completion') { $('#hf-unit').value = '次'; $('#hf-unit').disabled = true; }
    else $('#hf-unit').disabled = false;
    if (scheduleType === 'weekly_count') {
      $('#hf-target').value = $('#hf-weekly').value || 3;
      $('#hf-target').disabled = true;
    } else if (kind === 'build' && track === 'completion') {
      $('#hf-target').value = 1;
      $('#hf-target').disabled = true;
    } else {
      $('#hf-target').disabled = false;
    }
    if (kind === 'quit' && quitMode === 'count') { $('#hf-quit-unit').value = '次'; $('#hf-quit-unit').disabled = true; }
    else $('#hf-quit-unit').disabled = false;
    $('#hf-todo-link').hidden = todoMode !== 'link';
    const scope = body.querySelector('#hf-scope .active')?.dataset.scope || 'daily';
    const canGenerate = (kind === 'build' && (track === 'completion' || scheduleType === 'weekly_count' || scope === 'daily'))
      || (kind === 'quit' && quitMode === 'abstain');
    const canLink = kind === 'build' || (kind === 'quit' && quitMode === 'abstain');
    body.querySelector('[data-todomode="generate"]').disabled = !canGenerate;
    body.querySelector('[data-todomode="link"]').disabled = !canLink;
    if ((!canGenerate && todoMode === 'generate') || (!canLink && todoMode === 'link')) {
      todoMode = 'none';
      body.querySelectorAll('#hf-todomode [data-todomode]').forEach((b) => b.classList.toggle('active', b.dataset.todomode === 'none'));
      $('#hf-todo-link').hidden = true;
    }
  };
  refresh();

  body.querySelectorAll('#hf-colors [data-color]').forEach((btn) => btn.addEventListener('click', () => {
    color = btn.dataset.color;
    body.querySelectorAll('#hf-colors [data-color]').forEach((b) => b.classList.toggle('active', b === btn));
    refresh();
  }));
  body.querySelectorAll('#hf-kind [data-kind]').forEach((btn) => btn.addEventListener('click', () => {
    kind = btn.dataset.kind;
    body.querySelectorAll('#hf-kind [data-kind]').forEach((b) => b.classList.toggle('active', b === btn));
    if (kind === 'quit' && todoMode === 'generate' && quitMode !== 'abstain') todoMode = 'none';
    refresh();
  }));
  body.querySelectorAll('#hf-track [data-track]').forEach((btn) => btn.addEventListener('click', () => {
    track = btn.dataset.track;
    body.querySelectorAll('#hf-track [data-track]').forEach((b) => b.classList.toggle('active', b === btn));
    if (track === 'quantity') $('#hf-unit').value = initial.unit === '次' ? '杯' : (initial.unit || '杯');
    if (track === 'duration') $('#hf-unit').value = '分钟';
    refresh();
  }));
  body.querySelectorAll('#hf-scope [data-scope]').forEach((btn) => btn.addEventListener('click', () => {
    body.querySelectorAll('#hf-scope [data-scope]').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  body.querySelectorAll('#hf-quitmode [data-quit]').forEach((btn) => btn.addEventListener('click', () => {
    quitMode = btn.dataset.quit;
    body.querySelectorAll('#hf-quitmode [data-quit]').forEach((b) => b.classList.toggle('active', b === btn));
    if (quitMode !== 'abstain' && todoMode === 'generate') todoMode = 'none';
    refresh();
  }));
  body.querySelectorAll('#hf-limitscope [data-limitscope]').forEach((btn) => btn.addEventListener('click', () => {
    body.querySelectorAll('#hf-limitscope [data-limitscope]').forEach((b) => b.classList.toggle('active', b === btn));
  }));
  body.querySelectorAll('#hf-schedule [data-schedule]').forEach((btn) => btn.addEventListener('click', () => {
    scheduleType = btn.dataset.schedule;
    body.querySelectorAll('#hf-schedule [data-schedule]').forEach((b) => b.classList.toggle('active', b === btn));
    if (scheduleType === 'weekdays' && !body.querySelector('#hf-weekday-chips .active')) {
      body.querySelectorAll('#hf-weekday-chips [data-weekday]').forEach((b) => {
        if ([1, 2, 3, 4, 5].includes(Number(b.dataset.weekday))) b.classList.add('active');
      });
    }
    if (scheduleType === 'weekly_count') {
      track = 'completion';
      body.querySelectorAll('#hf-track [data-track]').forEach((b) => b.classList.toggle('active', b.dataset.track === 'completion'));
      $('#hf-unit').value = '次';
      $('#hf-target').value = $('#hf-weekly').value || 3;
    } else if (track === 'completion') {
      $('#hf-target').value = 1;
    }
    refresh();
  }));
  body.querySelectorAll('#hf-weekday-chips [data-weekday]').forEach((btn) => btn.addEventListener('click', () => btn.classList.toggle('active')));
  body.querySelectorAll('#hf-rest [data-rest]').forEach((btn) => btn.addEventListener('click', () => {
    const d = Number(btn.dataset.rest);
    if (restWeekdays.has(d)) restWeekdays.delete(d); else restWeekdays.add(d);
    btn.classList.toggle('active', restWeekdays.has(d));
  }));
  const renderRestDates = () => {
    $('#hf-rest-list').innerHTML = restDates.length
      ? restDates.map((d) => `<span class="habit-rest-chip">${fmtMonthDay(d)}<button type="button" data-restdel="${d}" aria-label="移除">×</button></span>`).join('')
      : '<span class="habit-empty-line">暂无</span>';
    body.querySelectorAll('#hf-rest-list [data-restdel]').forEach((btn) => btn.addEventListener('click', () => {
      restDates = restDates.filter((d) => d !== btn.dataset.restdel);
      renderRestDates();
    }));
  };
  renderRestDates();
  body.querySelector('#hf-rest-add')?.addEventListener('click', () => {
    const value = $('#hf-rest-date').value;
    if (!value || value < today) { showToast('请选择今天或之后的日期', 'error'); return; }
    if (!restDates.includes(value)) restDates.push(value);
    restDates.sort();
    $('#hf-rest-date').value = '';
    renderRestDates();
  });
  body.querySelectorAll('#hf-todomode [data-todomode]').forEach((btn) => btn.addEventListener('click', () => {
    if (btn.disabled) return;
    todoMode = btn.dataset.todomode;
    body.querySelectorAll('#hf-todomode [data-todomode]').forEach((b) => b.classList.toggle('active', b === btn));
    refresh();
  }));
  body.querySelector('#hf-cancel')?.addEventListener('click', () => modal.close());
  body.querySelector('#hf-save')?.addEventListener('click', () => {
    const name = $('#hf-name').value.trim();
    if (!name) { showToast('请输入名称', 'error'); return; }
    const weekdays = [...body.querySelectorAll('#hf-weekday-chips .active')].map((b) => Number(b.dataset.weekday)).sort((a, b) => a - b);
    if (scheduleType === 'weekdays' && !weekdays.length) { showToast('至少选一个星期', 'error'); return; }
    if (scheduleType === 'weekly_count' && weekdays.length === 0) {
      // 默认每天都可以执行
      weekdays.push(1, 2, 3, 4, 5, 6, 7);
    }
    const schedule = {
      type: scheduleType,
      weekdays,
      weekly_count: Number($('#hf-weekly').value) || 3,
      interval: Number($('#hf-interval-n').value) || 2,
      anchor: $('#hf-anchor').value || today,
    };
    if (scheduleType === 'weekly_count') {
      track = 'completion';
      $('#hf-target').value = schedule.weekly_count;
      $('#hf-unit').value = '次';
    }
    const payload = {
      name,
      color,
      kind,
      track,
      unit: kind === 'build' ? $('#hf-unit').value.trim() : $('#hf-quit-unit').value.trim(),
      target: Number($('#hf-target').value) || 1,
      target_scope: body.querySelector('#hf-scope .active')?.dataset.scope || 'daily',
      quit_mode: quitMode,
      limit: Number($('#hf-limit').value) || 1,
      limit_scope: body.querySelector('#hf-limitscope .active')?.dataset.limitscope || 'daily',
      schedule,
      reminder_time: $('#hf-reminder').value || null,
      todo_id: todoMode === 'link' ? ($('#hf-todo').value || null) : null,
      generate_todo: todoMode === 'generate',
      rest_weekdays: [...restWeekdays].sort((a, b) => a - b),
      rest_dates: [...restDates].sort(),
      note: $('#hf-note').value.trim(),
      start_date: isEdit ? initial.start_date : ($('#hf-start').value || today),
    };
    try {
      const latest = loadCheckinData();
      if (isEdit) {
        const idx = latest.habits.findIndex((h) => h.id === habit.id);
        if (idx < 0) throw new Error('习惯不存在');
        latest.habits[idx] = updateHabit(latest.habits[idx], payload);
        saveCheckinData(latest);
        showToast('已保存', 'success');
      } else {
        latest.habits.push(createHabit(payload));
        saveCheckinData(latest);
        showToast('已创建', 'success');
      }
      modal.close();
      import('../checkin-bridge.js').then((m) => m.ensureHabitTodos()).catch(() => {});
      onSaved?.();
    } catch (err) {
      showToast('保存失败：' + (err.message || err), 'error');
    }
  });
}

// ---------------- 首页卡片 ----------------
export function renderHomeCheckinCard() {
  const el = document.getElementById('home-checkin');
  if (!el) return;
  const data = loadCheckinData();
  const today = todayStr();
  const habits = data.habits.filter((h) => !h.archived_at && isScheduled(h, today));
  if (!habits.length) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  const summary = todaySummary(data, today);
  const shown = habits.slice(0, 3);
  const rows = shown.map((h) => {
    const st = computeStats(h, data.records[h.id] || {}, today);
    const done = h.kind === 'build' && st.todayStatus === 'done';
    const meta = h.kind === 'build'
      ? progressText(h, st)
      : (st.todayStatus === 'over' || st.todayStatus === 'slip' ? '今天已记录' : '守住中');
    let quick = '';
    if (h.kind === 'build' && h.track === 'completion') {
      quick = `<button type="button" class="home-checkin-quick ${done ? 'is-done' : ''}" data-home-action="complete" data-home-id="${h.id}" aria-label="${done ? '取消' : '完成'} ${escapeHtml(h.name)}">${ICON_CHECK}</button>`;
    } else if (h.kind === 'build' || h.quit_mode !== 'abstain') {
      quick = `<button type="button" class="home-checkin-quick is-plus" data-home-action="log" data-home-id="${h.id}" aria-label="记录 ${escapeHtml(h.name)}">${ICON_PLUS}</button>`;
    } else {
      quick = `<span class="home-checkin-state">${ICON_SHIELD}</span>`;
    }
    return `<div class="mini-todo home-checkin-row">
      <span class="home-checkin-dot" style="background:${h.color}"></span>
      <button type="button" class="mini-body home-checkin-open" data-home-habit="${h.id}">
        <span class="mini-title">${escapeHtml(h.name)}</span><span class="mini-meta">${meta}</span>
      </button>
      ${quick}
    </div>`;
  }).join('');
  const more = habits.length - shown.length;
  el.innerHTML = `
    <div class="section-head"><h3 class="section-title">习惯</h3><button class="mini-more" id="go-checkin" type="button">全部 ›</button></div>
    <div class="home-checkin-summary">坚持 ${summary.buildMet}/${summary.buildTotal} · 戒除 ${summary.quitHolding} 项守住中</div>
    ${rows}
    ${more > 0 ? `<button class="mini-more" id="more-habits" type="button">还有 ${more} 项 ›</button>` : ''}
  `;
  el.querySelector('#go-checkin')?.addEventListener('click', () => switchTab('checkin'));
  el.querySelector('#more-habits')?.addEventListener('click', () => switchTab('checkin'));
  el.querySelectorAll('[data-home-habit]').forEach((btn) => btn.addEventListener('click', () => {
    switchTab('checkin');
    openHabitDetail(btn.dataset.homeHabit);
  }));
  el.querySelectorAll('[data-home-action]').forEach((btn) => btn.addEventListener('click', () => {
    const latest = loadCheckinData();
    const habit = habitById(latest, btn.dataset.homeId);
    if (!habit) return;
    if (btn.dataset.homeAction === 'log') {
      openLogSheet(habit, today, () => renderHomeCheckinCard());
      return;
    }
    const prev = beforeLongest(habit, latest);
    toggleComplete(latest, habit.id, today, today);
    saveCheckinData(latest);
    import('../checkin-bridge.js').then((m) => m.syncTodosFromHabit(habit.id, today)).catch(() => {});
    renderHomeCheckinCard();
  }));
}