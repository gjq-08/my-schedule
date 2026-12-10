// checkin-core.js - 习惯打卡纯逻辑 v2
// 数据、迁移、计划、统计、月历/热力图、成就、复盘原因、文案。
// 不碰 DOM 与 localStorage，便于 Node 直接测试。
import { WEEKDAY_NAMES_SHORT } from './config.js';

export const CHECKIN_KEY = 'checkins';
export const CHECKIN_VERSION = 2;
export const KINDS = ['build', 'quit'];
export const BUILD_TRACKS = ['completion', 'quantity', 'duration'];
export const QUIT_MODES = ['abstain', 'count', 'quantity'];
export const SCHEDULE_TYPES = ['daily', 'weekdays', 'weekly_count', 'every_n_days'];
export const REASONS = ['忘记', '太累', '时间安排不合理', '压力', '无聊', '情绪影响', '其他'];
export const MILESTONES = [1, 3, 7, 14, 30, 60, 100, 365];

export const HABIT_COLORS = [
  { value: '#2878D0', ink: '#1F5FAE', name: '蓝色' },
  { value: '#F07868', ink: '#B03A2E', name: '珊瑚色' },
  { value: '#35B58A', ink: '#17795C', name: '绿色' },
  { value: '#FFC857', ink: '#8A5A00', name: '黄色' },
  { value: '#8B78D6', ink: '#5B49A8', name: '紫色' },
  { value: '#22A6C6', ink: '#17788F', name: '青色' },
  { value: '#E45C7A', ink: '#A52A47', name: '玫红色' },
  { value: '#6678DB', ink: '#4453A8', name: '靛蓝色' },
];

const pad2 = (n) => String(n).padStart(2, '0');
const clampText = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const uid = (prefix) => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

export function fmtDate(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
export function todayStr(now = new Date()) {
  return fmtDate(now);
}
export function isDateStr(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}
export function parseDateStr(value) {
  const [y, m, d] = String(value).split('-').map(Number);
  return new Date(y, m - 1, d);
}
export function weekdayOf(dateStr) {
  const w = parseDateStr(dateStr).getDay();
  return w === 0 ? 7 : w;
}
export function addDays(dateStr, n) {
  const d = parseDateStr(dateStr);
  d.setDate(d.getDate() + n);
  return fmtDate(d);
}
export function diffDays(fromStr, toStr) {
  return Math.round((parseDateStr(toStr).getTime() - parseDateStr(fromStr).getTime()) / 86400000);
}
export function fmtMonthDay(dateStr) {
  return `${Number(dateStr.slice(5, 7))}月${Number(dateStr.slice(8, 10))}日`;
}
export function monthLabel(year, month) {
  return `${year}年${month + 1}月`;
}
export function weekStart(dateStr) {
  return addDays(dateStr, -(weekdayOf(dateStr) - 1));
}
export function weekEnd(dateStr) {
  return addDays(weekStart(dateStr), 6);
}
export function colorInk(color) {
  const found = HABIT_COLORS.find((c) => c.value.toLowerCase() === String(color).toLowerCase());
  return found ? found.ink : HABIT_COLORS[0].ink;
}

export function emptyCheckinData() {
  return { version: CHECKIN_VERSION, habits: [], records: {}, meta: {} };
}

// ---------------- 数据归一化与 v1 迁移 ----------------
function normalizeSchedule(raw, habit, today) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const type = SCHEDULE_TYPES.includes(source.type) ? source.type : 'daily';
  const weekdays = [...new Set(
    (Array.isArray(source.weekdays) ? source.weekdays : [])
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7),
  )].sort((a, b) => a - b);

  let result = { type, weekdays, weekly_count: 1, interval: 2, anchor: habit.start_date || today };

  if (type === 'weekdays' && !weekdays.length) {
    result = { ...result, type: 'daily' };
  }
  if (type === 'weekly_count') {
    result.weekly_count = Math.max(1, Math.min(7, Math.round(num(source.weekly_count, 3))));
    if (!weekdays.length) result.weekdays = [1, 2, 3, 4, 5, 6, 7];
  }
  if (type === 'every_n_days') {
    result.interval = Math.max(2, Math.min(365, Math.round(num(source.interval, 2))));
    result.anchor = isDateStr(source.anchor) ? source.anchor : (habit.start_date || today);
  }
  return result;
}

function normalizePaused(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((p) => p && isDateStr(p.from) && (p.to == null || isDateStr(p.to)))
    .map((p) => ({ from: p.from, to: p.to == null ? null : p.to }))
    .sort((a, b) => a.from.localeCompare(b.from));
}

