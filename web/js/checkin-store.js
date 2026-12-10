// checkin-store.js - 习惯数据读写（v2，兼容 v1 迁移）
import { CHECKIN_KEY, normalizeCheckinData, getCheckinSummary } from './checkin-core.js';

export function loadCheckinData() {
  let raw = null;
  try {
    raw = JSON.parse(localStorage.getItem(CHECKIN_KEY) || 'null');
  } catch {
    raw = null;
  }
  const data = normalizeCheckinData(raw);
  // v1 数据在第一次打开时落盘为 v2，避免每次启动重复迁移
  if (raw && raw.version !== 2 && (Array.isArray(raw.themes) || Array.isArray(raw.habits))) {
    try { localStorage.setItem(CHECKIN_KEY, JSON.stringify(data)); } catch { /* 配额不足时保持内存迁移 */ }
  }
  return data;
}

export function saveCheckinData(data) {
  const normalized = normalizeCheckinData(data);
  localStorage.setItem(CHECKIN_KEY, JSON.stringify(normalized));
  window.dispatchEvent(new CustomEvent('schedule:data-changed', { detail: { source: 'checkins' } }));
  // 习惯提醒沿用原生通知；暂停/休息/完成/改时间后重新排期
  import('./native-notify.js')
    .then((m) => m.requestReminderSync())
    .catch(() => {});
  return normalized;
}

export function getCheckinSummaryForSettings() {
  return getCheckinSummary(loadCheckinData());
}

export function habitById(data, id) {
  return (data.habits || []).find((h) => h.id === id) || null;
}