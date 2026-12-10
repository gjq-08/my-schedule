// pages/checkin.js - 打卡：列表、详情、月历、表单与首页速览
// 数据只写 localStorage 的 checkins 键，纳入现有备份。
import {
  CHECKIN_KEY, HABIT_COLORS, normalizeCheckinData,
  todayStr, isScheduled, formatSchedule, computeStats, streakText, streakLabel,
  hasRecord, toggleRecord, monthCells, nextScheduledDate, createTheme, updateTheme,
  colorInk, sectionProgressLine, sectionSlipLine, detailLine, footerLine, dayOffLine,
  fmtMonthDay, getCheckinSummary, parseDateStr, monthLabel, isDateStr,
  milestoneLine, addDays, failWord, rateLabel, totalLabel,
} from '../checkin-core.js';
import { WEEKDAY_NAMES_SHORT } from '../config.js';
import { escapeHtml, showToast, showConfirm, Modal } from '../ui.js';
import { ICON_PLUS, ICON_EDIT, ICON_TRASH, ICON_BACK, ICON_CHECK, ICON_X, ICON_CHEVRON } from '../icons.js';
import { MASCOT_PEEK } from '../mascot.js';
import { switchTab } from '../app.js';

let detailId = null;
let calYear = null;
let calMonth = null;

export function loadCheckinData() {
  try {
    return normalizeCheckinData(JSON.parse(localStorage.getItem(CHECKIN_KEY)));
  } catch {
    return normalizeCheckinData(null);
  }
}

export function saveCheckinData(data) {
  localStorage.setItem(CHECKIN_KEY, JSON.stringify(data));
  window.dispatchEvent(new CustomEvent('schedule:data-changed', { detail: { source: 'checkins' } }));
}

export function resetCheckinView() {
  detailId = null;
  calYear = null;
  calMonth = null;
}

export function getCheckinSummaryForSettings() {
  return getCheckinSummary(loadCheckinData());
}

const habitVars = (theme) => `--habit:${theme.color};--habit-ink:${colorInk(theme.color)}`;

function themeStats(data, theme, today) {
  return computeStats(theme, data.records[theme.id] || [], today);
}

function rerender(keepScroll = true) {
  const container = document.getElementById('page-content');
  if (!container) return;
  const top = keepScroll ? container.scrollTop : 0;
  renderCheckinPage(container);
  container.scrollTop = top;
}

export function renderCheckinPage(container) {
  if (!container) return;
  const data = loadCheckinData();
  const theme = detailId ? data.themes.find((t) => t.id === detailId) : null;
  if (detailId && !theme) detailId = null;
  if (theme) {
    renderDetail(container, theme, data);
    return;
  }
  renderList(container, data);
}