function normalizeHabit(raw, index, today) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id) return null;
  const name = clampText(raw.name, 20);
  if (!name) return null;

  const kind = KINDS.includes(raw.kind) ? raw.kind : 'build';
  const startDate = isDateStr(raw.start_date) ? raw.start_date : today;
  const created = typeof raw.created_at === 'string' ? raw.created_at : startDate;
  const archived = isDateStr(raw.archived_at) ? raw.archived_at : null;
  const color = typeof raw.color === 'string' && /^#[0-9a-f]{6}$/i.test(raw.color)
    ? raw.color
    : HABIT_COLORS[0].value;

  const base = {
    id, name, color, kind,
    track: BUILD_TRACKS.includes(raw.track) ? raw.track : 'completion',
    unit: clampText(raw.unit, 8).replace(/[<>&"'`]/g, '') || (raw.track === 'duration' ? '分钟' : '次'),
    target: Math.max(0.01, Math.round(num(raw.target, 1) * 100) / 100),
    target_scope: raw.target_scope === 'weekly' ? 'weekly' : 'daily',
    quit_mode: QUIT_MODES.includes(raw.quit_mode) ? raw.quit_mode : 'abstain',
    limit: Math.max(0.01, Math.round(num(raw.limit, 1) * 100) / 100),
    limit_scope: raw.limit_scope === 'weekly' ? 'weekly' : 'daily',
    start_date: startDate,
    created_at: created,
    archived_at: archived,
    paused: normalizePaused(raw.paused),
    rest_weekdays: [...new Set(
      (Array.isArray(raw.rest_weekdays) ? raw.rest_weekdays : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7),
    )].sort((a, b) => a - b),
    rest_dates: [...new Set((Array.isArray(raw.rest_dates) ? raw.rest_dates : []).filter(isDateStr))].sort(),
    reminder_time: typeof raw.reminder_time === 'string' && /^\d{2}:\d{2}$/.test(raw.reminder_time) ? raw.reminder_time : null,
    todo_id: typeof raw.todo_id === 'string' && raw.todo_id ? raw.todo_id : null,
    generate_todo: !!raw.generate_todo,
    todo_dismissed: [...new Set((Array.isArray(raw.todo_dismissed) ? raw.todo_dismissed : []).filter(isDateStr))].sort(),
    note: clampText(raw.note, 500),
    sort_order: Number.isFinite(Number(raw.sort_order)) ? Number(raw.sort_order) : index,
  };
  base.schedule = normalizeSchedule(raw.schedule, base, today);
  if (base.kind === 'quit' && base.schedule.type === 'weekly_count') base.schedule = { type: 'daily', weekdays: [], weekly_count: 1, interval: 2, anchor: base.schedule.anchor || base.start_date };
  if (base.kind === 'build' && base.schedule.type === 'weekly_count') {
    base.track = 'completion';
    base.unit = '次';
    base.target_scope = 'weekly';
    base.target = base.schedule.weekly_count;
  }
  if (base.kind === 'build' && base.track === 'completion') {
    base.unit = '次';
    if (base.schedule.type !== 'weekly_count') base.target = 1;
  }
  if (base.kind === 'quit') {
    if (base.quit_mode === 'count') base.unit = '次';
    else if (!base.unit) base.unit = '次';
  }
  if (base.generate_todo && base.todo_id) base.todo_id = null;
  return base;
}

function normalizeEvent(raw, prefix, index) {
  if (!raw || typeof raw !== 'object') return null;
  const type = ['progress', 'complete', 'slip', 'miss', 'kept'].includes(raw.type) ? raw.type : 'progress';
  const amount = Math.max(0, Math.round(num(raw.amount, type === 'progress' ? 0 : 1) * 100) / 100);
  const reason = REASONS.includes(raw.reason) ? raw.reason : (raw.reason ? clampText(raw.reason, 30) : '');
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `${prefix}_ev_${index}`,
    type,
    amount,
    at: typeof raw.at === 'string' ? raw.at : `${prefix}T00:00:00.000Z`,
    note: clampText(raw.note, 200),
    reason,
    source: typeof raw.source === 'string' ? raw.source : '',
    todo_id: typeof raw.todo_id === 'string' ? raw.todo_id : '',
  };
}

function normalizeDay(raw, date) {
  if (!raw || typeof raw !== 'object') return null;
  const events = (Array.isArray(raw.events) ? raw.events : [])
    .map((ev, i) => normalizeEvent(ev, date, i))
    .filter(Boolean);
  const note = clampText(raw.note, 500);
  const reason = REASONS.includes(raw.reason) ? raw.reason : (raw.reason ? clampText(raw.reason, 30) : '');
  if (!events.length && !note && !reason) return null;
  return { events, note, reason };
}

function migrateV1Theme(theme, index, today) {
  if (!theme || typeof theme !== 'object' || !theme.id || !theme.name) return null;
  const kind = theme.kind === 'quit' ? 'quit' : 'build';
  const slipMode = theme.record_mode === 'slip';
  const frequency = theme.frequency === 'weekly' ? 'weekly' : 'daily';
  const schedule = frequency === 'weekly'
    ? { type: 'weekdays', weekdays: Array.isArray(theme.weekdays) && theme.weekdays.length ? [...new Set(theme.weekdays)].sort() : [1, 2, 3, 4, 5, 6, 7], weekly_count: 1, interval: 2, anchor: theme.start_date || today }
    : { type: 'daily', weekdays: [], weekly_count: 1, interval: 2, anchor: theme.start_date || today };

  return {
    id: theme.id,
    name: clampText(theme.name, 20),
    color: theme.color || HABIT_COLORS[0].value,
    kind,
    track: 'completion',
    unit: '次',
    target: 1,
    target_scope: 'daily',
    quit_mode: 'abstain',
    limit: 1,
    limit_scope: 'daily',
    schedule,
    start_date: isDateStr(theme.start_date) ? theme.start_date : today,
    created_at: typeof theme.created_at === 'string' ? theme.created_at : (theme.start_date || today),
    archived_at: isDateStr(theme.archived_at) ? theme.archived_at : null,
    paused: [],
    rest_weekdays: [],
    rest_dates: [],
    reminder_time: null,
    todo_id: null,
    generate_todo: false,
    todo_dismissed: [],
    note: '',
    sort_order: index,
    _migrated: true,
    _legacy_slip: slipMode,
  };
}

function migrateV1Record(theme, dates) {
  const days = {};
  const slipMode = theme.record_mode === 'slip';
  for (const date of [...new Set((Array.isArray(dates) ? dates : []).filter(isDateStr))].sort()) {
    let type = 'progress';
    if (theme.kind === 'quit') type = slipMode ? 'slip' : 'kept';
    else type = slipMode ? 'miss' : 'complete';
    days[date] = {
      events: [{
        id: `mig_${theme.id}_${date}`,
        type,
        amount: 1,
        at: `${date}T00:00:00.000Z`,
        note: '',
        reason: '',
        source: 'migrated',
        todo_id: '',
      }],
      note: '',
      reason: '',
    };
  }
  return days;
}

