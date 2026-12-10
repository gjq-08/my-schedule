// test-checkin.mjs - v4.29 习惯系统 v2 核心逻辑
import {
  CHECKIN_VERSION, HABIT_COLORS, MILESTONES, REASONS,
  normalizeCheckinData, emptyCheckinData, createHabit, updateHabit,
  isScheduled, isRestDay, isPausedOn, periodUnit,
  dayAmount, daySlipAmount, dayStatus, computeStats, todaySummary,
  addHabitEvent, updateHabitEvent, deleteHabitEvent, setDayMeta,
  toggleComplete, quickComplete, addProgress, addSlip,
  pauseHabit, resumeHabit, archiveHabit, restoreHabit, addRestDate, removeRestDate,
  monthCells, yearHeatmap, trendBuckets, reasonStats, achievements,
  scheduleLabel, targetLabel, failWord, rateLabel, progressLine, detailLine,
  progressText, fmtMonthDay, weekdayOf, addDays, weekStart, weekEnd,
} from './web/js/checkin-core.js';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  ok ${name}`); }
  else { failed++; console.log(`FAIL ${name} ${detail}`); }
}
function eq(name, actual, expected) {
  check(name, JSON.stringify(actual) === JSON.stringify(expected), `got ${JSON.stringify(actual)} want ${JSON.stringify(expected)}`);
}
function throwsCode(name, fn, code) {
  try { fn(); check(name, false, 'no throw'); }
  catch (e) { check(name, e.code === code, `got ${e.code || e.message}`); }
}

const DAY = '2026-12-10'; // 周四
const base = (patch = {}) => ({
  id: 'hb_a', name: '阅读', color: HABIT_COLORS[0].value, kind: 'build',
  track: 'quantity', unit: '分钟', target: 30, target_scope: 'daily',
  quit_mode: 'abstain', limit: 1, limit_scope: 'daily',
  schedule: { type: 'daily', weekdays: [], weekly_count: 1, interval: 2, anchor: '2026-12-01' },
  start_date: '2026-12-01', created_at: '2026-12-01', archived_at: null,
  paused: [], rest_weekdays: [], rest_dates: [],
  reminder_time: null, todo_id: null, generate_todo: false, todo_dismissed: [],
  note: '', sort_order: 0, ...patch,
});
const ev = (type, amount = 1, extra = {}) => ({
  id: `${type}_${Math.random().toString(36).slice(2, 8)}`,
  type, amount, at: `${DAY}T10:00:00.000Z`, note: '', reason: '', source: 'test', todo_id: '', ...extra,
});
const day = (events, note = '', reason = '') => ({ events, note, reason });
const pack = (habit, days = {}) => ({ version: 2, habits: [habit], records: { [habit.id]: days }, meta: {} });

console.log('\n== 基础与迁移 ==');
eq('版本号', CHECKIN_VERSION, 2);
eq('周四', weekdayOf(DAY), 4);
eq('周一', weekStart(DAY), '2026-12-07');
eq('周日', weekEnd(DAY), '2026-12-13');
eq('空数据', normalizeCheckinData(null), emptyCheckinData());
const v1 = normalizeCheckinData({
  version: 1,
  themes: [
    { id: 'old_build', name: '背单词', color: '#2878D0', kind: 'build', record_mode: 'success', frequency: 'daily', start_date: '2026-12-01', archived_at: null },
    { id: 'old_quit', name: '不玩手机', color: '#F07868', kind: 'quit', record_mode: 'slip', frequency: 'weekly', weekdays: [1, 3, 5], start_date: '2026-12-01' },
  ],
  records: {
    old_build: ['2026-12-01', '2026-12-02'],
    old_quit: ['2026-12-03'],
  },
}, DAY);
eq('v1 迁移数量', v1.habits.length, 2);
eq('v1 养成字段', [v1.habits[0].track, v1.habits[0].target, v1.habits[0].schedule.type], ['completion', 1, 'daily']);
eq('v1 成功记录', v1.records.old_build['2026-12-01'].events[0].type, 'complete');
eq('v1 戒除字段', [v1.habits[1].kind, v1.habits[1].quit_mode, v1.habits[1].schedule.type], ['quit', 'abstain', 'weekdays']);
eq('v1 破戒记录', v1.records.old_quit['2026-12-03'].events[0].type, 'slip');
check('迁移标记', v1.meta.migratedFromV1 === true);

console.log('\n== 计划 ==');
const daily = base();
check('每天计划', isScheduled(daily, DAY));
const weekdays = base({ schedule: { type: 'weekdays', weekdays: [1, 3, 5], weekly_count: 1, interval: 2, anchor: '2026-12-07' } });
check('周四不安排', !isScheduled(weekdays, DAY));
check('周三安排', isScheduled(weekdays, '2026-12-09'));
const every2 = base({ schedule: { type: 'every_n_days', weekdays: [], weekly_count: 1, interval: 2, anchor: '2026-12-01' } });
check('隔天 12-01', isScheduled(every2, '2026-12-01'));
check('隔天 12-02 不排', !isScheduled(every2, '2026-12-02'));
check('隔天 12-03', isScheduled(every2, '2026-12-03'));
const weekly = base({ schedule: { type: 'weekly_count', weekdays: [], weekly_count: 3, interval: 2, anchor: '2026-12-07' } });
check('周目标任意天', isScheduled(weekly, DAY));
eq('周目标单位', periodUnit(weekly), 'week');
const rest = base({ rest_weekdays: [4] });
check('周四休息', isRestDay(rest, DAY));
check('休息日不安排', !isScheduled(rest, DAY));
const paused = base({ paused: [{ from: '2026-12-05', to: '2026-12-07' }] });
check('暂停期间不安排', !isScheduled(paused, '2026-12-06'));
check('暂停后恢复安排', isScheduled(paused, '2026-12-08'));

console.log('\n== 坚持型：数量/时长 ==');
let data = pack(base(), { '2026-12-10': day([ev('progress', 20)]) });
let st = computeStats(base(), data.records.hb_a, DAY);
eq('部分完成 20/30', [st.todayAmount, st.todayTarget, st.todayStatus], [20, 30, 'partial']);
addProgress(data, 'hb_a', DAY, 10);
st = computeStats(base(), data.records.hb_a, DAY);
eq('补满 30/30', [st.todayAmount, st.todayStatus], [30, 'done']);
eq('今天达标计入连续', st.current, 1);
eq('累计量', st.totalAmount, 30);
const dur = base({ track: 'duration', unit: '分钟', target: 60 });
data = pack(dur, { '2026-12-10': day([ev('progress', 20), ev('progress', 10)]) });
st = computeStats(dur, data.records.hb_a, DAY);
eq('多次累计 30/60', [st.todayAmount, st.todayStatus], [30, 'partial']);
quickComplete(data, 'hb_a', DAY);
st = computeStats(dur, data.records.hb_a, DAY);
eq('一键补齐 60/60', [st.todayAmount, st.todayStatus], [60, 'done']);

const comp = base({ track: 'completion', unit: '次', target: 1 });
data = pack(comp, {});
toggleComplete(data, 'hb_a', DAY);
st = computeStats(comp, data.records.hb_a, DAY);
eq('完成型打卡', [st.todayStatus, st.todayAmount], ['done', 1]);
toggleComplete(data, 'hb_a', DAY);
eq('完成型撤销', dayAmount(comp, data.records.hb_a[DAY]), 0);

console.log('\n== 坚持型：历史与每周目标 ==');
data = pack(comp, {
  '2026-12-01': day([ev('complete', 1)]),
  '2026-12-02': day([ev('complete', 1)]),
});
st = computeStats(comp, data.records.hb_a, '2026-12-04');
eq('过去失败后当前连续', st.current, 0);
eq('历史最长', st.longest, 2);
eq('累计达标', st.total, 2);
eq('达标率按已结束日', st.rate, 2 / 3);
st = computeStats(comp, data.records.hb_a, '2026-12-03');
eq('今天未完成不打断', st.current, 2);
eq('今天未完成不进入分母', st.rate, 1);

const weeklyData = pack(weekly, {
  '2026-12-07': day([ev('complete', 1)]),
  '2026-12-08': day([ev('complete', 1)]),
});
st = computeStats(weekly, weeklyData.records.hb_a, '2026-12-09');
eq('周目标进行中 2/3', [st.weekProgress, st.weekTarget, st.todayStatus], [2, 3, 'partial']);
eq('本周未结束不计连续', st.current, 0);
addHabitEvent(weeklyData, 'hb_a', '2026-12-09', { type: 'complete', amount: 1 });
st = computeStats(weekly, weeklyData.records.hb_a, '2026-12-09');
eq('周目标达成 3/3', [st.weekProgress, st.weekMet, st.current, st.longest], [3, true, 1, 1]);
eq('周目标成就单位', achievements(weekly, weeklyData.records.hb_a, '2026-12-09').unit, 'week');

const weeklyQty = base({ track: 'quantity', unit: '页', target: 100, target_scope: 'weekly' });
data = pack(weeklyQty, {
  '2026-12-07': day([ev('progress', 40)]),
  '2026-12-09': day([ev('progress', 30)]),
});
st = computeStats(weeklyQty, data.records.hb_a, '2026-12-09');
eq('周数量 70/100', [st.weekProgress, st.weekTarget], [70, 100]);
eq('周数量进行中', st.todayStatus, 'partial');

console.log('\n== 戒除型：完全戒除 ==');
const abstain = base({ kind: 'quit', quit_mode: 'abstain', limit: 1 });
st = computeStats(abstain, {}, DAY);
eq('今天守住中', st.todayStatus, 'holding');
eq('过去 9 天成功', [st.current, st.longest, st.total, st.rate], [9, 9, 9, 1]);
data = pack(abstain, {
  '2026-12-05': day([ev('slip', 1, { reason: '压力', note: '晚上没忍住' })]),
});
st = computeStats(abstain, data.records.hb_a, DAY);
eq('破戒后当前连续', st.current, 4);
eq('破戒前最长', st.longest, 4);
eq('破戒次数', st.slipCount, 1);
eq('累计成功天数', st.total, 8);
eq('上次破戒', st.lastFail, '2026-12-05');
eq('今天仍未判定成功', st.todayStatus, 'holding');
data = pack(abstain, { '2026-12-10': day([ev('slip', 1, { reason: '无聊' })]) });
st = computeStats(abstain, data.records.hb_a, DAY);
eq('今天破戒立即归零', [st.current, st.todayStatus], [0, 'slip']);
eq('今天破戒保留历史最长', [st.longest, st.total], [9, 9]);
check('今天破戒进入分母', st.evaluated === 10);

console.log('\n== 戒除型：次数/数量限制 ==');
const countLimit = base({ kind: 'quit', quit_mode: 'count', unit: '次', limit: 2, limit_scope: 'daily' });
data = pack(countLimit, { '2026-12-10': day([ev('slip', 1)]) });
st = computeStats(countLimit, data.records.hb_a, DAY);
eq('次数限制 1/2 守住中', [st.todayUsage, st.todayStatus], [1, 'holding']);
addSlip(data, 'hb_a', DAY, 1);
st = computeStats(countLimit, data.records.hb_a, DAY);
eq('次数限制 2/2 仍守住', [st.todayUsage, st.todayStatus], [2, 'holding']);
addSlip(data, 'hb_a', DAY, 1);
st = computeStats(countLimit, data.records.hb_a, DAY);
eq('次数限制 3/2 超限', [st.todayUsage, st.todayStatus], [3, 'over']);

const qtyLimit = base({ kind: 'quit', quit_mode: 'quantity', unit: '杯', limit: 5, limit_scope: 'weekly' });
data = pack(qtyLimit, {
  '2026-12-07': day([ev('slip', 2)]),
  '2026-12-09': day([ev('slip', 2)]),
});
st = computeStats(qtyLimit, data.records.hb_a, '2026-12-10');
eq('周数量限制 4/5', [st.weekProgress, st.weekTarget, st.todayStatus], [4, 5, 'holding']);
addSlip(data, 'hb_a', DAY, 2);
st = computeStats(qtyLimit, data.records.hb_a, DAY);
eq('周数量 6/5 超限', [st.weekProgress, st.todayStatus], [6, 'over']);

console.log('\n== 休息 / 暂停 / 归档 ==');
const restHabit = base({ track: 'completion', target: 1, rest_weekdays: [4] }); // 周四休息
data = pack(restHabit, {
  '2026-12-01': day([ev('complete')]),
  '2026-12-02': day([ev('complete')]),
  '2026-12-03': day([ev('complete')]),
  '2026-12-04': day([ev('complete')]),
  '2026-12-05': day([ev('complete')]),
  '2026-12-06': day([ev('complete')]),
});
st = computeStats(restHabit, data.records.hb_a, '2026-12-07');
eq('休息日不打断', [st.current, st.longest], [5, 5]);
const pausedHabit = base({ track: 'completion', target: 1, paused: [{ from: '2026-12-03', to: '2026-12-05' }] });
data = pack(pausedHabit, {
  '2026-12-01': day([ev('complete')]),
  '2026-12-02': day([ev('complete')]),
  '2026-12-06': day([ev('complete')]),
  '2026-12-07': day([ev('complete')]),
});
st = computeStats(pausedHabit, data.records.hb_a, '2026-12-08');
eq('暂停期不打断', [st.current, st.longest], [4, 4]);
const arch = base({ track: 'completion', target: 1, archived_at: '2026-12-04' });
data = pack(arch, {
  '2026-12-01': day([ev('complete')]),
  '2026-12-02': day([ev('complete')]),
  '2026-12-03': day([ev('complete')]),
  '2026-12-04': day([ev('complete')]),
});
st = computeStats(arch, data.records.hb_a, DAY);
eq('归档冻结', [st.current, st.daysSinceStart, st.end], [4, 4, '2026-12-04']);
const sameDayPause = base();
pauseHabit(sameDayPause, '2026-12-10');
resumeHabit(sameDayPause, '2026-12-10');
eq('同日暂停恢复不留区间', sameDayPause.paused.length, 0);
const restored = base({ track: 'completion', target: 1, archived_at: '2026-12-04' });
restoreHabit(restored, '2026-12-10');
check('恢复添加暂停区间', restored.paused.some((p) => p.from === '2026-12-04' && p.to === '2026-12-09'));
eq('恢复不清历史', restored.archived_at, null);
const tmp = base({ rest_dates: [] });
addRestDate(tmp, '2026-12-11');
eq('临时休息日', tmp.rest_dates, ['2026-12-11']);
removeRestDate(tmp, '2026-12-11');
eq('移除休息日', tmp.rest_dates, []);

console.log('\n== 事件 / 备注 / 补录 ==');
data = pack(base(), {});
let added = addHabitEvent(data, 'hb_a', '2026-12-08', { type: 'progress', amount: 10, note: '早上读的' });
check('补录事件', !!added && dayAmount(base(), data.records.hb_a['2026-12-08']) === 10);
updateHabitEvent(data, 'hb_a', '2026-12-08', added.id, { amount: 15, note: '改成 15 分钟' });
eq('修改事件', [data.records.hb_a['2026-12-08'].events[0].amount, data.records.hb_a['2026-12-08'].events[0].note], [15, '改成 15 分钟']);
deleteHabitEvent(data, 'hb_a', '2026-12-08', added.id);
eq('删除事件', data.records.hb_a['2026-12-08'].events.length, 0);
setDayMeta(data, 'hb_a', '2026-12-08', { note: '今天状态一般', reason: '太累' });
eq('日备注', [data.records.hb_a['2026-12-08'].note, data.records.hb_a['2026-12-08'].reason], ['今天状态一般', '太累']);

console.log('\n== 成就 ==');
const achHabit = base({ track: 'completion', target: 1 });
const achDays = {};
for (let i = 1; i <= 7; i++) achDays[`2026-12-0${i}`] = day([ev('complete')]);
data = pack(achHabit, achDays);
const ach = achievements(achHabit, data.records.hb_a, '2026-12-07');
const a7 = ach.milestones.find((m) => m.value === 7);
const a14 = ach.milestones.find((m) => m.value === 14);
eq('7 天成就', [a7.unlocked, a7.date], [true, '2026-12-07']);
eq('14 天未解锁', [a14.unlocked, a14.date], [false, null]);
eq('下一里程碑', ach.next, 14);
eq('成就单位', ach.unit, 'day');

console.log('\n== 月历 / 热力图 / 趋势 / 原因 ==');
let cells = monthCells(2026, 11, DAY);
eq('12 月格数', cells.length, 35);
eq('12 月 1 日', cells[1].day, 1);
check('今天标记', cells.find((c) => c && c.date === DAY).isToday);
const heatHabit = base({ track: 'completion', target: 1 });
const heatDays = {};
for (let i = 1; i <= 10; i++) heatDays[`2026-12-${String(i).padStart(2, '0')}`] = day([ev('complete')]);
const heat = yearHeatmap(heatHabit, heatDays, 2026, DAY);
check('热力图有周', heat.weeks.length >= 52);
const heatCell = heat.weeks.flat().find((c) => c.date === '2026-12-10');
eq('热力图今天等级', [heatCell.status, heatCell.level], ['done', 4]);
const trend = trendBuckets(heatHabit, heatDays, 'week', DAY);
eq('本周趋势 7 格', trend.labels.length, 7);
eq('本周趋势值', trend.values, [1, 1, 1, 1, 0, 0, 0]);
const monthly = trendBuckets(heatHabit, heatDays, 'year', DAY);
eq('年度趋势 12 格', monthly.labels.length, 12);
const reasons = reasonStats(abstain, {
  '2026-12-05': day([ev('slip', 1, { reason: '压力' })], '', '压力'),
  '2026-12-06': day([ev('slip', 1, { reason: '无聊' })], '', '太累'),
}, '2026-12-01', DAY);
eq('原因统计', reasons.find((r) => r.reason === '压力').count, 2);
eq('原因统计第二条', reasons.find((r) => r.reason === '无聊').count, 1);

console.log('\n== 日状态 / 今日汇总 ==');
const weeklyLimitDay = base({ kind: 'quit', quit_mode: 'quantity', unit: '杯', limit: 5, limit_scope: 'weekly' });
const wlRecords = {
  '2026-12-07': day([ev('slip', 2)]),
  '2026-12-09': day([ev('slip', 4)]),
};
eq('周限制 12-07 未超', dayStatus(weeklyLimitDay, wlRecords, '2026-12-07', DAY), 'within');
eq('周限制 12-08 未超', dayStatus(weeklyLimitDay, wlRecords, '2026-12-08', DAY), 'within');
eq('周限制 12-09 超限', dayStatus(weeklyLimitDay, wlRecords, '2026-12-09', DAY), 'over');
eq('周限制今天守住中', dayStatus(weeklyLimitDay, wlRecords, '2026-12-10', DAY), 'holding');
const weeklyBuildDay = base({ schedule: { type: 'weekly_count', weekdays: [], weekly_count: 2, interval: 2, anchor: '2026-12-07' }, track: 'completion', target: 2, target_scope: 'weekly' });
const wbRecords = {
  '2026-12-07': day([ev('complete')]),
  '2026-12-08': day([ev('complete')]),
};
eq('周目标无记录日不算完成', dayStatus(weeklyBuildDay, wbRecords, '2026-12-09', DAY), 'none');
eq('周目标有记录日算完成', dayStatus(weeklyBuildDay, wbRecords, '2026-12-07', DAY), 'done');
eq('过去未达标', dayStatus(comp, {}, '2026-12-09', DAY), 'missed');
eq('今天待完成', dayStatus(comp, {}, DAY, DAY), 'pending');
eq('休息日', dayStatus(restHabit, {}, '2026-12-10', DAY), 'rest');
eq('暂停日', dayStatus(paused, {}, '2026-12-06', DAY), 'paused');
eq('未来', dayStatus(comp, {}, '2026-12-11', DAY), 'future');
const summaryData = {
  version: 2,
  habits: [comp, { ...abstain, id: 'hb_b' }, { ...countLimit, id: 'hb_c' }],
  records: {
    hb_a: { [DAY]: day([ev('complete')]) },
    hb_b: {},
    hb_c: {},
  },
  meta: {},
};
const summary = todaySummary(summaryData, DAY);
eq('今日汇总坚持', [summary.buildMet, summary.buildTotal], [1, 1]);
eq('今日汇总戒除', [summary.quitHolding, summary.quitOver, summary.quitTotal], [2, 0, 2]);

console.log('\n== 创建 / 编辑 / 文案 ==');
const created = createHabit({
  name: '  喝水  ', kind: 'build', track: 'quantity', unit: '杯', target: 8,
  schedule: { type: 'daily', weekdays: [], weekly_count: 1, interval: 2, anchor: DAY },
  color: HABIT_COLORS[2].value, start_date: DAY,
}, new Date(2026, 11, 10, 12, 0, 0));
eq('创建名称', created.name, '喝水');
eq('创建目标', [created.target, created.unit, created.target_scope], [8, '杯', 'daily']);
throwsCode('空名拒绝', () => createHabit({ name: '  ' }), 'invalid_name');
const edited = updateHabit(created, { name: '喝水 2', target: 10, kind: 'build', track: 'quantity' });
eq('编辑目标', [edited.name, edited.target], ['喝水 2', 10]);
eq('编辑保留 id', edited.id, created.id);
eq('计划文案', scheduleLabel(weekly), '每周 3 次');
eq('目标文案', targetLabel(created), '每天 8 杯');
eq('限制文案', targetLabel(countLimit), '每天最多 2 次');
eq('失败词', [failWord(abstain), failWord(countLimit)], ['破戒', '超限']);
eq('比率词', [rateLabel(comp), rateLabel(abstain)], ['达标率', '守住率']);
const stDone = computeStats(comp, { [DAY]: day([ev('complete')]) }, DAY);
check('完成文案', progressLine(comp, stDone, 'x').length > 0);
eq('详情归档文案', detailLine(arch, computeStats(arch, {}, DAY)), '已归档，统计停在归档那天。');
eq('进度文案', progressText(countLimit, computeStats(countLimit, { [DAY]: day([ev('slip', 1)]) }, DAY)), '今日 1 / 2 次 · 剩 1');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);