// ---------- 列表 ----------
function renderList(container, data) {
  const today = todayStr();
  const active = data.themes.filter((t) => !t.archived_at);
  const archived = data.themes.filter((t) => t.archived_at);
  const scheduled = active.filter((t) => today >= t.start_date && isScheduled(t, today));
  const success = scheduled.filter((t) => t.record_mode === 'success');
  const slip = scheduled.filter((t) => t.record_mode === 'slip');
  const successDone = success.filter((t) => hasRecord(data, t.id, today)).length;
  const slipToday = slip.filter((t) => hasRecord(data, t.id, today)).length;

  const slipAllQuit = slip.length > 0 && slip.every((t) => t.kind === 'quit');
  const slipAllBuild = slip.length > 0 && slip.every((t) => t.kind === 'build');
  let meta = '还没有主题';
  if (active.length) {
    if (!scheduled.length) {
      meta = '今天没有安排';
    } else if (success.length && slip.length) {
      const slipPart = slipAllQuit
        ? (slipToday ? `${slipToday} 项破功` : `守住 ${slip.length} 项`)
        : slipAllBuild
          ? (slipToday ? `${slipToday} 项没做到` : `${slip.length} 项没漏`)
          : `另 ${slip.length} 项`;
      meta = `完成 ${successDone}/${success.length} · ${slipPart}`;
    } else if (success.length) {
      meta = `今天 ${successDone}/${success.length} 已完成`;
    } else if (slipAllQuit) {
      meta = slipToday ? `今天 ${slipToday} 项破功` : `守住中 ${slip.length} 项`;
    } else if (slipAllBuild) {
      meta = slipToday ? `今天 ${slipToday} 项没做到` : `${slip.length} 项没漏`;
    } else {
      meta = `${slip.length} 项记录`;
    }
  }

  let body = '';
  if (!active.length) {
    body = `
      <div class="todo-empty">
        ${MASCOT_PEEK}
        <div class="empty-text">${archived.length ? '没有进行中的主题' : '还没有打卡主题'}</div>
        <div class="empty-subtext">${archived.length ? '已归档的主题在下方，可以恢复。' : '先建一个，比如每天背 10 个单词、睡前不碰手机。'}</div>
        <button class="btn btn-primary btn-sm" id="empty-add-checkin" type="button">新建主题</button>
      </div>
    `;
  } else if (!scheduled.length) {
    const next = nextScheduledDate(active, addDays(today, 1), 14);
    body = `
      <div class="checkin-dayoff">
        <div class="checkin-dayoff-title">${dayOffLine(`${today}:off`)}</div>
        <div class="checkin-dayoff-sub">${next
          ? `下一次是 ${fmtMonthDay(next.date)}：${next.themes.map((t) => escapeHtml(t.name)).join('、')}`
          : '所有主题都已归档。'}</div>
      </div>
    `;
  } else {
    if (success.length) body += renderSuccessSection(data, success, successDone, today);
    if (slip.length) body += renderSlipSection(data, slip, slipToday, today);
  }

  if (archived.length) body += renderArchived(archived);

  container.innerHTML = `
    <div class="page-header">
      <div class="page-heading">
        <h2 class="page-title">打卡</h2>
        <span class="page-meta">${meta}</span>
      </div>
      <div class="page-header-actions">
        <button class="btn btn-primary btn-sm" id="add-checkin-btn" type="button">${ICON_PLUS}<span>新建</span></button>
      </div>
    </div>
    <div class="checkin-page">${body}</div>
  `;

  bindListEvents(container);
}

function renderSuccessSection(data, themes, done, today) {
  const total = themes.length;
  const single = total === 1 ? themeStats(data, themes[0], today) : null;
  const milestone = single ? milestoneLine(single.current) : '';
  const line = sectionProgressLine({
    done,
    total,
    milestone,
    seed: `${today}:list:success`,
  });
  const percent = total ? Math.round((done / total) * 100) : 0;

  return `
    <section class="checkin-section">
      <div class="section-head">
        <h3 class="section-title">今天要完成</h3>
        <span class="section-sub">${done}/${total}</span>
      </div>
      <div class="checkin-progress">
        <div class="checkin-progress-bar"><div class="checkin-progress-fill" style="width:${percent}%"></div></div>
        <span class="checkin-progress-text">${percent}%</span>
      </div>
      <p class="checkin-line">${line}</p>
      <div class="checkin-list">${themes.map((t) => renderSuccessRow(data, t, today)).join('')}</div>
    </section>
  `;
}

function renderSuccessRow(data, theme, today) {
  const done = hasRecord(data, theme.id, today);
  const stats = themeStats(data, theme, today);
  const streak = stats.current > 0 ? streakText(theme, stats.current) : '今天开始';
  const verb = theme.kind === 'quit' ? '守住' : '完成';
  return `
    <div class="checkin-row" style="${habitVars(theme)}">
      <button type="button" class="checkin-check ${done ? 'is-done' : ''}" data-check="${theme.id}"
        aria-pressed="${done}" aria-label="${done ? '取消' : verb} ${escapeHtml(theme.name)}">
        <span class="checkin-check-ui">${ICON_CHECK}</span>
      </button>
      <button type="button" class="checkin-main" data-open="${theme.id}">
        <span class="checkin-title">${escapeHtml(theme.name)}</span>
        <span class="checkin-meta">${formatSchedule(theme)} · 已坚持 ${stats.daysSinceStart} 天</span>
      </button>
      <span class="checkin-streak">${escapeHtml(streak)}</span>
    </div>
  `;
}