export function normalizeCheckinData(raw, today = todayStr()) {
  const out = emptyCheckinData();
  if (!raw || typeof raw !== 'object') return out;

  // v2
  if (Array.isArray(raw.habits)) {
    const seen = new Set();
    raw.habits.forEach((item, index) => {
      const habit = normalizeHabit(item, index, today);
      if (!habit || seen.has(habit.id)) return;
      seen.add(habit.id);
      out.habits.push(habit);
    });
    const sourceRecords = raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records)
      ? raw.records : {};
    for (const habit of out.habits) {
      const days = {};
      const src = sourceRecords[habit.id];
      if (src && typeof src === 'object' && !Array.isArray(src)) {
        for (const [date, dayRaw] of Object.entries(src)) {
          if (!isDateStr(date) || date < habit.start_date) continue;
          const day = normalizeDay(dayRaw, date);
          if (day) days[date] = day;
        }
      }
      out.records[habit.id] = days;
    }
    out.meta = raw.meta && typeof raw.meta === 'object' ? { ...raw.meta } : {};
    return out;
  }

  // v1 -> v2
  if (Array.isArray(raw.themes)) {
    const seen = new Set();
    raw.themes.forEach((theme, index) => {
      const habit = migrateV1Theme(theme, index, today);
      if (!habit || seen.has(habit.id)) return;
      seen.add(habit.id);
      const { _migrated, _legacy_slip, ...clean } = habit;
      out.habits.push(clean);
      out.records[habit.id] = migrateV1Record(theme, raw.records?.[theme.id]);
    });
    out.meta = { ...(raw.meta || {}), migratedFromV1: true, migratedAt: today };
    return out;
  }

  return out;
}

export function getCheckinSummary(data) {
  let records = 0;
  for (const days of Object.values(data.records || {})) {
    records += Object.keys(days || {}).length;
  }
  return { habits: (data.habits || []).length, records };
}

// ---------------- 计划 ----------------
export function isRestDay(habit, date) {
  return (habit.rest_weekdays || []).includes(weekdayOf(date)) || (habit.rest_dates || []).includes(date);
}
export function isPausedOn(habit, date) {
  return (habit.paused || []).some((p) => date >= p.from && (p.to == null || date <= p.to));
}
export function openPause(habit) {
  return (habit.paused || []).find((p) => p.to == null) || null;
}
export function isPausedNow(habit, date = todayStr()) {
  return isPausedOn(habit, date);
}
export function isArchivedOn(habit, date) {
  return !!habit.archived_at && date > habit.archived_at;
}
export function isHabitActive(habit) {
  return !habit.archived_at;
}

export function isScheduled(habit, date) {
  if (!isDateStr(date) || date < habit.start_date) return false;
  if (isArchivedOn(habit, date)) return false;
  if (isRestDay(habit, date) || isPausedOn(habit, date)) return false;
  const s = habit.schedule || { type: 'daily' };
  if (s.type === 'daily') return true;
  if (s.type === 'weekdays') return (s.weekdays || []).includes(weekdayOf(date));
  if (s.type === 'weekly_count') {
    return !s.weekdays || s.weekdays.length === 0 || s.weekdays.includes(weekdayOf(date));
  }
  if (s.type === 'every_n_days') {
    const delta = diffDays(s.anchor || habit.start_date, date);
    return delta >= 0 && (s.interval || 2) > 0 && delta % (s.interval || 2) === 0;
  }
  return true;
}

export function periodUnit(habit) {
  if (habit.kind === 'build') {
    return habit.schedule?.type === 'weekly_count' || habit.target_scope === 'weekly' ? 'week' : 'day';
  }
  return habit.limit_scope === 'weekly' ? 'week' : 'day';
}

export function dayAmount(habit, day) {
  if (!day) return 0;
  if (habit.kind === 'quit') {
    return day.events.filter((e) => e.type === 'slip').reduce((n, e) => n + (Number(e.amount) || 1), 0);
  }
  return day.events
    .filter((e) => e.type === 'progress' || e.type === 'complete')
    .reduce((n, e) => n + (Number(e.amount) || (e.type === 'complete' ? 1 : 0)), 0);
}
export function daySlipAmount(habit, day) {
  if (!day || habit.kind !== 'quit') return 0;
  return day.events.filter((e) => e.type === 'slip').reduce((n, e) => n + (Number(e.amount) || 1), 0);
}
export function dayHasKept(day) {
  return !!day && day.events.some((e) => e.type === 'kept');
}
export function dayHasMiss(day) {
  return !!day && day.events.some((e) => e.type === 'miss');
}

export function targetOf(habit) {
  if (habit.kind === 'quit') return habit.limit;
  return habit.track === 'completion' ? 1 : habit.target;
}

export function weeklyTargetOf(habit, weekStartDate) {
  if (habit.schedule?.type === 'weekly_count') {
    const eligible = countEligibleDays(habit, weekStartDate);
    return Math.max(1, Math.min(habit.schedule.weekly_count || 1, eligible || habit.schedule.weekly_count || 1));
  }
  if (habit.kind === 'build' && habit.target_scope === 'weekly') return habit.target;
  if (habit.kind === 'quit' && habit.limit_scope === 'weekly') return habit.limit;
  if (habit.kind === 'quit') {
    return habit.limit * Math.max(1, countEligibleDays(habit, weekStartDate));
  }
  return targetOf(habit);
}

function countEligibleDays(habit, weekStartDate) {
  let n = 0;
  for (let i = 0; i < 7; i++) {
    if (isScheduled(habit, addDays(weekStartDate, i))) n++;
  }
  return n;
}

function recordsFor(records, date) {
  return records?.[date] || null;
}

export function dayProgress(habit, records, date) {
  const day = recordsFor(records, date);
  const amount = dayAmount(habit, day);
  const target = targetOf(habit);
  return { amount, target, day };
}

export function weekProgress(habit, records, weekStartDate) {
  let amount = 0;
  let usage = 0;
  let eligible = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(weekStartDate, i);
    if (!isScheduled(habit, date)) continue;
    eligible++;
    const day = recordsFor(records, date);
    amount += dayAmount(habit, day);
    usage += daySlipAmount(habit, day);
  }
  const target = weeklyTargetOf(habit, weekStartDate);
  const value = habit.kind === 'quit' ? usage : amount;
  return { amount, usage, target, eligible, met: habit.kind === 'quit' ? usage <= target : amount >= target, value };
}

