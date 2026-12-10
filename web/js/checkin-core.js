// checkin-core.js - 打卡纯逻辑：日期、频率、统计、月历、文案
// 不碰 DOM 与 localStorage，便于 Node 直接测试。
import { WEEKDAY_NAMES_SHORT } from './config.js';

export const CHECKIN_KEY = 'checkins';
export const CHECKIN_VERSION = 1;
export const KINDS = ['build', 'quit'];
export const RECORD_MODES = ['success', 'slip'];

// 习惯色配对：value 用于描边/浅底，ink 用于实底，保证白勾对比度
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

// 1=周一 … 7=周日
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
  const from = parseDateStr(fromStr);
  const to = parseDateStr(toStr);
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

export function fmtMonthDay(dateStr) {
  return `${Number(dateStr.slice(5, 7))}月${Number(dateStr.slice(8, 10))}日`;
}

export function monthLabel(year, month) {
  return `${year}年${month + 1}月`;
}

export function colorInk(color) {
  const found = HABIT_COLORS.find((c) => c.value.toLowerCase() === String(color).toLowerCase());
  return found ? found.ink : HABIT_COLORS[0].ink;
}

export function emptyCheckinData() {
  return { version: CHECKIN_VERSION, themes: [], records: {} };
}

// 本地存储读出的数据一律先过这里：坏条目跳过，不让整页打不开
export function normalizeCheckinData(raw, today = todayStr()) {
  const out = emptyCheckinData();
  if (!raw || typeof raw !== 'object') return out;

  const seen = new Set();
  const list = Array.isArray(raw.themes) ? raw.themes : [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const id = typeof item.id === 'string' ? item.id.trim() : '';
    if (!id || seen.has(id)) continue;

    const name = String(item.name || '').trim().slice(0, 20);
    if (!name) continue;

    const frequency = item.frequency === 'weekly' ? 'weekly' : 'daily';
    let weekdays = [];
    if (frequency === 'weekly') {
      weekdays = [...new Set(
        (Array.isArray(item.weekdays) ? item.weekdays : [])
          .map(Number)
          .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7),
      )].sort((a, b) => a - b);
      if (!weekdays.length) continue;
    }

    const created = isDateStr(item.created_at) ? item.created_at : '';
    const start = isDateStr(item.start_date) ? item.start_date : (created || today);
    const archived = isDateStr(item.archived_at) ? item.archived_at : null;
    const color = typeof item.color === 'string' && /^#[0-9a-f]{6}$/i.test(item.color)
      ? item.color
      : HABIT_COLORS[0].value;

    out.themes.push({
      id,
      name,
      color,
      kind: KINDS.includes(item.kind) ? item.kind : 'build',
      record_mode: RECORD_MODES.includes(item.record_mode) ? item.record_mode : 'success',
      frequency,
      weekdays,
      start_date: start,
      created_at: typeof item.created_at === 'string' ? item.created_at : start,
      archived_at: archived,
    });
    seen.add(id);
  }

  const records = raw.records && typeof raw.records === 'object' && !Array.isArray(raw.records)
    ? raw.records
    : {};
  for (const theme of out.themes) {
    const dates = Array.isArray(records[theme.id]) ? records[theme.id] : [];
    out.records[theme.id] = [...new Set(dates.filter(isDateStr))].sort();
  }
  return out;
}

export function isScheduled(theme, dateStr) {
  if (theme.frequency === 'weekly') {
    return Array.isArray(theme.weekdays) && theme.weekdays.includes(weekdayOf(dateStr));
  }
  return true;
}

export function formatSchedule(theme) {
  if (theme.frequency !== 'weekly' || (theme.weekdays || []).length >= 7) return '每天';
  return '周' + (theme.weekdays || []).map((d) => WEEKDAY_NAMES_SHORT[d - 1]).join('·');
}

