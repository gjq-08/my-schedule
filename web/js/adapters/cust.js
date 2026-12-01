// cust.js - 长春理工大学 kbpro 融合课表适配器
// 运行环境：PortalActivity 注入到 https://kbpro.cust.edu.cn/Schedule/ 页面中执行（经典脚本，非模块）。
// 只调用同源只读接口；登录态由页面 Cookie 提供，本脚本不接触账号密码。
// 字段与合并规则参照 MIT 许可证的 ShiGuangSchedule/shiguang_warehouse CUST 适配器，JS 实现为独立编写。
(function () {
  if (window.__custAdapter) return;

  var INFO_API = 'https://kbpro.cust.edu.cn/Schedule/scheduleInfo';
  var DATA_API = 'https://kbpro.cust.edu.cn/Schedule/getSchedulejson';
  var busy = false;

  var DEFAULT_TIMES = [
    { number: 1, start: '08:00', end: '08:45' },
    { number: 2, start: '08:55', end: '09:35' },
    { number: 3, start: '10:05', end: '10:50' },
    { number: 4, start: '11:00', end: '11:40' },
    { number: 5, start: '13:30', end: '14:15' },
    { number: 6, start: '14:25', end: '15:05' },
    { number: 7, start: '15:35', end: '16:20' },
    { number: 8, start: '16:30', end: '17:10' },
    { number: 9, start: '18:00', end: '18:45' },
    { number: 10, start: '18:45', end: '19:35' },
    { number: 11, start: '19:45', end: '20:30' },
    { number: 12, start: '20:30', end: '21:20' },
  ];

  function post(obj) {
    try {
      if (window.__portalNative) window.__portalNative.postMessage(JSON.stringify(obj));
    } catch (e) { /* 原生侧已销毁 */ }
  }
  function status(text) { post({ action: 'status', text: String(text) }); }
  function toast(text) { post({ action: 'toast', text: String(text) }); }
  function setBusy(v) { busy = !!v; post({ action: 'busy', value: busy }); }
  function text(v) {
    return v === null || v === undefined ? '' : String(v).replace(/\s+/g, ' ').trim();
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function unique(list) { return Array.from(new Set(list)).sort(function (a, b) { return a - b; }); }
  function authError() { return Object.assign(new Error('登录已失效'), { code: 'AUTH' }); }

  async function fetchJson(url, what) {
    var res = await fetch(url, {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json, text/plain, */*' },
    });
    if (res.status === 401 || res.status === 403) throw authError();
    if (!res.ok) throw Object.assign(new Error(what + '失败'), { code: 'HTTP' });
    var type = res.headers.get('content-type') || '';
    if (!type.toLowerCase().includes('application/json')) throw authError();
    return res.json();
  }

  function parseCustWeeks(bits) {
    if (typeof bits !== 'string') return [];
    var out = [];
    for (var i = 1; i < bits.length; i++) {
      if (bits.charAt(i) === '1') out.push(i);
    }
    return out;
  }

  function normalizeCustTeacher(raw) {
    if (!raw) return '';
    return uniqueNames(String(raw).trim().split(/\s+/).filter(Boolean)).join('、');
  }

  function uniqueNames(names) {
    var out = [];
    for (var i = 0; i < names.length; i++) {
      if (out.indexOf(names[i]) < 0) out.push(names[i]);
    }
    return out;
  }

  function teacherKey(raw) {
    return uniqueNames(String(raw || '').trim().split(/\s+/).filter(Boolean)).sort().join('、');
  }

  function buildPosition(item) {
    return [item.campus, item.buildingName, item.classroomName]
      .map(function (v) { return text(v); })
      .filter(Boolean)
      .join(' ') || null;
  }

  function termCode(name, startMonday) {
    var m = String(name || '').match(/(\d{4})\s*[-—–]\s*(\d{4})/);
    var y1 = m ? Number(m[1]) : null;
    var y2 = m ? Number(m[2]) : null;
    var season = /小学期|夏|暑/.test(name) ? 3 : (/第二|春/.test(name) ? 2 : (/第一|秋/.test(name) ? 1 : null));
    if (startMonday) {
      var p = String(startMonday).split('-').map(Number);
      if (p.length === 3 && p[0] && p[1]) {
        if (season === null) season = p[1] >= 8 ? 1 : 2;
        if (y1 === null) {
          if (p[1] >= 8) { y1 = p[0]; y2 = p[0] + 1; } else { y1 = p[0] - 1; y2 = p[0]; }
        }
      }
    }
    return y1 !== null && y2 !== null && season !== null ? (y1 + '-' + y2 + '-' + season) : '';
  }

  function mondayOf(date) {
    var d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    var wd = d.getDay();
    d.setDate(d.getDate() + (wd === 0 ? -6 : 1 - wd));
    return d;
  }
  function dateStr(date) {
    return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
  }

  function parseCustTerm(info, now) {
    now = now || new Date();
    var name = text(info && info.termName);
    var startMonday = String((info && info.schoolStartTime) || '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startMonday)) {
      var week = Number(info && info.weekNum);
      var start = mondayOf(now);
      if (Number.isInteger(week) && week >= 1 && week <= 30) {
        start.setDate(start.getDate() - (week - 1) * 7);
        startMonday = dateStr(start);
      } else {
        var m = name.match(/(\d{4})\s*[-—–]\s*(\d{4})/);
        var y1 = m ? Number(m[1]) : now.getFullYear();
        var season = /第二|春/.test(name) ? 2 : 1;
        var d = new Date(y1, season === 1 ? 8 : 2, 1);
        d.setDate(d.getDate() + ((d.getDay() || 7) === 1 ? 0 : (8 - d.getDay()) % 7));
        startMonday = dateStr(d);
      }
    }
    var code = termCode(name, startMonday);
    if (!name) {
      var p = startMonday.split('-').map(Number);
      var yy = p[1] >= 8 ? p[0] : p[0] - 1;
      name = yy + '-' + (yy + 1) + '学年' + (p[1] >= 8 ? '第一学期' : '第二学期');
      code = termCode(name, startMonday);
    }
    return { name: name, code: code, startMonday: startMonday };
  }

  function mergeCourses(list) {
    if (!Array.isArray(list) || list.length < 2) return (list || []).map(function (c) {
      return Object.assign({}, c, { weeks: unique(c.weeks || []) });
    });
    var out = list.map(function (c) { return Object.assign({}, c, { weeks: unique(c.weeks || []) }); });
    var changed;
    do {
      changed = false;
      out.sort(function (a, b) {
        return a.name.localeCompare(b.name) || a.teacher.localeCompare(b.teacher)
          || (a.position || '').localeCompare(b.position || '') || a.day - b.day
          || a.weeks.join(',').localeCompare(b.weeks.join(','))
          || a.startSection - b.startSection || a.endSection - b.endSection;
      });
      var step1 = [];
      var cur = out[0];
      for (var i = 1; i < out.length; i++) {
        var next = out[i];
        var same = cur.name === next.name && cur.teacher === next.teacher
          && cur.position === next.position && cur.day === next.day
          && cur.weeks.join(',') === next.weeks.join(',');
        if (same && next.startSection <= cur.endSection + 1) {
          if (next.endSection > cur.endSection) cur.endSection = next.endSection;
          changed = true;
        } else {
          step1.push(cur);
          cur = next;
        }
      }
      step1.push(cur);

      step1.sort(function (a, b) {
        return a.name.localeCompare(b.name) || a.teacher.localeCompare(b.teacher)
          || (a.position || '').localeCompare(b.position || '') || a.day - b.day
          || a.startSection - b.startSection || a.endSection - b.endSection;
      });
      var step2 = [];
      cur = step1[0];
      for (var j = 1; j < step1.length; j++) {
        next = step1[j];
        var sameSection = cur.name === next.name && cur.teacher === next.teacher
          && cur.position === next.position && cur.day === next.day
          && cur.startSection === next.startSection && cur.endSection === next.endSection;
        if (sameSection) {
          var merged = unique(cur.weeks.concat(next.weeks));
          if (merged.length !== cur.weeks.length) cur.weeks = merged;
          changed = true;
        } else {
          step2.push(cur);
          cur = next;
        }
      }
      step2.push(cur);
      out = step2;
    } while (changed);
    return out;
  }

  function parseCustCourses(items) {
    var raw = [];
    var display = Object.create(null);
    var timeMap = Object.create(null);
    var skipped = 0;
    (Array.isArray(items) ? items : []).forEach(function (item) {
      var name = text(item.courseName);
      var teacher = teacherKey(item.teacherName);
      var teacherDisplay = normalizeCustTeacher(item.teacherName);
      var position = buildPosition(item);
      var day = Number(item.dayOfWeek);
      var start = Number(item.beginSection);
      var end = Number(item.endSection);
      var weeks = parseCustWeeks(item.weekDescription);
      if (!name || !weeks.length || !Number.isInteger(day) || day < 1 || day > 7
        || !Number.isInteger(start) || !Number.isInteger(end)
        || start < 1 || end < start || end > 14) {
        skipped++;
        return;
      }
      var key = [name, teacher, position || '', day].join('|');
      if (!display[key]) display[key] = teacherDisplay;
      raw.push({ name: name, teacher: teacher, position: position, day: day, startSection: start, endSection: end, weeks: weeks });
      var beginTime = text(item.beginTime);
      var endTime = text(item.endTime);
      if (/^\d{2}:\d{2}$/.test(beginTime) && /^\d{2}:\d{2}$/.test(endTime)) {
        timeMap[start + '-' + end] = { startSection: start, endSection: end, startTime: beginTime, endTime: endTime };
      }
    });

    var courses = mergeCourses(raw).map(function (c) {
      var key = [c.name, c.teacher, c.position || '', c.day].join('|');
      return {
        name: c.name,
        teacher: display[key] || c.teacher || null,
        position: c.position,
        day: c.day,
        startSection: c.startSection,
        endSection: c.endSection,
        weeks: c.weeks,
      };
    });
    courses.sort(function (a, b) {
      return a.day - b.day || a.startSection - b.startSection || a.endSection - b.endSection || a.name.localeCompare(b.name);
    });

    var sectionTimes = DEFAULT_TIMES.map(function (slot) {
      return { section: slot.number, start: slot.start, end: slot.end };
    });
    Object.keys(timeMap).forEach(function (key) {
      var item = timeMap[key];
      var first = sectionTimes[item.startSection - 1];
      var last = sectionTimes[item.endSection - 1];
      if (first && item.startTime) first.start = item.startTime;
      if (last && item.endTime) last.end = item.endTime;
    });

    return { courses: courses, sectionTimes: sectionTimes, skipped: skipped };
  }

  function fail(err) {
    var code = err && err.code;
    if (code === 'AUTH') {
      status('请先登录');
      toast('登录已失效，请重新登录长理融合课表');
    } else if (code === 'EMPTY') {
      status('该学期没有排课');
      toast('课表里没有解析到课程，请确认当前学期有课');
    } else if (code === 'HTTP') {
      status('教务服务暂时不可用');
      toast('长理课表服务暂时不可用，请稍后重试');
    } else {
      status('导入未完成');
      toast((err && err.message) || '导入失败，请稍后重试');
    }
    setBusy(false);
  }

  function start() {
    if (busy) return Promise.resolve();
    setBusy(true);
    status('正在读取长理课表…');
    var info = null;
    return Promise.resolve().then(function () {
      return fetchJson(INFO_API, '读取学期信息').then(function (value) { info = value; });
    }).then(function () {
      return fetchJson(DATA_API, '读取课程数据');
    }).then(function (items) {
      var parsed = parseCustCourses(items);
      if (!parsed.courses.length) throw Object.assign(new Error('课表为空'), { code: 'EMPTY' });
      var term = parseCustTerm(info, new Date());
      var maxWeek = 0;
      parsed.courses.forEach(function (c) {
        var last = c.weeks.length ? c.weeks[c.weeks.length - 1] : 0;
        if (last > maxWeek) maxWeek = last;
      });
      var totalWeeks = Math.max(1, Math.min(30, maxWeek || 20));
      status('共 ' + parsed.courses.length + ' 门课程，正在生成预览…');
      post({
        action: 'save',
        payload: {
          term: { code: term.code, name: term.name, startMonday: term.startMonday, totalWeeks: totalWeeks },
          courses: parsed.courses,
          sectionTimes: parsed.sectionTimes,
          source: 'cust',
          skipped: parsed.skipped,
        },
      });
    }).catch(fail);
  }

  window.__portalAdapter = { start: start, version: '1.0.0' };
  window.__custAdapter = window.__portalAdapter;
  post({ action: 'ready', version: '1.0.0' });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parseCustWeeks: parseCustWeeks,
      normalizeCustTeacher: normalizeCustTeacher,
      parseCustTerm: parseCustTerm,
      parseCustCourses: parseCustCourses,
      start: start,
    };
  }
})();