// 周/日是否达标；isToday 用于今天的“未结束”语义
export function periodMet(habit, records, date, asOf = todayStr()) {
  const unit = periodUnit(habit);
  if (unit === 'week') {
    const start = weekStart(date);
    const wp = weekProgress(habit, records, start);
    return wp.met;
  }
  const day = recordsFor(records, date);
  const amount = dayAmount(habit, day);
  if (habit.kind === 'build') return amount >= targetOf(habit);
  if (habit.quit_mode === 'abstain') return daySlipAmount(habit, day) === 0;
  return daySlipAmount(habit, day) <= habit.limit;
}

function periodKey(habit, date) {
  return periodUnit(habit) === 'week' ? weekStart(date) : date;
}

// 统计截止日
function statsEnd(habit, asOf) {
  if (habit.archived_at && habit.archived_at < asOf) return habit.archived_at;
  return asOf;
}

function isFinalPeriod(habit, records, key, asOf) {
  const unit = periodUnit(habit);
  const end = unit === 'week' ? weekEnd(key) : key;
  if (end < asOf) return true;
  // 戒除型的今天/本周只有破戒或超限才最终；没发生不等于成功
  if (habit.kind === 'quit') {
    if (end > asOf) return false;
    return unit === 'week'
      ? weekProgress(habit, records, key).usage > habit.limit
      : daySlipAmount(habit, recordsFor(records, key)) > (habit.quit_mode === 'abstain' ? 0 : habit.limit);
  }
  if (periodMet(habit, records, key, asOf)) return true;
  if (end > asOf) return false;
  return false;
}

function currentWeekRate(habit, records, asOf) {
  const start = weekStart(asOf);
  const wp = weekProgress(habit, records, start);
  if (!wp.eligible) return null;
  if (periodUnit(habit) === 'week') {
    // 周限制型本周尚未结束，不用 1/0 提前判定成功
    if (habit.kind === 'quit' && habit.quit_mode !== 'abstain') return null;
    return wp.target ? Math.min(1, wp.amount / wp.target) : null;
  }
  let met = 0;
  let evaluated = 0;
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i);
    if (date > asOf) break;
    if (!isScheduled(habit, date)) continue;
    const final = isFinalPeriod(habit, records, date, asOf);
    if (!final) continue;
    evaluated++;
    if (periodMet(habit, records, date, asOf)) met++;
  }
  return evaluated ? met / evaluated : null;
}

function* periodKeys(habit, from, to) {
  const unit = periodUnit(habit);
  if (unit === 'day') {
    let d = from;
    while (d <= to) {
      yield d;
      d = addDays(d, 1);
    }
    return;
  }
  let w = weekStart(from);
  const last = weekStart(to);
  while (w <= last) {
    yield w;
    w = addDays(w, 7);
  }
}

function eligiblePeriod(habit, key) {
  if (periodUnit(habit) === 'day') return isScheduled(habit, key);
  const start = weekStart(key);
  return countEligibleDays(habit, start) > 0;
}

// ---------------- 统计 ----------------
export function computeStats(habit, records, asOf = todayStr()) {
  const end = statsEnd(habit, asOf);
  const unit = periodUnit(habit);
  const today = asOf;
  const todayEligible = isScheduled(habit, today);
  const todayDay = recordsFor(records, today);
  const todayAmount = dayAmount(habit, todayDay);
  const todayUsage = daySlipAmount(habit, todayDay);
  const todayTarget = unit === 'week' ? weeklyTargetOf(habit, weekStart(today)) : targetOf(habit);
  const currentWeek = weekStart(today);
  const wp = weekProgress(habit, records, currentWeek);

  let current = 0;
  let longest = 0;
  let metCount = 0;
  let evaluated = 0;
  let slipCount = 0;
  let slipDays = 0;
  let totalAmount = 0;
  let lastFail = null;
  let run = 0;
  const unitIsWeek = unit === 'week';

  if (end >= habit.start_date) {
    for (const key of periodKeys(habit, habit.start_date, end)) {
      if (!eligiblePeriod(habit, key)) continue;
      const met = periodMet(habit, records, key, asOf);
      const final = isFinalPeriod(habit, records, key, asOf);
      const failed = final && !met;
      if (unitIsWeek) {
        for (let i = 0; i < 7; i++) {
          const date = addDays(key, i);
          if (!isScheduled(habit, date)) continue;
          const day = recordsFor(records, date);
          totalAmount += dayAmount(habit, day);
          if (habit.kind === 'quit') {
            slipCount += day?.events.filter((e) => e.type === 'slip').length || 0;
            if ((day?.events || []).some((e) => e.type === 'slip')) slipDays++;
          }
        }
        if (failed) lastFail = weekEnd(key) <= asOf ? weekEnd(key) : asOf;
      } else {
        const day = recordsFor(records, key);
        totalAmount += dayAmount(habit, day);
        if (habit.kind === 'quit') {
          slipCount += day?.events.filter((e) => e.type === 'slip').length || 0;
          if ((day?.events || []).some((e) => e.type === 'slip')) slipDays++;
          if (failed) lastFail = key;
        }
      }
      if (final) evaluated++;
      if (final && met) metCount++;
      if (final && met) {
        run++;
        if (run > longest) longest = run;
      } else if (final) {
        run = 0;
      }
    }
  }

  // 当前连续：从后往前，今天的进行中不打断
  if (end >= habit.start_date) {
    const keys = [...periodKeys(habit, habit.start_date, end)].filter((k) => eligiblePeriod(habit, k));
    for (let i = keys.length - 1; i >= 0; i--) {
      const key = keys[i];
      const met = periodMet(habit, records, key, asOf);
      const final = isFinalPeriod(habit, records, key, asOf);
      if (final && met) {
        current++;
      } else if (final) {
        break;
      }
      // 今天/本周尚未结束：跳过，不打断
    }
  }

  const total = metCount;
  const rate = evaluated ? metCount / evaluated : null;
  const daysSinceStart = end >= habit.start_date ? diffDays(habit.start_date, end) + 1 : 0;

  let todayStatus = 'off';
  if (isRestDay(habit, today)) todayStatus = 'rest';
  else if (isPausedOn(habit, today)) todayStatus = 'paused';
  else if (habit.archived_at && today > habit.archived_at) todayStatus = 'archived';
  else if (!todayEligible) todayStatus = 'off';
  else if (habit.kind === 'build') {
    if (unit === 'week') {
      if (wp.met) todayStatus = 'done';
      else if (wp.amount > 0) todayStatus = 'partial';
      else todayStatus = 'pending';
    } else {
      if (todayAmount >= targetOf(habit)) todayStatus = 'done';
      else if (todayAmount > 0) todayStatus = 'partial';
      else todayStatus = 'pending';
    }
  } else if (habit.quit_mode === 'abstain') {
    todayStatus = todayUsage > 0 ? 'slip' : 'holding';
  } else {
    const over = habit.limit_scope === 'weekly' ? wp.usage > habit.limit : todayUsage > habit.limit;
    todayStatus = over ? 'over' : 'holding';
  }

  const weekRate = currentWeekRate(habit, records, asOf);
  let weekEvaluated = 0;
  if (unitIsWeek) {
    weekEvaluated = isFinalPeriod(habit, records, currentWeek, asOf) ? 1 : 0;
  } else {
    for (let i = 0; i < 7; i++) {
      const date = addDays(currentWeek, i);
      if (date > asOf) break;
      if (isScheduled(habit, date) && isFinalPeriod(habit, records, date, asOf)) weekEvaluated++;
    }
  }

  return {
    unit, current, longest, total, rate, evaluated, metCount,
    slipCount, slipDays, lastFail, totalAmount,
    daysSinceStart, todayStatus, todayEligible, todayAmount, todayTarget,
    todayUsage, todayLimit: habit.limit,
    weekProgress: habit.kind === 'quit' ? wp.usage : wp.amount,
    weekTarget: wp.target, weekMet: wp.met, weekRate, weekEvaluated,
    restToday: isRestDay(habit, today),
    pausedToday: isPausedOn(habit, today),
    archived: !!habit.archived_at,
    end,
  };
}