function renderSlipSection(data, themes, slipped, today) {
  const single = themes.length === 1 ? themeStats(data, themes[0], today) : null;
  const milestone = single ? milestoneLine(single.current) : '';
  const line = sectionSlipLine({
    slipped,
    total: themes.length,
    milestone,
    seed: `${today}:list:slip`,
  });
  const allQuit = themes.every((t) => t.kind === 'quit');
  const allBuild = themes.every((t) => t.kind === 'build');
  const title = allQuit ? '今天要守住' : allBuild ? '今天别漏' : '今天要留意';
  const sub = slipped
    ? `${slipped} 项${allQuit ? '破功' : allBuild ? '没做到' : '有记录'}`
    : `${themes.length} 项`;
  return `
    <section class="checkin-section">
      <div class="section-head">
        <h3 class="section-title">${title}</h3>
        <span class="section-sub">${sub}</span>
      </div>
      <p class="checkin-line">${line}</p>
      <div class="checkin-list">${themes.map((t) => renderSlipRow(data, t, today)).join('')}</div>
    </section>
  `;
}

function renderSlipRow(data, theme, today) {
  const slipped = hasRecord(data, theme.id, today);
  const stats = themeStats(data, theme, today);
  const action = failWord(theme);
  return `
    <div class="checkin-row ${slipped ? 'is-slipped' : ''}" style="${habitVars(theme)}">
      <span class="checkin-mark ${slipped ? 'is-slip' : ''}" aria-hidden="true">${slipped ? ICON_X : ICON_CHECK}</span>
      <button type="button" class="checkin-main" data-open="${theme.id}">
        <span class="checkin-title">${escapeHtml(theme.name)}</span>
        <span class="checkin-meta">${formatSchedule(theme)} · 已坚持 ${stats.daysSinceStart} 天</span>
      </button>
      <div class="checkin-side">
        <span class="checkin-streak ${slipped ? 'is-slip' : ''}">${slipped ? `今天${action}` : escapeHtml(streakText(theme, stats.current))}</span>
        <button type="button" class="checkin-slip-btn ${slipped ? 'is-undo' : ''}" data-slip="${theme.id}"
          aria-label="${slipped ? `撤销今天${action}` : `记录今天${action}`}">${slipped ? '撤销' : action}</button>
      </div>
    </div>
  `;
}

function renderArchived(themes) {
  return `
    <details class="checkin-archived">
      <summary>已归档 ${themes.length} 个</summary>
      <div class="checkin-archived-list">
        ${themes.map((t) => `
          <button type="button" class="checkin-archived-row" data-open="${t.id}">
            <span class="checkin-archived-dot" style="background:${t.color}"></span>
            <span class="checkin-archived-name">${escapeHtml(t.name)}</span>
            <span class="checkin-archived-meta">${formatSchedule(t)}</span>
            <span class="checkin-archived-chevron">${ICON_CHEVRON}</span>
          </button>
        `).join('')}
      </div>
    </details>
  `;
}

function bindListEvents(container) {
  container.querySelector('#add-checkin-btn')?.addEventListener('click', () => openCheckinForm(null, () => rerender(false)));
  container.querySelector('#empty-add-checkin')?.addEventListener('click', () => openCheckinForm(null, () => rerender(false)));

  container.querySelectorAll('[data-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      detailId = btn.dataset.open;
      calYear = null;
      calMonth = null;
      rerender(false);
    });
  });

  container.querySelectorAll('[data-check]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const data = loadCheckinData();
      const today = todayStr();
      const res = toggleRecord(data, btn.dataset.check, today, today);
      if (!res) return;
      saveCheckinData(data);
      rerender(true);
    });
  });

  container.querySelectorAll('[data-slip]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.slip;
      const data = loadCheckinData();
      const theme = data.themes.find((t) => t.id === id);
      if (!theme) return;
      const today = todayStr();
      const slipped = hasRecord(data, id, today);
      const doToggle = () => {
        const latest = loadCheckinData();
        const res = toggleRecord(latest, id, today, today);
        if (!res) return;
        saveCheckinData(latest);
        rerender(true);
        if (slipped) showToast('撤销了。', 'info');
        else showToast(theme.kind === 'quit' ? '记下了，明天重新开始。' : '记下了，明天补上。', 'info');
      };
      if (slipped) {
        doToggle();
        return;
      }
      showConfirm(`记录今天${failWord(theme)}？连续会归零，明天重新开始。`, doToggle);
    });
  });
}

