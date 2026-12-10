// test-checkin.mjs - v4.28 打卡核心逻辑
import {
  CHECKIN_VERSION, HABIT_COLORS, normalizeCheckinData, emptyCheckinData,
  isScheduled, formatSchedule, computeStats, streakText, streakLabel,
  milestoneLine, pickLine, progressLine, detailLine, footerLine, dayOffLine,
  monthCells, nextScheduledDate, toggleRecord, hasRecord, getCheckinSummary,
  createTheme, updateTheme, fmtMonthDay, weekdayOf, addDays,
  failWord, rateLabel, totalLabel,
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
const theme = (patch = {}) => ({
  id: 'ck_a', name: '背单词', color: HABIT_COLORS[0].value,
  kind: 'build', record_mode: 'success', frequency: 'daily',
  weekdays: [], start_date: '2026-12-01', created_at: '2026-12-01',
  archived_at: null, ...patch,
});

console.log('\n== 日期与归一化 ==');
eq('版本号', CHECKIN_VERSION, 1);
eq('周一', weekdayOf('2026-12-07'), 1);
eq('周四', weekdayOf('2026-12-10'), 4);
eq('加一天跨月', addDays('2026-12-31', 1), '2027-01-01');
eq('减一天', addDays('2026-12-01', -1), '2026-11-30');
eq('日期标签', fmtMonthDay('2026-12-08'), '12月8日');
eq('空数据', normalizeCheckinData(null), emptyCheckinData());

const normalized = normalizeCheckinData({
  themes: [
    theme(),
    theme({ id: 'ck_b', frequency: 'weekly', weekdays: [3, 1, 1] }),
    theme({ id: 'ck_bad_week', frequency: 'weekly', weekdays: [] }),
    theme({ id: 'ck_blank', name: '   ' }),
    theme({ id: 'ck_long', name: '一'.repeat(30) }),
    theme({ id: 'ck_defaults', kind: 'x', record_mode: 'x' }),
  ],
  records: {
    ck_a: ['2026-12-03', '2026-12-01', '2026-12-03', 'bad'],
    ck_b: ['2026-12-09'],
    orphan: ['2026-12-01'],
  },
}, '2026-12-10');
eq('有效主题数', normalized.themes.length, 4);
eq('周次排序去重', normalized.themes[1].weekdays, [1, 3]);
eq('空星期被丢弃', normalized.themes.some((t) => t.id === 'ck_bad_week'), false);
eq('空名被丢弃', normalized.themes.some((t) => t.id === 'ck_blank'), false);
eq('名称截断 20 字', normalized.themes.find((t) => t.id === 'ck_long').name.length, 20);
eq('缺省字段兜底', [normalized.themes.find((t) => t.id === 'ck_defaults').kind, normalized.themes.find((t) => t.id === 'ck_defaults').record_mode], ['build', 'success']);
eq('记录去重排序', normalized.records.ck_a, ['2026-12-01', '2026-12-03']);
eq('孤立记录丢弃', Object.prototype.hasOwnProperty.call(normalized.records, 'orphan'), false);

console.log('\n== 频率 ==');
check('每天型任意日期', isScheduled(theme(), '2026-12-10'));
const weekly = theme({ frequency: 'weekly', weekdays: [1, 3, 5], start_date: '2026-12-07' });
check('周一命中', isScheduled(weekly, '2026-12-07'));
check('周二不命中', !isScheduled(weekly, '2026-12-08'));
check('周三命中', isScheduled(weekly, '2026-12-09'));
check('周四不命中', !isScheduled(weekly, '2026-12-10'));
eq('每天文案', formatSchedule(theme()), '每天');
eq('星期文案', formatSchedule(weekly), '周一·三·五');
eq('七天视作每天', formatSchedule(theme({ frequency: 'weekly', weekdays: [1, 2, 3, 4, 5, 6, 7] })), '每天');

console.log('\n== 坚持时记录 ==');
let s = computeStats(theme(), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-05'], '2026-12-05');
eq('当前连续（4 号漏打）', s.current, 1);
eq('最长连续', s.longest, 3);
eq('累计打卡', s.total, 4);
eq('计划日数', s.scheduled, 5);
eq('完成率', s.ratio, 0.8);
eq('已坚持天数', s.daysSinceStart, 5);
check('今天已打', s.todayRecorded);

s = computeStats(theme(), ['2026-12-01', '2026-12-02'], '2026-12-03');
eq('今天未打不断签', s.current, 2);
eq('今天未打仍计分母', s.ratio, 2 / 3);
check('今天未打', !s.todayRecorded);

const weeklyStats = computeStats(weekly, ['2026-12-07', '2026-12-09'], '2026-12-10');
eq('指定星期当前连续', weeklyStats.current, 2);
eq('指定星期最长', weeklyStats.longest, 2);
eq('指定星期计划日', weeklyStats.scheduled, 2);
eq('指定星期完成率', weeklyStats.ratio, 1);

s = computeStats(theme({ archived_at: '2026-12-04' }), ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'], '2026-12-10');
eq('归档冻结连续', s.current, 4);
eq('归档冻结最长', s.longest, 4);
eq('归档冻结天数', s.daysSinceStart, 4);
eq('归档冻结计划日', s.scheduled, 4);

s = computeStats(theme({ archived_at: '2026-12-04' }), ['2026-12-01', '2026-12-02'], '2026-12-10');
eq('归档日漏打归零', s.current, 0);
eq('归档日漏打最长仍保留', s.longest, 2);

s = computeStats(theme({ start_date: '2026-12-20' }), [], '2026-12-10');
eq('未来开始为空', [s.current, s.longest, s.scheduled, s.daysSinceStart], [0, 0, 0, 0]);

console.log('\n== 破功时记录 ==');
const slip = theme({ record_mode: 'slip', kind: 'quit', name: '不玩手机' });
s = computeStats(slip, ['2026-12-04'], '2026-12-05');
eq('破功后当前连续', s.current, 1);
eq('破功前两天最长', s.longest, 3);
eq('破功次数', s.total, 1);
eq('守住率', s.ratio, 0.8);
eq('上次破功', s.lastRecord, '2026-12-04');
eq('今天无破功', s.todayRecorded, false);

s = computeStats(slip, ['2026-12-05'], '2026-12-05');
eq('当天破功归零', s.current, 0);
check('当天破功已记录', s.todayRecorded);

const weeklySlip = theme({ record_mode: 'slip', frequency: 'weekly', weekdays: [1, 3, 5], start_date: '2026-12-07' });
s = computeStats(weeklySlip, ['2026-12-09'], '2026-12-11');
eq('星期型破功当前', s.current, 1);
eq('星期型破功最长', s.longest, 1);
eq('星期型守住率', s.ratio, 2 / 3);

s = computeStats(slip, [], '2026-12-05');
eq('从未破功连续', s.current, 5);
eq('从未破功最长', s.longest, 5);
eq('从未破功守住率', s.ratio, 1);

console.log('\n== 文案 ==');
eq('连续文案', streakText(theme(), 12), '连续 12 天');
eq('守住次数', streakText(theme({ kind: 'quit', frequency: 'weekly' }), 3), '守住 3 次');
eq('没漏文案', streakText(theme({ record_mode: 'slip' }), 4), '4 天没漏');
eq('没破功文案', streakText(slip, 9), '9 天没破功');
eq('零天文案', streakText(theme(), 0), '今天开始');
eq('连续标签', streakLabel(theme({ kind: 'quit' }), 3), '连续守住 3 天');
eq('没漏标签', streakLabel(theme({ record_mode: 'slip' }), 4), '连续 4 天没漏');
eq('里程碑 7', milestoneLine(7), '一周了。');
eq('非里程碑', milestoneLine(8), '');
const line = pickLine(['a', 'b', 'c'], '2026-12-10:ck_a');
eq('文案同日稳定', pickLine(['a', 'b', 'c'], '2026-12-10:ck_a'), line);
eq('剩余件数', progressLine({ theme: theme(), stats: { current: 1 }, done: 1, total: 3, seed: 'x' }), '还剩 2 件。');
eq('全完成里程碑优先', progressLine({ theme: theme(), stats: { current: 7 }, done: 3, total: 3, seed: 'x' }), '一周了。');
eq('破功当天文案', ['记下了，明天重新开始。', '没事，明天再来。', '今天算了，明天继续。'].includes(
  progressLine({ theme: slip, stats: { current: 0, todayRecorded: true }, done: 0, total: 0, seed: 'x' }),
), true);
eq('新主题详情', detailLine(theme(), computeStats(theme(), [], '2026-12-10')), '先打今天的卡，别的以后再说。');
eq('归档详情', detailLine(theme({ archived_at: '2026-12-05' }), computeStats(theme({ archived_at: '2026-12-05' }), [], '2026-12-10')), '已归档，统计停在归档那天。');
eq('从未破功详情', detailLine(slip, computeStats(slip, [], '2026-12-05')), '还没破过功。');
eq('失败词 戒除', failWord(slip), '破功');
eq('失败词 养成', failWord(theme({ record_mode: 'slip' })), '没做到');
eq('比率标签 戒除', rateLabel(slip), '守住率');
eq('比率标签 养成', rateLabel(theme()), '完成率');
eq('累计标签 养成破功', totalLabel(theme({ record_mode: 'slip' })), '漏做次数');
eq('累计标签 戒除破功', totalLabel(slip), '破功次数');
eq('养成破功详情', detailLine(theme({ record_mode: 'slip' }), computeStats(theme({ record_mode: 'slip' }), [], '2026-12-05')), '还没漏过。');
const slipDay1 = theme({ record_mode: 'slip', kind: 'quit', start_date: '2026-12-10' });
eq('破功新主题第 1 天', detailLine(slipDay1, computeStats(slipDay1, [], '2026-12-10')), '第 1 天。');
const slipWaiting = theme({ record_mode: 'slip', kind: 'quit', frequency: 'weekly', weekdays: [1], start_date: '2026-12-10' });
eq('破功新主题未到计划日', detailLine(slipWaiting, computeStats(slipWaiting, [], '2026-12-10')), '先放着，破功了再来记。');
const missWaiting = theme({ record_mode: 'slip', kind: 'build', frequency: 'weekly', weekdays: [1], start_date: '2026-12-10' });
eq('养成破功新主题未到计划日', detailLine(missWaiting, computeStats(missWaiting, [], '2026-12-10')), '先放着，漏了再来记。');
check('页脚按方式区分', footerLine(theme()) !== footerLine(slip));
check('养成破功页脚不同于戒除', footerLine(theme({ record_mode: 'slip' })) !== footerLine(slip));
eq('无安排文案池', ['今天没有打卡。', '今天不用打卡，休息。'].includes(dayOffLine('seed')), true);

console.log('\n== 月历 ==');
let cells = monthCells(2026, 11, '2026-12-10');
eq('12 月补位', cells[0], null);
eq('12 月 1 日位置', cells[1].day, 1);
eq('12 月总格数', cells.length, 35);
check('今天标记', cells.find((c) => c && c.date === '2026-12-10').isToday);
check('明天是未来', cells.find((c) => c && c.date === '2026-12-11').future);
cells = monthCells(2026, 11, '2026-12-31');
eq('月末无未来', cells.filter((c) => c && c.future).length, 0);

console.log('\n== 下一个安排 ==');
let next = nextScheduledDate([theme()], '2026-12-11');
eq('每天型下一个', next.date, '2026-12-11');
next = nextScheduledDate([weekly], '2026-12-12');
eq('周一型下一个', next.date, '2026-12-14');
eq('找不到安排', nextScheduledDate([theme({ frequency: 'weekly', weekdays: [1] })], '2026-12-15', 3), null);

console.log('\n== 记录切换 ==');
const data = {
  version: 1,
  themes: [theme(), weekly, theme({ id: 'ck_arch', archived_at: '2026-12-05' })],
  records: {},
};
let res = toggleRecord(data, 'ck_a', '2026-12-05', '2026-12-05');
eq('新增记录', [res.added, data.records.ck_a], [true, ['2026-12-05']]);
check('记录存在', hasRecord(data, 'ck_a', '2026-12-05'));
res = toggleRecord(data, 'ck_a', '2026-12-05', '2026-12-05');
eq('取消记录', [res.added, data.records.ck_a], [false, []]);
eq('未来不可记录', toggleRecord(data, 'ck_a', '2026-12-06', '2026-12-05'), null);
eq('非计划日不可记录', toggleRecord(data, 'ck_b', '2026-12-08', '2026-12-10'), null);
eq('开始日前不可记录', toggleRecord(data, 'ck_a', '2026-11-30', '2026-12-05'), null);
eq('汇总', getCheckinSummary({ themes: [theme(), weekly], records: { ck_a: ['2026-12-01'] } }), { themes: 2, records: 1 });

console.log('\n== 创建与编辑 ==');
throwsCode('周重复必须选星期', () => createTheme({ name: '跑步', frequency: 'weekly', weekdays: [] }, new Date(2026, 11, 10)), 'invalid_weekdays');
throwsCode('空名不能创建', () => createTheme({ name: '  ' }), 'invalid_name');
const created = createTheme({ name: '  早睡  ', frequency: 'weekly', weekdays: [5, 1], start_date: '2026-12-20' }, new Date(2026, 11, 10));
eq('创建名称去空格', created.name, '早睡');
eq('创建星期排序', created.weekdays, [1, 5]);
eq('开始日不晚于今天', created.start_date, '2026-12-10');
eq('默认类型与方式', [created.kind, created.record_mode], ['build', 'success']);
eq('默认归档为空', created.archived_at, null);

throwsCode('记录方式锁定', () => updateTheme(theme(), { record_mode: 'slip' }), 'record_mode_locked');
throwsCode('开始日期锁定', () => updateTheme(theme(), { start_date: '2026-12-02' }), 'start_date_locked');
throwsCode('改成空星期被拒', () => updateTheme(theme(), { frequency: 'weekly', weekdays: [] }), 'invalid_weekdays');
const updated = updateTheme(theme(), { name: ' 背单词 2 ', color: HABIT_COLORS[2].value, kind: 'quit', frequency: 'weekly', weekdays: [1, 3] });
eq('编辑名称', updated.name, '背单词 2');
eq('编辑颜色', updated.color, HABIT_COLORS[2].value);
eq('编辑类型', updated.kind, 'quit');
eq('编辑频率', [updated.frequency, updated.weekdays], ['weekly', [1, 3]]);
eq('编辑不动记录方式', updated.record_mode, 'success');

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);