export function todaySummary(data, asOf = todayStr()) {
  const habits = (data.habits || []).filter((h) => !h.archived_at);
  let buildTotal = 0;
  let buildMet = 0;
  let quitHolding = 0;
  let quitOver = 0;
  let quitTotal = 0;
  let rateSum = 0;
  let rateCount = 0;
  for (const habit of habits) {
    if (!isScheduled(habit, asOf)) continue;
    const stats = computeStats(habit, data.records?.[habit.id], asOf);
    if (habit.kind === 'build') {
      buildTotal++;
      if (stats.todayStatus === 'done') buildMet++;
    } else {
      quitTotal++;
      if (stats.todayStatus === 'over' || stats.todayStatus === 'slip') quitOver++;
      else quitHolding++;
    }
    if (stats.weekRate != null) {
      rateSum += stats.weekRate;
      rateCount++;
    }
  }
  return {
    buildMet, buildTotal,
    quitHolding, quitOver, quitTotal,
    weekRate: rateCount ? rateSum / rateCount : null,
    active: habits.length,
  };
}

// ---------------- 日状态 / 月历 / 热力图 ----------------
export function dayStatus(habit, records, date, asOf = todayStr()) {
  if (date > asOf) return 'future';
  if (habit.archived_at && date > habit.archived_at) return 'archived';
  if (isRestDay(habit, date)) return 'rest';
  if (isPausedOn(habit, date)) return 'paused';
  const day = recordsFor(records, date);
  if (!isScheduled(habit, date)) {
    return day && day.events.length ? 'extra' : 'off';
  }
  const unit = periodUnit(habit);
  const amount = dayAmount(habit, day);
  if (habit.kind === 'build') {
    if (unit === 'week') {
      const wp = weekProgress(habit, records, weekStart(date));
      if (amount > 0) return wp.met ? 'done' : 'partial';
      return date === asOf ? 'pending' : 'none';
    }
    if (amount >= targetOf(habit)) return 'done';
    if (amount > 0) return 'partial';
    if (date === asOf) return 'pending';
    return dayHasMiss(day) ? 'missed' : 'missed';
  }
  const usage = daySlipAmount(habit, day);
  if (habit.quit_mode === 'abstain') {
    if (usage > 0) return 'slip';
    if (date === asOf) return 'holding';
    return 'clean';
  }
  if (habit.limit_scope === 'weekly') {
    const start = weekStart(date);
    let cumulative = 0;
    let cursor = start;
    while (cursor <= date) {
      cumulative += daySlipAmount(habit, recordsFor(records, cursor));
      cursor = addDays(cursor, 1);
    }
    if (usage > 0 && cumulative > habit.limit) return 'over';
    return date === asOf ? 'holding' : 'within';
  }
  if (usage > habit.limit) return 'over';
  return date === asOf ? 'holding' : 'within';
}

export function monthCells(year, month, today = todayStr()) {
  const first = new Date(year, month, 1);
  const offset = weekdayOf(fmtDate(first)) - 1;
  const days = new Date(year, month + 1, 0).getDate();
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= days; d++) {
    const date = fmtDate(new Date(year, month, d));
    cells.push({ date, day: d, isToday: date === today, future: date > today });
  }
  while (cells.length % 7 !== 0) cells.push(null);
  return cells;
}

export function yearHeatmap(habit, records, year, asOf = todayStr()) {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const start = addDays(first, -(weekdayOf(first) - 1));
  const cells = [];
  let cursor = start;
  let week = [];
  const weeks = [];
  const monthMarks = [];
  let lastMonth = -1;
  while (cursor <= last || week.length) {
    const inYear = cursor >= first && cursor <= last;
    const date = cursor;
    let level = 0;
    let status = 'off';
    let amount = 0;
    let target = 0;
    if (inYear) {
      status = dayStatus(habit, records, date, asOf);
      const day = recordsFor(records, date);
      amount = dayAmount(habit, day);
      target = periodUnit(habit) === 'week' ? weeklyTargetOf(habit, weekStart(date)) : targetOf(habit);
      if (status === 'done') level = 4;
      else if (status === 'over' || status === 'slip') level = 4;
      else if (status === 'within' || status === 'holding' || status === 'clean') level = 2;
      else if (status === 'partial') level = amount >= target * 0.5 ? 3 : 2;
      else if (status === 'pending') level = 1;
      else if (status === 'extra') level = 1;
      const month = Number(date.slice(5, 7)) - 1;
      if (month !== lastMonth) {
        lastMonth = month;
        monthMarks.push({ month, week: weeks.length + 1, label: `${month + 1}月` });
      }
    }
    week.push({ date, inYear, status, level, amount, target });
    if (week.length === 7) {
      weeks.push(week);
      week = [];
    }
    cursor = addDays(cursor, 1);
    if (cursor > last && week.length === 0) break;
    if (weeks.length > 60) break;
  }
  return { weeks, monthMarks };
}