// ---------- 详情 ----------
function renderDetail(container, theme, data) {
  const today = todayStr();
  const stats = themeStats(data, theme, today);
  const archived = !!theme.archived_at;
  const now = parseDateStr(today);
  if (calYear == null || calMonth == null) {
    calYear = now.getFullYear();
    calMonth = now.getMonth();
  }
  const maxYear = now.getFullYear();
  const maxMonth = now.getMonth();
  const canNext = calYear < maxYear || (calYear === maxYear && calMonth < maxMonth);
  const cells = monthCells(calYear, calMonth, today);
  const unit = theme.frequency === 'weekly' ? '次' : '天';
  const ratio = stats.ratio == null ? '—' : `${Math.round(stats.ratio * 100)}%`;
  const totalValue = theme.record_mode === 'success' ? `${stats.total} ${unit}` : `${stats.total} 次`;
  const statsHtml = [
    statCell('已坚持', `${stats.daysSinceStart} 天`),
    statCell('最长连续', `${stats.longest} ${unit}`),
    statCell(totalLabel(theme), totalValue),
    statCell(rateLabel(theme), ratio),
  ].join('');

  container.innerHTML = `
    <div class="page-header checkin-detail-head">
      <div class="page-heading">
        <button type="button" class="checkin-back" id="checkin-back" aria-label="返回打卡列表">${ICON_BACK}</button>
        <div class="checkin-title-wrap">
          <h2 class="page-title">${escapeHtml(theme.name)}</h2>
          <span class="page-meta">${formatSchedule(theme)} · 已坚持 ${stats.daysSinceStart} 天${archived ? ' · 已归档' : ''}</span>
        </div>
      </div>
      ${archived ? '' : `<div class="page-header-actions">
        <button class="btn btn-secondary btn-sm" id="checkin-edit" type="button">${ICON_EDIT}<span>编辑</span></button>
      </div>`}
    </div>

    <div class="checkin-detail" style="${habitVars(theme)}">
      <div class="checkin-hero">
        <div class="checkin-hero-num">${stats.current}</div>
        <div class="checkin-hero-label">${streakLabel(theme, stats.current)}</div>
        <div class="checkin-hero-line">${detailLine(theme, stats)}</div>
      </div>

      <div class="checkin-stats">${statsHtml}</div>
      ${theme.record_mode === 'slip' ? `<p class="checkin-last">上次${failWord(theme)}：${stats.lastRecord ? fmtMonthDay(stats.lastRecord) : '从未'}</p>` : ''}

      <div class="checkin-cal">
        <div class="checkin-cal-head">
          <button type="button" class="checkin-cal-btn" id="cal-prev" aria-label="上个月">‹</button>
          <span class="checkin-cal-title">${monthLabel(calYear, calMonth)}</span>
          <button type="button" class="checkin-cal-btn" id="cal-next" aria-label="下个月" ${canNext ? '' : 'disabled'}>›</button>
        </div>
        <div class="checkin-cal-week">${WEEKDAY_NAMES_SHORT.map((d) => `<span>${d}</span>`).join('')}</div>
        <div class="checkin-cal-grid">${cells.map((cell) => calendarCell(cell, theme, data, archived)).join('')}</div>
        <div class="checkin-legend">
          ${theme.record_mode === 'success'
            ? `<span><i class="lg-recorded"></i>${theme.kind === 'quit' ? '已守住' : '已打卡'}</span><span><i class="lg-plan"></i>计划日</span>`
            : `<span><i class="lg-plan"></i>计划日（视为${theme.kind === 'quit' ? '守住' : '完成'}）</span><span><i class="lg-slip"></i>${failWord(theme)}</span>`}
          <span><i class="lg-today"></i>今天</span>
        </div>
        <p class="checkin-cal-hint">${archived
          ? '已归档，只能查看，不能修改。'
          : theme.record_mode === 'success'
            ? '点击计划日可以补记或取消。'
            : theme.kind === 'quit'
              ? '只有点过「破功」的日子才算失败；没点过的计划日视为守住。'
              : '只有点过「没做到」的日子才算漏做；没点过的计划日视为完成。'}</p>
      </div>

      <p class="checkin-footer-line">${footerLine(theme)}</p>
      <div class="checkin-actions">
        ${archived
          ? `<button class="btn btn-secondary" id="checkin-restore" type="button">恢复</button>`
          : `<button class="btn btn-secondary" id="checkin-archive" type="button">归档</button>`}
        <button class="btn btn-danger" id="checkin-delete" type="button">${ICON_TRASH}<span>删除</span></button>
      </div>
    </div>
  `;

  bindDetailEvents(container, theme);
}

function statCell(label, value) {
  return `<div class="checkin-stat"><span class="checkin-stat-num">${value}</span><span class="checkin-stat-label">${label}</span></div>`;
}