// 统计一条主题。asOf 由调用方传入，测试可指定固定日期。
export function computeStats(theme, records, asOf = todayStr()) {
  const start = theme.start_date;
  let end = asOf;
  if (theme.archived_at && theme.archived_at < end) end = theme.archived_at;

  const empty = {
    current: 0, longest: 0, total: 0, ratio: null,
    scheduled: 0, done: 0, slips: 0, daysSinceStart: 0,
    lastRecord: null, todayScheduled: false, todayRecorded: false,
    start, end,
  };
  if (!isDateStr(start) || !isDateStr(end) || end < start) return empty;

  const set = new Set(Array.isArray(records) ? records : []);
  let scheduled = 0;
  let done = 0;
  let slips = 0;
  let run = 0;
  let longest = 0;

  let cursor = start;
  while (cursor <= end) {
    if (isScheduled(theme, cursor)) {
      scheduled++;
      const has = set.has(cursor);
      const hit = theme.record_mode === 'success' ? has : !has;
      if (theme.record_mode === 'success' && has) done++;
      if (theme.record_mode === 'slip' && has) slips++;
      if (hit) {
        run++;
        if (run > longest) longest = run;
      } else {
        run = 0;
      }
    }
    cursor = addDays(cursor, 1);
  }

  let current = 0;
  cursor = end;
  while (cursor >= start) {
    if (!isScheduled(theme, cursor)) {
      cursor = addDays(cursor, -1);
      continue;
    }
    const has = set.has(cursor);
    if (theme.record_mode === 'success') {
      if (has) {
        current++;
      } else if (cursor === asOf && !theme.archived_at) {
        // 今天还没打不算断，从昨天继续数
      } else {
        break;
      }
    } else {
      if (has) break;
      current++;
    }
    cursor = addDays(cursor, -1);
  }

  const daysSinceStart = diffDays(start, end) + 1;
  const total = theme.record_mode === 'success' ? done : slips;
  const ratio = scheduled ? (theme.record_mode === 'success' ? done / scheduled : (scheduled - slips) / scheduled) : null;
  const recent = [...set].filter((d) => d >= start && d <= end).sort();
  const lastRecord = recent.length ? recent[recent.length - 1] : null;
  const todayScheduled = isScheduled(theme, asOf) && asOf >= start && asOf <= end;

  return {
    current, longest, total, ratio,
    scheduled, done, slips, daysSinceStart,
    lastRecord, todayScheduled, todayRecorded: set.has(asOf),
    start, end,
  };
}

export function streakText(theme, n) {
  const unit = theme.frequency === 'weekly' ? '次' : '天';
  if (n <= 0) return '今天开始';
  if (theme.record_mode === 'success') {
    return theme.kind === 'quit' ? `守住 ${n} ${unit}` : `连续 ${n} ${unit}`;
  }
  return theme.kind === 'quit' ? `${n} ${unit}没破功` : `${n} ${unit}没漏`;
}

export function streakLabel(theme, n) {
  const unit = theme.frequency === 'weekly' ? '次' : '天';
  if (n <= 0) return '还没开始';
  if (theme.record_mode === 'success') {
    return theme.kind === 'quit' ? `连续守住 ${n} ${unit}` : `连续 ${n} ${unit}`;
  }
  return theme.kind === 'quit' ? `连续 ${n} ${unit}没破功` : `连续 ${n} ${unit}没漏`;
}

export function failWord(theme) {
  return theme.kind === 'quit' ? '破功' : '没做到';
}

export function rateLabel(theme) {
  return theme.kind === 'quit' ? '守住率' : '完成率';
}

export function totalLabel(theme) {
  if (theme.record_mode === 'success') return '累计打卡';
  return theme.kind === 'quit' ? '破功次数' : '漏做次数';
}

const MILESTONES = {
  1: '第 1 天。',
  7: '一周了。',
  30: '一个月了。',
  100: '100 天了。',
  365: '一年了。',
};

export function milestoneLine(n) {
  return MILESTONES[n] || '';
}

export function hasRecord(data, themeId, date) {
  return (data.records[themeId] || []).includes(date);
}