// ---------------- 趋势 / 原因 ----------------
export function trendBuckets(habit, records, range = 'week', asOf = todayStr()) {
  const labels = [];
  const values = [];
  let target = targetOf(habit);

  if (range === 'year') {
    const year = Number(asOf.slice(0, 4));
    for (let m = 0; m < 12; m++) {
      labels.push(`${m + 1}月`);
      let sum = 0;
      const days = new Date(year, m + 1, 0).getDate();
      for (let d = 1; d <= days; d++) {
        const date = `${year}-${pad2(m + 1)}-${pad2(d)}`;
        if (date > asOf) break;
        if (!isScheduled(habit, date)) continue;
        const day = recordsFor(records, date);
        sum += habit.kind === 'quit' ? daySlipAmount(habit, day) : dayAmount(habit, day);
      }
      values.push(sum);
    }
    target = habit.kind === 'quit' ? habit.limit * 4 : targetOf(habit) * 30;
    if (habit.kind === 'build' && (habit.target_scope === 'weekly' || habit.schedule.type === 'weekly_count')) target = 0;
    if (habit.kind === 'quit' && habit.limit_scope === 'weekly') target = 0;
    return { labels, values, target, unit: habit.kind === 'quit' ? '月用量' : '月累计' };
  }

  const start = range === 'week' ? weekStart(asOf) : `${asOf.slice(0, 8)}01`;
  const end = range === 'week' ? addDays(start, 6) : asOf;
  let cursor = start;
  while (cursor <= end) {
    const date = cursor;
    labels.push(range === 'week' ? WEEKDAY_NAMES_SHORT[weekdayOf(date) - 1] : String(Number(date.slice(8, 10))));
    const day = recordsFor(records, date);
    values.push(isScheduled(habit, date) ? (habit.kind === 'quit' ? daySlipAmount(habit, day) : dayAmount(habit, day)) : 0);
    cursor = addDays(cursor, 1);
  }
  if (range === 'week') target = targetOf(habit);
  if (habit.kind === 'build' && (habit.target_scope === 'weekly' || habit.schedule.type === 'weekly_count')) target = 0;
  if (habit.kind === 'quit' && habit.limit_scope === 'weekly') target = 0;
  return { labels, values, target, unit: habit.kind === 'quit' ? '用量' : '进度' };
}