function calendarCell(cell, theme, data, archived) {
  if (!cell) return '<span class="checkin-cal-cell is-empty"></span>';
  const scheduled = isScheduled(theme, cell.date) && cell.date >= theme.start_date;
  const recorded = hasRecord(data, theme.id, cell.date);
  const clickable = !archived && scheduled && !cell.future;
  const classes = ['checkin-cal-cell'];
  if (cell.future) classes.push('is-future');
  if (cell.isToday) classes.push('is-today');
  if (scheduled) classes.push('is-scheduled');
  if (recorded) classes.push(theme.record_mode === 'success' ? 'is-recorded' : 'is-slip');
  const status = recorded
    ? (theme.record_mode === 'success' ? (theme.kind === 'quit' ? '已守住' : '已打卡') : `已记录${failWord(theme)}`)
    : scheduled ? '计划日' : '未安排';
  return `<button type="button" class="${classes.join(' ')}" data-date="${cell.date}"
    ${clickable ? '' : 'disabled'} aria-label="${fmtMonthDay(cell.date)}，${status}">${cell.day}</button>`;
}

function bindDetailEvents(container, theme) {
  container.querySelector('#checkin-back')?.addEventListener('click', () => {
    detailId = null;
    rerender(false);
  });

  container.querySelector('#checkin-edit')?.addEventListener('click', () => {
    openCheckinForm(theme, () => rerender(true));
  });

  container.querySelector('#cal-prev')?.addEventListener('click', () => {
    calMonth -= 1;
    if (calMonth < 0) { calMonth = 11; calYear -= 1; }
    rerender(true);
  });

  container.querySelector('#cal-next')?.addEventListener('click', () => {
    const now = parseDateStr(todayStr());
    if (calYear === now.getFullYear() && calMonth === now.getMonth()) return;
    calMonth += 1;
    if (calMonth > 11) { calMonth = 0; calYear += 1; }
    rerender(true);
  });

  container.querySelectorAll('.checkin-cal-cell[data-date]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const date = btn.dataset.date;
      const latest = loadCheckinData();
      const current = latest.themes.find((t) => t.id === theme.id);
      if (!current) return;
      const res = toggleRecord(latest, theme.id, date, todayStr());
      if (!res) return;
      saveCheckinData(latest);
      rerender(true);
      if (current.record_mode === 'success') {
        showToast(res.added ? `已补记 ${fmtMonthDay(date)}。` : `已取消 ${fmtMonthDay(date)}。`, 'info');
      } else {
        const word = failWord(current);
        showToast(res.added ? `已记录 ${fmtMonthDay(date)} ${word}。` : `已撤销 ${fmtMonthDay(date)} ${word}。`, 'info');
      }
    });
  });

  container.querySelector('#checkin-archive')?.addEventListener('click', () => {
    showConfirm('归档后不再出现在今日打卡，历史记录会保留。', () => {
      const latest = loadCheckinData();
      const target = latest.themes.find((t) => t.id === theme.id);
      if (!target) return;
      target.archived_at = todayStr();
      saveCheckinData(latest);
      detailId = null;
      rerender(false);
      showToast('已归档', 'success');
    });
  });

  container.querySelector('#checkin-restore')?.addEventListener('click', () => {
    const latest = loadCheckinData();
    const target = latest.themes.find((t) => t.id === theme.id);
    if (!target) return;
    target.archived_at = null;
    saveCheckinData(latest);
    rerender(true);
    showToast('已恢复', 'success');
  });

  container.querySelector('#checkin-delete')?.addEventListener('click', () => {
    const latest = loadCheckinData();
    const target = latest.themes.find((t) => t.id === theme.id);
    if (!target) return;
    const count = (latest.records[target.id] || []).length;
    showConfirm(`删除后，这个主题和 ${count} 条记录都会消失，且不能恢复。想保留历史可以改用归档。`, () => {
      const data = loadCheckinData();
      data.themes = data.themes.filter((t) => t.id !== theme.id);
      delete data.records[theme.id];
      saveCheckinData(data);
      detailId = null;
      rerender(false);
      showToast('已删除', 'success');
    });
  });
}