export function toggleRecord(data, themeId, date, today = todayStr()) {
  if (!isDateStr(date) || date > today) return null;
  const theme = data.themes.find((t) => t.id === themeId);
  if (!theme || date < theme.start_date || !isScheduled(theme, date)) return null;
  const list = data.records[themeId] || (data.records[themeId] = []);
  const idx = list.indexOf(date);
  let added;
  if (idx >= 0) {
    list.splice(idx, 1);
    added = false;
  } else {
    list.push(date);
    list.sort();
    added = true;
  }
  return { added, date, theme };
}

export function getCheckinSummary(data) {
  let records = 0;
  for (const list of Object.values(data.records || {})) records += (list || []).length;
  return { themes: (data.themes || []).length, records };
}

// 月历单元格：周一起始，null 表示补位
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

// 从 from 起找下一个有计划项的日子（最多 14 天）
export function nextScheduledDate(themes, from, maxDays = 14) {
  const active = (themes || []).filter((t) => !t.archived_at);
  for (let i = 0; i <= maxDays; i++) {
    const date = addDays(from, i);
    const list = active.filter((t) => date >= t.start_date && isScheduled(t, date));
    if (list.length) return { date, themes: list };
  }
  return null;
}

export function createTheme(input, now = new Date()) {
  const today = todayStr(now);
  const name = String(input?.name || '').trim().slice(0, 20);
  if (!name) throw Object.assign(new Error('invalid_name'), { code: 'invalid_name' });

  const kind = KINDS.includes(input.kind) ? input.kind : 'build';
  const recordMode = RECORD_MODES.includes(input.record_mode) ? input.record_mode : 'success';
  const frequency = input.frequency === 'weekly' ? 'weekly' : 'daily';
  let weekdays = [];
  if (frequency === 'weekly') {
    weekdays = [...new Set(
      (Array.isArray(input.weekdays) ? input.weekdays : [])
        .map(Number)
        .filter((n) => Number.isInteger(n) && n >= 1 && n <= 7),
    )].sort((a, b) => a - b);
    if (!weekdays.length) throw Object.assign(new Error('invalid_weekdays'), { code: 'invalid_weekdays' });
  }

  let start = isDateStr(input.start_date) ? input.start_date : today;
  if (start > today) start = today;
  const color = typeof input.color === 'string' && /^#[0-9a-f]{6}$/i.test(input.color)
    ? input.color
    : HABIT_COLORS[0].value;
  const id = `ck_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  return {
    id,
    name,
    color,
    kind,
    record_mode: recordMode,
    frequency,
    weekdays,
    start_date: start,
    created_at: now.toISOString(),
    archived_at: null,
  };
}

// 编辑只改名称/颜色/类型/频率；记录方式与开始日期锁定
export function updateTheme(theme, patch) {
  if (patch.record_mode != null && patch.record_mode !== theme.record_mode) {
    throw Object.assign(new Error('record_mode_locked'), { code: 'record_mode_locked' });
  }
  if (patch.start_date != null && patch.start_date !== theme.start_date) {
    throw Object.assign(new Error('start_date_locked'), { code: 'start_date_locked' });
  }
  const name = String(patch.name ?? theme.name).trim().slice(0, 20);
  if (!name) throw Object.assign(new Error('invalid_name'), { code: 'invalid_name' });
  const frequency = patch.frequency === 'weekly' ? 'weekly' : (patch.frequency === 'daily' ? 'daily' : theme.frequency);
  let weekdays = Array.isArray(patch.weekdays)
    ? [...new Set(patch.weekdays.map(Number).filter((n) => Number.isInteger(n) && n >= 1 && n <= 7))].sort((a, b) => a - b)
    : theme.weekdays;
  if (frequency === 'weekly' && !weekdays.length) {
    throw Object.assign(new Error('invalid_weekdays'), { code: 'invalid_weekdays' });
  }
  const color = typeof patch.color === 'string' && /^#[0-9a-f]{6}$/i.test(patch.color) ? patch.color : theme.color;
  return {
    ...theme,
    name,
    color,
    kind: KINDS.includes(patch.kind) ? patch.kind : theme.kind,
    frequency,
    weekdays: frequency === 'weekly' ? weekdays : [],
  };
}

const COPY = {
  start: ['今天还没开始。', '先做一件。', '不急，挑一件先做。'],
  done: ['今天都做完了。', '可以收工了。', '今天的完成了。'],
  holding: ['今天没破功。', '还在守着。', '继续。'],
  slipToday: ['记下了，明天重新开始。', '没事，明天再来。', '今天算了，明天继续。'],
  comeback: ['回来就好，今天重新算。', '断了也没事，接着来。'],
  dayOff: ['今天没有打卡。', '今天不用打卡，休息。'],
  detailSuccess: '断了就断了，接着打就行。',
  detailSlip: '破功记一笔就行，不用太当回事。',
  detailSlipToday: '今天记了一次，明天重新开始。',
  detailNoSlip: '还没破过功。',
  detailNoMiss: '还没漏过。',
  detailSlipNew: '先放着，破功了再来记。',
  detailMissNew: '先放着，漏了再来记。',
  detailMiss: '漏一次记一笔，明天接着来。',
  detailNew: '先打今天的卡，别的以后再说。',
  footerSuccess: '断了就断了，接着打就行。',
  footerSlip: '破功记一笔就行，不用太当回事。',
  footerMiss: '漏一次记一笔，明天接着来。',
};

export function hashSeed(str) {
  let h = 2166136261;
  const text = String(str);
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function pickLine(lines, seed = '') {
  if (!Array.isArray(lines) || !lines.length) return '';
  return lines[hashSeed(seed) % lines.length];
}

// 页面汇总用：不绑定单个主题，只有单项时才用里程碑替换
export function sectionProgressLine({ done, total, milestone = '', seed = '' }) {
  if (!total) return '';
  if (done === 0) return pickLine(COPY.start, seed);
  if (done < total) return `还剩 ${total - done} 件。`;
  return milestone || pickLine(COPY.done, seed);
}

export function sectionSlipLine({ slipped = 0, total = 0, milestone = '', seed = '' }) {
  if (!total) return '';
  if (slipped > 0) return pickLine(COPY.slipToday, seed);
  return milestone || pickLine(COPY.holding, seed);
}

export function progressLine({ theme, stats, done, total, seed = '' }) {
  if (theme.record_mode === 'success') {
    if (!total) return '';
    if (done === 0) return pickLine(COPY.start, seed);
    if (done < total) return `还剩 ${total - done} 件。`;
    return milestoneLine(stats.current) || pickLine(COPY.done, seed);
  }
  if (stats.todayRecorded) return pickLine(COPY.slipToday, seed);
  return milestoneLine(stats.current) || pickLine(COPY.holding, seed);
}

export function detailLine(theme, stats) {
  if (theme.archived_at) return '已归档，统计停在归档那天。';
  const milestone = milestoneLine(stats.current);
  if (milestone) return milestone;
  if (theme.record_mode === 'success') {
    if (stats.total === 0) return COPY.detailNew;
    if (stats.current <= 1 && stats.longest > stats.current + 1) return pickLine(COPY.comeback, theme.id);
    if (stats.todayScheduled && !stats.todayRecorded) return '今天还没打。';
    return COPY.detailSuccess;
  }
  if (stats.todayRecorded) return COPY.detailSlipToday;
  if (stats.total === 0) {
    if (stats.daysSinceStart <= 1) {
      return theme.kind === 'quit' ? COPY.detailSlipNew : COPY.detailMissNew;
    }
    return theme.kind === 'quit' ? COPY.detailNoSlip : COPY.detailNoMiss;
  }
  return theme.kind === 'quit' ? COPY.detailSlip : COPY.detailMiss;
}

export function footerLine(theme) {
  if (theme.record_mode === 'success') return COPY.footerSuccess;
  return theme.kind === 'quit' ? COPY.footerSlip : COPY.footerMiss;
}

export function dayOffLine(seed = '') {
  return pickLine(COPY.dayOff, seed);
}

export function comebackLine(seed = '') {
  return pickLine(COPY.comeback, seed);
}