export function reasonStats(habit, records, from, to) {
  const counts = new Map();
  for (const [date, day] of Object.entries(records || {})) {
    if (date < from || date > to) continue;
    if (day.reason) counts.set(day.reason, (counts.get(day.reason) || 0) + 1);
    for (const ev of day.events || []) {
      if (ev.reason) counts.set(ev.reason, (counts.get(ev.reason) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count);
}

// ---------------- 成就 ----------------
export function achievements(habit, records, asOf = todayStr()) {
  const end = statsEnd(habit, asOf);
  const unit = periodUnit(habit);
  const first = habit.start_date;
  const unlocked = new Map();
  let run = 0;
  let longest = 0;
  if (end >= first) {
    for (const key of periodKeys(habit, first, end)) {
      if (!eligiblePeriod(habit, key)) continue;
      const met = periodMet(habit, records, key, asOf);
      const final = isFinalPeriod(habit, records, key, asOf);
      if (final && met) {
        run++;
        if (run > longest) longest = run;
        for (const m of MILESTONES) {
          if (run >= m && !unlocked.has(m)) {
            const date = unit === 'week' ? (weekEnd(key) <= asOf ? weekEnd(key) : asOf) : key;
            unlocked.set(m, date);
          }
        }
      } else if (final) {
        run = 0;
      }
    }
  }
  const current = computeStats(habit, records, asOf).current;
  const next = MILESTONES.find((m) => !unlocked.has(m)) || null;
  return {
    unit,
    milestones: MILESTONES.map((value) => ({
      value,
      label: unit === 'week' ? `${value} 周` : `${value} 天`,
      unlocked: unlocked.has(value),
      date: unlocked.get(value) || null,
      current: current >= value,
    })),
    next,
    current,
    longest,
    learned: unlocked.size,
  };
}

// ---------------- 事件写入 ----------------
export function makeEventId() {
  return uid('ev');
}

export function ensureDay(data, habitId, date) {
  if (!data.records[habitId]) data.records[habitId] = {};
  if (!data.records[habitId][date]) data.records[habitId][date] = { events: [], note: '', reason: '' };
  return data.records[habitId][date];
}

export function addHabitEvent(data, habitId, date, event, today = todayStr()) {
  if (!isDateStr(date) || date > today) return null;
  const habit = data.habits.find((h) => h.id === habitId);
  if (!habit) return null;
  const day = ensureDay(data, habitId, date);
  const ev = normalizeEvent({
    ...event,
    id: event.id || makeEventId(),
    at: event.at || new Date().toISOString(),
  }, date, day.events.length);
  if (!ev) return null;
  day.events.push(ev);
  return ev;
}

export function updateHabitEvent(data, habitId, date, eventId, patch) {
  const day = data.records?.[habitId]?.[date];
  if (!day) return null;
  const ev = day.events.find((e) => e.id === eventId);
  if (!ev) return null;
  if (patch.amount != null) ev.amount = Math.max(0, Math.round(num(patch.amount) * 100) / 100);
  if (patch.note != null) ev.note = clampText(patch.note, 200);
  if (patch.reason != null) ev.reason = REASONS.includes(patch.reason) ? patch.reason : clampText(patch.reason, 30);
  return ev;
}

export function deleteHabitEvent(data, habitId, date, eventId) {
  const day = data.records?.[habitId]?.[date];
  if (!day) return false;
  const before = day.events.length;
  day.events = day.events.filter((e) => e.id !== eventId);
  return day.events.length !== before;
}

export function setDayMeta(data, habitId, date, patch) {
  const day = ensureDay(data, habitId, date);
  if (patch.note != null) day.note = clampText(patch.note, 500);
  if (patch.reason != null) day.reason = REASONS.includes(patch.reason) ? patch.reason : clampText(patch.reason, 30);
  return day;
}

// 完成型：一键切换；数量/时长型：补齐剩余
export function toggleComplete(data, habitId, date, today = todayStr()) {
  const habit = data.habits.find((h) => h.id === habitId);
  if (!habit || habit.kind !== 'build' || !isDateStr(date) || date > today) return null;
  const day = data.records?.[habitId]?.[date];
  const amount = dayAmount(habit, day);
  const target = targetOf(habit);
  if (amount >= target) {
    if (habit.track === 'completion') {
      if (day) day.events = day.events.filter((e) => e.type !== 'complete');
      return { done: false };
    }
    return { done: true, amount };
  }
  if (habit.track === 'completion') {
    addHabitEvent(data, habitId, date, { type: 'complete', amount: 1, source: 'manual' }, today);
  } else {
    addHabitEvent(data, habitId, date, { type: 'progress', amount: target - amount, source: 'manual' }, today);
  }
  return { done: true, amount: target };
}

export function quickComplete(data, habitId, date, today = todayStr()) {
  const habit = data.habits.find((h) => h.id === habitId);
  if (!habit || habit.kind !== 'build' || !isDateStr(date) || date > today) return null;
  const unit = periodUnit(habit);
  if (unit === 'week') {
    const wk = weekProgress(habit, data.records[habitId], weekStart(date));
    const remain = Math.max(0, wk.target - wk.amount);
    if (remain > 0) addHabitEvent(data, habitId, date, { type: 'progress', amount: remain, source: 'manual' }, today);
    return { added: remain };
  }
  const target = targetOf(habit);
  const amount = dayAmount(habit, data.records?.[habitId]?.[date]);
  const remain = Math.max(0, target - amount);
  if (remain > 0) addHabitEvent(data, habitId, date, { type: 'progress', amount: remain, source: 'manual' }, today);
  return { added: remain };
}

export function addProgress(data, habitId, date, amount, meta = {}, today = todayStr()) {
  const habit = data.habits.find((h) => h.id === habitId);
  if (!habit || habit.kind !== 'build' || !isDateStr(date) || date > today) return null;
  const value = Math.max(0, num(amount));
  if (!value) return null;
  return addHabitEvent(data, habitId, date, { type: 'progress', amount: value, ...meta, source: meta.source || 'manual' }, today);
}

export function addSlip(data, habitId, date, amount = 1, meta = {}, today = todayStr()) {
  const habit = data.habits.find((h) => h.id === habitId);
  if (!habit || habit.kind !== 'quit' || !isDateStr(date) || date > today) return null;
  const value = Math.max(0.01, num(amount, 1));
  return addHabitEvent(data, habitId, date, { type: 'slip', amount: value, ...meta, source: meta.source || 'manual' }, today);
}

// ---------------- 习惯增改、暂停、休息、归档 ----------------
export function createHabit(input, now = new Date()) {
  const today = todayStr(now);
  const name = clampText(input?.name, 20);
  if (!name) throw Object.assign(new Error('invalid_name'), { code: 'invalid_name' });
  const kind = KINDS.includes(input.kind) ? input.kind : 'build';
  const frequency = input.schedule?.type || 'daily';
  const start = isDateStr(input.start_date) && input.start_date <= today ? input.start_date : today;

  const habit = normalizeHabit({
    id: uid('hb'),
    name,
    color: input.color,
    kind,
    track: input.track,
    unit: input.unit,
    target: input.target,
    target_scope: input.target_scope,
    quit_mode: input.quit_mode,
    limit: input.limit,
    limit_scope: input.limit_scope,
    schedule: input.schedule,
    start_date: start,
    created_at: now.toISOString(),
    archived_at: null,
    paused: [],
    rest_weekdays: input.rest_weekdays,
    rest_dates: input.rest_dates,
    reminder_time: input.reminder_time,
    todo_id: input.todo_id,
    generate_todo: input.generate_todo,
    note: input.note,
    sort_order: input.sort_order,
  }, 0, today);
  if (!habit) throw Object.assign(new Error('invalid_habit'), { code: 'invalid_habit' });
  return habit;
}

export function updateHabit(habit, patch) {
  const next = normalizeHabit({ ...habit, ...patch, id: habit.id, created_at: habit.created_at }, habit.sort_order || 0, todayStr());
  if (!next) throw Object.assign(new Error('invalid_habit'), { code: 'invalid_habit' });
  return { ...next, archived_at: habit.archived_at, paused: habit.paused };
}

export function pauseHabit(habit, date = todayStr()) {
  if (openPause(habit)) return false;
  habit.paused = [...(habit.paused || []), { from: date, to: null }].sort((a, b) => a.from.localeCompare(b.from));
  return true;
}
export function resumeHabit(habit, date = todayStr()) {
  const open = openPause(habit);
  if (!open) return false;
  const end = addDays(date, -1);
  if (end < open.from) {
    // 同一天暂停又恢复：不留下暂停区间
    habit.paused = habit.paused.filter((p) => p !== open);
  } else {
    open.to = end;
  }
  return true;
}
export function archiveHabit(habit, date = todayStr()) {
  if (habit.archived_at) return false;
  habit.archived_at = date;
  return true;
}
export function restoreHabit(habit, date = todayStr()) {
  if (!habit.archived_at) return false;
  const from = habit.archived_at;
  habit.archived_at = null;
  if (date > from) {
    habit.paused = [...(habit.paused || []), { from, to: addDays(date, -1) }].sort((a, b) => a.from.localeCompare(b.from));
  }
  return true;
}
export function addRestDate(habit, date) {
  if (!isDateStr(date)) return false;
  if (!habit.rest_dates.includes(date)) habit.rest_dates.push(date);
  habit.rest_dates.sort();
  return true;
}
export function removeRestDate(habit, date) {
  const before = habit.rest_dates.length;
  habit.rest_dates = habit.rest_dates.filter((d) => d !== date);
  return habit.rest_dates.length !== before;
}

// ---------------- 文案 ----------------
export function scheduleLabel(habit) {
  const s = habit.schedule;
  if (s.type === 'daily') return '每天';
  if (s.type === 'weekdays') return '周' + (s.weekdays || []).map((d) => WEEKDAY_NAMES_SHORT[d - 1]).join('·');
  if (s.type === 'weekly_count') return `每周 ${s.weekly_count} 次`;
  if (s.type === 'every_n_days') return `每 ${s.interval} 天`;
  return '每天';
}

export function targetLabel(habit) {
  if (habit.kind === 'quit') {
    if (habit.quit_mode === 'abstain') return '完全戒除';
    const scope = habit.limit_scope === 'weekly' ? '每周' : '每天';
    const unit = habit.quit_mode === 'count' ? '次' : (habit.unit || '次');
    return `${scope}最多 ${habit.limit} ${unit}`;
  }
  if (habit.schedule.type === 'weekly_count') return `每周 ${habit.schedule.weekly_count} 次`;
  const scope = habit.target_scope === 'weekly' ? '每周' : (habit.schedule.type === 'daily' ? '每天' : '每次');
  const unit = habit.track === 'completion' ? '次' : (habit.unit || '次');
  return `${scope} ${habit.target} ${unit}`;
}

export function unitLabel(habit) {
  if (habit.kind === 'quit') return habit.quit_mode === 'count' ? '次' : (habit.unit || '次');
  return habit.track === 'completion' ? '次' : (habit.unit || '次');
}

export function failWord(habit) {
  if (habit.kind === 'build') return '没做到';
  return habit.quit_mode === 'abstain' ? '破戒' : '超限';
}
export function rateLabel(habit) {
  return habit.kind === 'quit' ? (habit.quit_mode === 'abstain' ? '守住率' : '达标率') : '达标率';
}
export function kindLabel(habit) {
  return habit.kind === 'build' ? '坚持' : '戒除';
}

function pickLine(lines, seed) {
  let h = 2166136261;
  const text = String(seed);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return lines[(h >>> 0) % lines.length];
}

export function milestoneLine(n, unit = 'day') {
  const map = { 1: '第 1 天。', 3: '3 天了。', 7: '一周了。', 14: '两周了。', 30: '一个月了。', 60: '两个月了。', 100: '100 天了。', 365: '一年了。' };
  if (unit === 'week') {
    const wmap = { 1: '第 1 周。', 3: '3 周了。', 7: '7 周了。', 14: '14 周了。', 30: '30 周了。', 60: '60 周了。', 100: '100 周了。', 365: '很多周了。' };
    return wmap[n] || '';
  }
  return map[n] || '';
}

export function progressLine(habit, stats, seed = '') {
  if (habit.kind === 'build') {
    if (stats.todayStatus === 'done') return milestoneLine(stats.current, stats.unit) || '今天完成了。';
    if (stats.todayStatus === 'partial') {
      if (stats.unit === 'week') return `本周 ${fmtAmount(stats.weekProgress, habit)} / ${fmtAmount(stats.weekTarget, habit)}。`;
      const remain = Math.max(0, stats.todayTarget - stats.todayAmount);
      return `还差 ${fmtAmount(remain, habit)}。`;
    }
    if (stats.todayStatus === 'pending') return pickLine(['今天还没开始。', '先做一点。', '不急，做一点算一点。'], seed);
  } else {
    if (stats.todayStatus === 'slip') return pickLine(['记下了，明天重新开始。', '没事，明天再来。'], seed);
    if (stats.todayStatus === 'over') return '超出上限了，明天重新来。';
    if (stats.todayStatus === 'holding') return pickLine(['守住中。', '今天还没破。', '继续守着。'], seed);
  }
  return '';
}

export function detailLine(habit, stats) {
  if (habit.archived_at) return '已归档，统计停在归档那天。';
  if (isPausedOn(habit, todayStr())) return '暂停中，先休息。恢复后接着算。';
  if (isRestDay(habit, todayStr())) return '今天是休息日，不计入失败。';
  const milestone = milestoneLine(stats.current, stats.unit);
  if (milestone) return milestone;
  if (habit.kind === 'build') {
    if (stats.total === 0) return '先记一笔，别的以后再说。';
    if (stats.todayStatus === 'pending') return '今天还没开始。';
    return '断了就断了，接着做就行。';
  }
  if (stats.todayStatus === 'slip' || stats.todayStatus === 'over') return '今天记了一次，明天重新开始。';
  if (stats.slipCount === 0 && stats.current >= 2) return habit.quit_mode === 'abstain' ? '还没破过戒。' : '还没超限过。';
  return habit.quit_mode === 'abstain' ? '破戒记一笔就行，不用太当回事。' : '超限记一笔，明天收着点。';
}

export function fmtAmount(value, habit) {
  const n = Math.round((Number(value) || 0) * 10) / 10;
  return `${n}${unitLabel(habit)}`;
}

export function progressText(habit, stats) {
  if (habit.kind === 'quit') {
    if (habit.quit_mode === 'abstain') {
      return stats.todayStatus === 'slip' ? '今天破戒' : '守住中';
    }
    const weekly = habit.limit_scope === 'weekly';
    const used = weekly ? stats.weekProgress : stats.todayUsage;
    const limit = habit.limit;
    const remain = Math.max(0, limit - used);
    return `${weekly ? '本周' : '今日'} ${n(used)} / ${limit} ${unitLabel(habit)} · 剩 ${n(remain)}`;
  }
  if (periodUnit(habit) === 'week') {
    return `本周 ${n(stats.weekProgress)} / ${n(stats.weekTarget)} ${unitLabel(habit)}`;
  }
  return `今日 ${n(stats.todayAmount)} / ${n(stats.todayTarget)} ${unitLabel(habit)}`;
}

function n(v) {
  return Math.round((Number(v) || 0) * 10) / 10;
}