// ---------- 表单 ----------
function openCheckinForm(theme, onSaved) {
  const isEdit = !!theme;
  const data = loadCheckinData();
  const today = todayStr();
  const initial = theme || {
    name: '', color: HABIT_COLORS[data.themes.length % HABIT_COLORS.length].value,
    kind: 'build', record_mode: 'success', frequency: 'daily',
    weekdays: [1, 2, 3, 4, 5], start_date: today,
  };
  let color = initial.color;
  let kind = initial.kind;
  let mode = initial.record_mode;
  let frequency = initial.frequency;
  let weekdays = new Set(initial.weekdays);
  let modeTouched = isEdit;

  const weekdayButtons = () => WEEKDAY_NAMES_SHORT.map((label, i) => `
    <button type="button" class="checkin-weekday ${weekdays.has(i + 1) ? 'is-selected' : ''}" data-weekday="${i + 1}">${label}</button>
  `).join('');

  const colorButtons = () => HABIT_COLORS.map((c) => `
    <button type="button" class="checkin-color ${c.value === color ? 'is-selected' : ''}" data-color="${c.value}"
      style="--swatch:${c.value}" aria-label="${c.name}"></button>
  `).join('');

  const modal = new Modal(isEdit ? '编辑打卡主题' : '新建打卡主题', `
    <div class="form-group">
      <label class="form-label" for="ck-name">名称</label>
      <input class="form-input" id="ck-name" maxlength="20" value="${isEdit ? escapeHtml(theme.name) : ''}" placeholder="比如：背单词 / 不玩手机">
    </div>
    <div class="form-group">
      <label class="form-label">颜色</label>
      <div class="checkin-color-picker" id="ck-colors">${colorButtons()}</div>
    </div>
    <div class="form-group">
      <label class="form-label">类型</label>
      <div class="seg checkin-seg" id="ck-kind">
        <button type="button" class="seg-item ${kind === 'build' ? 'active' : ''}" data-kind="build">养成</button>
        <button type="button" class="seg-item ${kind === 'quit' ? 'active' : ''}" data-kind="quit">戒除</button>
      </div>
      <p class="settings-hint">养成是想坚持的事；戒除是想戒掉的事。</p>
    </div>
    <div class="form-group">
      <label class="form-label">记录方式</label>
      <div class="checkin-mode-cards" id="ck-modes">
        <button type="button" class="checkin-mode-card ${mode === 'success' ? 'is-selected' : ''}" data-mode="success" ${isEdit ? 'disabled' : ''}>
          <span class="checkin-mode-title">坚持时记录</span>
          <span class="checkin-mode-desc">做到后点一下。没点算没完成。</span>
        </button>
        <button type="button" class="checkin-mode-card ${mode === 'slip' ? 'is-selected' : ''}" data-mode="slip" ${isEdit ? 'disabled' : ''}>
          <span class="checkin-mode-title">破功时记录</span>
          <span class="checkin-mode-desc">只在没做到时点一下。没点算守住。</span>
        </button>
      </div>
      <p class="settings-hint">${isEdit ? '记录方式创建后不能修改。' : '创建后不能改；想换方式就新建一个主题。'}</p>
    </div>
    <div class="form-group">
      <label class="form-label">重复</label>
      <div class="seg checkin-seg" id="ck-frequency">
        <button type="button" class="seg-item ${frequency === 'daily' ? 'active' : ''}" data-frequency="daily">每天</button>
        <button type="button" class="seg-item ${frequency === 'weekly' ? 'active' : ''}" data-frequency="weekly">指定星期</button>
      </div>
      <div class="checkin-weekdays" id="ck-weekdays" ${frequency === 'weekly' ? '' : 'hidden'}>
        ${weekdayButtons()}
      </div>
    </div>
    ${isEdit ? '' : `
      <div class="form-group">
        <label class="form-label" for="ck-start">开始日期</label>
        <input class="form-input" type="date" id="ck-start" max="${today}" value="${initial.start_date}">
      </div>
    `}
    ${isEdit ? '<p class="settings-hint">修改重复规则会重新计算历史连续和完成率。</p>' : ''}
    <div class="form-actions">
      <button class="btn btn-secondary" id="ck-cancel" type="button">取消</button>
      <button class="btn btn-primary" id="ck-save" type="button">${isEdit ? '保存' : '创建'}</button>
    </div>
  `);
  modal.show();
  const body = modal.getContent();
  body.querySelector('#ck-name')?.focus();

  const syncModes = () => {
    body.querySelectorAll('#ck-modes .checkin-mode-card').forEach((btn) => {
      btn.classList.toggle('is-selected', btn.dataset.mode === mode);
      const desc = btn.querySelector('.checkin-mode-desc');
      if (!desc) return;
      if (btn.dataset.mode === 'success') {
        desc.textContent = kind === 'quit' ? '做到后点一下。没点算没守住。' : '做到后点一下。没点算没完成。';
      } else {
        desc.textContent = kind === 'quit' ? '只在没做到时点一下。没点算守住。' : '只在没做到时点一下。没点算完成。';
      }
    });
  };
  syncModes();

  body.querySelectorAll('#ck-colors [data-color]').forEach((btn) => {
    btn.addEventListener('click', () => {
      color = btn.dataset.color;
      body.querySelectorAll('#ck-colors [data-color]').forEach((b) => b.classList.toggle('is-selected', b === btn));
    });
  });

  body.querySelectorAll('#ck-kind [data-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      kind = btn.dataset.kind;
      body.querySelectorAll('#ck-kind [data-kind]').forEach((b) => b.classList.toggle('active', b === btn));
      if (!isEdit && !modeTouched) {
        mode = kind === 'quit' ? 'slip' : 'success';
      }
      syncModes();
    });
  });

  body.querySelectorAll('#ck-modes [data-mode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (isEdit) return;
      mode = btn.dataset.mode;
      modeTouched = true;
      syncModes();
    });
  });

  body.querySelectorAll('#ck-frequency [data-frequency]').forEach((btn) => {
    btn.addEventListener('click', () => {
      frequency = btn.dataset.frequency;
      body.querySelectorAll('#ck-frequency [data-frequency]').forEach((b) => b.classList.toggle('active', b === btn));
      const holder = body.querySelector('#ck-weekdays');
      if (holder) holder.hidden = frequency !== 'weekly';
      if (frequency === 'weekly' && weekdays.size === 0) {
        [1, 2, 3, 4, 5].forEach((d) => weekdays.add(d));
        body.querySelectorAll('#ck-weekdays [data-weekday]').forEach((b) => {
          b.classList.toggle('is-selected', weekdays.has(Number(b.dataset.weekday)));
        });
      }
    });
  });

  body.querySelectorAll('#ck-weekdays [data-weekday]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const day = Number(btn.dataset.weekday);
      if (weekdays.has(day)) weekdays.delete(day);
      else weekdays.add(day);
      btn.classList.toggle('is-selected', weekdays.has(day));
    });
  });

  body.querySelector('#ck-cancel')?.addEventListener('click', () => modal.close());
  body.querySelector('#ck-save')?.addEventListener('click', () => {
    const name = body.querySelector('#ck-name').value.trim();
    if (!name) { showToast('请输入名称', 'error'); return; }
    if (frequency === 'weekly' && weekdays.size === 0) { showToast('至少选一个星期', 'error'); return; }
    const startInput = body.querySelector('#ck-start');
    const startDate = startInput ? startInput.value : theme.start_date;
    if (!isDateStr(startDate) || startDate > today) { showToast('开始日期不能晚于今天', 'error'); return; }

    try {
      if (isEdit) {
        const latest = loadCheckinData();
        const idx = latest.themes.findIndex((t) => t.id === theme.id);
        if (idx < 0) throw new Error('主题不存在');
        latest.themes[idx] = updateTheme(latest.themes[idx], {
          name, color, kind, frequency,
          weekdays: [...weekdays].sort((a, b) => a - b),
        });
        saveCheckinData(latest);
        showToast('已保存', 'success');
      } else {
        const latest = loadCheckinData();
        const created = createTheme({
          name, color, kind, record_mode: mode, frequency,
          weekdays: [...weekdays].sort((a, b) => a - b),
          start_date: startDate,
        });
        latest.themes.push(created);
        saveCheckinData(latest);
        showToast('已创建', 'success');
      }
      modal.close();
      onSaved?.();
    } catch (err) {
      showToast(err.code === 'record_mode_locked' ? '记录方式不能修改' : '保存失败：' + (err.message || err), 'error');
    }
  });
}

// ---------- 首页卡片 ----------
export function renderHomeCheckinCard() {
  const el = document.getElementById('home-checkin');
  if (!el) return;
  const data = loadCheckinData();
  const today = todayStr();
  const scheduled = data.themes.filter((t) => !t.archived_at && today >= t.start_date && isScheduled(t, today));
  if (!scheduled.length) {
    el.hidden = true;
    el.innerHTML = '';
    return;
  }
  el.hidden = false;

  const success = scheduled.filter((t) => t.record_mode === 'success');
  const slip = scheduled.filter((t) => t.record_mode === 'slip');
  const pending = success.filter((t) => !hasRecord(data, t.id, today));
  const done = success.filter((t) => hasRecord(data, t.id, today));
  const doneCount = done.length;
  const slipToday = slip.filter((t) => hasRecord(data, t.id, today)).length;

  let head = `<div class="section-head"><h3 class="section-title">打卡</h3><button class="mini-more" id="go-checkin" type="button">全部 ›</button></div>`;
  if (success.length) {
    const percent = Math.round((doneCount / success.length) * 100);
    head += `<div class="todo-progress-container">
      <div class="todo-progress-bar"><div class="todo-progress-fill" style="width:${percent}%"></div></div>
      <div class="todo-progress-text">${doneCount}/${success.length}</div>
    </div>`;
  } else {
    const allQuit = slip.every((t) => t.kind === 'quit');
    const allBuild = slip.every((t) => t.kind === 'build');
    const status = slipToday
      ? `今天 ${slipToday} 项${allQuit ? '破功' : allBuild ? '没做到' : '有记录'}`
      : allQuit ? `守住中 ${slip.length} 项` : allBuild ? `${slip.length} 项没漏` : `${slip.length} 项`;
    head += `<div class="home-checkin-status">${status}</div>`;
  }

  const rows = [];
  for (const t of pending.slice(0, 3)) rows.push(homeSuccessRow(data, t, today, false));
  for (const t of slip) {
    if (rows.length >= 3) break;
    rows.push(homeSlipRow(data, t, today));
  }
  for (const t of done) {
    if (rows.length >= 3) break;
    rows.push(homeSuccessRow(data, t, today, true));
  }

  const shownPending = Math.min(pending.length, 3);
  const shownSlip = Math.min(slip.length, 3 - shownPending);
  const shownDone = Math.min(done.length, 3 - shownPending - shownSlip);
  const shown = shownPending + shownSlip + shownDone;
  const total = pending.length + slip.length + done.length;
  const more = total - shown;

  el.innerHTML = head + rows.join('') + (more > 0 ? `<button class="mini-more" id="more-checkin" type="button">还有 ${more} 项 ›</button>` : '');

  el.querySelector('#go-checkin')?.addEventListener('click', () => switchTab('checkin'));
  el.querySelector('#more-checkin')?.addEventListener('click', () => switchTab('checkin'));
  el.querySelectorAll('.home-checkin-open').forEach((btn) => {
    btn.addEventListener('click', () => switchTab('checkin'));
  });
  el.querySelectorAll('.home-checkin-check input').forEach((cb) => {
    cb.addEventListener('change', () => {
      const latest = loadCheckinData();
      const res = toggleRecord(latest, cb.dataset.id, today, today);
      if (!res) return;
      saveCheckinData(latest);
      renderHomeCheckinCard();
    });
  });
}

function homeSuccessRow(data, theme, today, done = false) {
  const stats = themeStats(data, theme, today);
  const verb = theme.kind === 'quit' ? '守住' : '完成';
  return `
    <div class="mini-todo home-checkin-row ${done ? 'is-done' : ''}" style="${habitVars(theme)}">
      <label class="todo-check mini-check home-checkin-check">
        <input type="checkbox" data-id="${theme.id}" ${done ? 'checked' : ''} aria-label="${done ? '取消' : verb} ${escapeHtml(theme.name)}">
        <span class="check-ui"></span>
      </label>
      <button type="button" class="mini-body home-checkin-open">
        <span class="mini-title">${escapeHtml(theme.name)}</span>
        <span class="mini-meta">${escapeHtml(streakText(theme, stats.current))}</span>
      </button>
    </div>
  `;
}

function homeSlipRow(data, theme, today) {
  const stats = themeStats(data, theme, today);
  const slipped = hasRecord(data, theme.id, today);
  return `
    <div class="mini-todo home-checkin-row" style="${habitVars(theme)}">
      <span class="home-checkin-hold" aria-hidden="true">${slipped ? ICON_X : ICON_CHECK}</span>
      <button type="button" class="mini-body home-checkin-open">
        <span class="mini-title">${escapeHtml(theme.name)}</span>
        <span class="mini-meta">${slipped ? `今天${failWord(theme)}` : escapeHtml(streakText(theme, stats.current))}</span>
      </button>
    </div>
  `;
}