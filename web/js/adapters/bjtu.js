// bjtu.js - 北京交通大学 AA 教务课表适配器
// 运行环境：PortalActivity 注入到 https://aa.bjtu.edu.cn/ 页面中执行（经典脚本，非模块）。
// 只读取页面表格；登录态由页面 Cookie 提供，本脚本不接触账号密码。
// 字段格式参照 MIT 许可证的 HFDLYS/BJTUselfService，JS 实现为独立编写。
(function () {
  if (window.__bjtuAdapter) return;

  var callbacks = Object.create(null);
  var busy = false;

  window.__portalCallback = function (id, json) {
    var cb = callbacks[id];
    if (!cb) return;
    delete callbacks[id];
    var value = null;
    try { value = JSON.parse(json); } catch (e) { value = null; }
    cb(value);
  };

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

  function normalizeWeeks(raw) {
    return String(raw || '')
      .replace(/（/g, '(').replace(/）/g, ')')
      .replace(/，/g, ',').replace(/、/g, ',').replace(/；/g, ',').replace(/;/g, ',')
      .replace(/[－—–~～至]/g, '-')
      .replace(/\s+/g, '')
      .replace(/\((单|双)周\)/g, '($1)')
      .replace(/单周/g, '周(单)')
      .replace(/双周/g, '周(双)');
  }

  function parseBjtuWeeks(raw) {
    var s = normalizeWeeks(raw);
    var out = [];
    var re = /((?:\d{1,2}(?:-\d{1,2})?)(?:,\d{1,2}(?:-\d{1,2})?)*)周(?:\((单|双)\))?/g;
    var m;
    while ((m = re.exec(s))) {
      var parts = m[1].split(',');
      var parity = m[2] || '';
      for (var i = 0; i < parts.length; i++) {
        var range = parts[i].split('-');
        var a = Number(range[0]);
        var b = Number(range[1] || range[0]);
        if (!a || !b || a > b) continue;
        for (var w = a; w <= b && w <= 30; w++) {
          if (parity === '单' && w % 2 === 0) continue;
          if (parity === '双' && w % 2 === 1) continue;
          if (out.indexOf(w) < 0) out.push(w);
        }
      }
    }
    return out.sort(function (x, y) { return x - y; });
  }

  function seasonNumber(ch) {
    if (ch === '一' || ch === '1') return 1;
    if (ch === '二' || ch === '2') return 2;
    if (ch === '三' || ch === '3') return 3;
    return null;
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

  function estimateStart(y1, season) {
    var d = new Date(y1, season === 1 ? 8 : 2, 1);
    var wd = d.getDay();
    d.setDate(d.getDate() + (wd === 0 ? 1 : (8 - wd) % 7));
    return d;
  }

  function parseBjtuTerm(raw, now, currentWeek) {
    now = now || new Date();
    var s = text(raw);
    var m = s.match(/(\d{4})\s*[-—–]\s*(\d{4})\s*学年\s*第?\s*([一二三1-3])\s*学期/);
    var w = !m && s.match(/(\d{4})\s*[-—–]\s*(\d{4})\s*学年\s*(秋季|春季|小学期|夏季)/);
    var y1;
    var y2;
    var season;
    if (m) {
      y1 = Number(m[1]);
      y2 = Number(m[2]);
      season = seasonNumber(m[3]);
    } else if (w) {
      y1 = Number(w[1]);
      y2 = Number(w[2]);
      season = /秋/.test(w[3]) ? 1 : /春/.test(w[3]) ? 2 : 3;
    } else {
      var month = now.getMonth() + 1;
      if (month >= 8) {
        y1 = now.getFullYear();
        season = 1;
      } else if (month >= 2) {
        y1 = now.getFullYear() - 1;
        season = 2;
      } else {
        y1 = now.getFullYear() - 1;
        season = 1;
      }
      y2 = y1 + 1;
    }

    var week = Number(currentWeek);
    if (!Number.isInteger(week) || week < 1 || week > 30) {
      var wm = s.match(/(?:当前|本周|教学周)\s*第?\s*(\d{1,2})\s*周/);
      week = wm ? Number(wm[1]) : 0;
    }
    if (!week) {
      var hm = s.slice(0, 400).match(/第\s*(\d{1,2})\s*周/);
      week = hm ? Number(hm[1]) : 0;
    }

    var start = week ? mondayOf(now) : estimateStart(y1, season);
    if (week) start.setDate(start.getDate() - (week - 1) * 7);

    return {
      name: y1 + '-' + y2 + '学年' + (season === 1 ? '第一学期' : season === 2 ? '第二学期' : '小学期'),
      code: y1 + '-' + y2 + '-' + season,
      startMonday: dateStr(start),
      estimated: true,
    };
  }

  function firstSpanText(el) {
    if (!el) return '';
    var span = el.querySelector('span');
    return text(span ? span.textContent : el.textContent);
  }

  function parseFragment(html) {
    var div = document.createElement('div');
    div.innerHTML = String(html || '');
    return div;
  }

  function looksLikeCourseName(name) {
    if (!name) return false;
    if (/^\d+$/.test(name)) return false;
    if (/周(?:\([单双]\))?$/.test(name)) return false;
    if (/^\d{4}-\d{4}学年/.test(name)) return false;
    return true;
  }

  function extractCourse(el, day, period) {
    if (!el || !text(el.textContent)) return null;
    var html = el.innerHTML || '';
    var parts = html.split(/<br\s*\/?>/i);
    var name = '';
    var id = '';
    if (parts.length >= 2) {
      id = text(parseFragment(parts[0]).textContent);
      name = firstSpanText(parseFragment(parts.slice(1).join('<br>')));
    } else {
      var spans = el.querySelectorAll('span');
      for (var s = 0; s < spans.length; s++) {
        var candidate = text(spans[s].textContent);
        if (candidate && !spans[s].className && looksLikeCourseName(candidate)) {
          name = candidate;
          break;
        }
      }
      if (!name) name = text(el.textContent);
    }
    name = text(name);
    if (!looksLikeCourseName(name)) return null;

    var teacherEl = el.querySelector('div[style*="max-width"] i') || el.querySelector('i');
    var teacher = teacherEl ? text(teacherEl.textContent) : '';
    var weekEl = el.querySelector('div[style*="max-width"]');
    var weeksText = weekEl ? text(weekEl.textContent) : text(el.textContent);
    var weeks = parseBjtuWeeks(weeksText);
    if (!weeks.length) return null;
    var placeEl = el.querySelector('span.text-muted');
    var place = placeEl ? text(placeEl.textContent) : '';

    if (name === teacher || name === place) return null;
    return {
      name: name,
      teacher: teacher || null,
      position: place || null,
      day: day,
      startSection: Math.max(1, (period - 1) * 2 + 1),
      endSection: Math.min(14, period * 2),
      weeks: weeks,
      courseId: id || null,
    };
  }

  function findScheduleTable(doc) {
    var tables = doc.querySelectorAll('table');
    var fallback = null;
    for (var i = 0; i < tables.length; i++) {
      var rows = tables[i].querySelectorAll('tr');
      if (!rows.length) continue;
      if (!fallback) fallback = tables[i];
      for (var r = 0; r < Math.min(rows.length, 3); r++) {
        var tds = rows[r].querySelectorAll('td');
        if (tds.length >= 7) return tables[i];
      }
    }
    return fallback;
  }

  function weekdayOf(value) {
    var m = String(value || '').match(/星期([一二三四五六日天])/);
    if (!m) return 0;
    return { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 7, 天: 7 }[m[1]] || 0;
  }

  function parseBjtuSchedule(doc) {
    var result = { courses: [], skipped: 0, diagnostic: null };
    var table = findScheduleTable(doc);
    if (!table) return result;

    var rows = table.querySelectorAll('tr');
    var headerIndex = -1;
    var dayCols = {};
    for (var r = 0; r < Math.min(rows.length, 5); r++) {
      var tds = rows[r].querySelectorAll('td');
      var found = 0;
      for (var c = 0; c < tds.length; c++) {
        var day = weekdayOf(tds[c].textContent);
        if (day) { dayCols[c] = day; found++; }
      }
      if (found >= 3) { headerIndex = r; break; }
    }

    var debugCell = null;
    var dataIndex = 0;
    for (var rowIndex = headerIndex >= 0 ? headerIndex + 1 : 1; rowIndex < rows.length; rowIndex++) {
      var row = rows[rowIndex];
      var cells = row.querySelectorAll('td');
      if (cells.length < 2) continue;
      dataIndex++;
      var period = dataIndex;
      var pm = text(cells[0].textContent).match(/第\s*([一二三四五六七八九十\d]+)\s*(?:大)?节/);
      if (pm) {
        var n = pm[1];
        var map = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9, 十: 10 };
        period = /^\d+$/.test(n) ? Number(n) : map[n[0]] || period;
      }
      if (period < 1 || period > 7) continue;

      for (var col = 1; col < cells.length; col++) {
        var dayNo = dayCols[col] || col;
        if (dayNo < 1 || dayNo > 7) continue;
        var cell = cells[col];
        if (!debugCell) debugCell = cell.innerHTML.slice(0, 1200);
        var children = cell.children;
        if (!children.length) {
          var one = extractCourse(cell, dayNo, period);
          if (one) result.courses.push(one);
          else if (text(cell.textContent)) result.skipped++;
          continue;
        }
        for (var k = 0; k < children.length; k++) {
          var course = extractCourse(children[k], dayNo, period);
          if (course) result.courses.push(course);
          else if (text(children[k].textContent)) result.skipped++;
        }
      }
    }

    if (debugCell) {
      result.diagnostic = {
        cell: debugCell,
        picked: result.courses.slice(0, 5).map(function (c) {
          return c.name + '|' + c.day + '|' + c.startSection + '-' + c.endSection + '|' + (c.position || '');
        }).join(' | ').slice(0, 600),
      };
    }
    return result;
  }

  function findCurrentWeek(doc) {
    var selects = doc.querySelectorAll('select');
    for (var i = 0; i < selects.length; i++) {
      var opt = selects[i].querySelector('option[selected]');
      var m = opt && String(opt.textContent || '').match(/第?\s*(\d{1,2})\s*周/);
      if (m) return Number(m[1]);
    }
    var nodes = doc.querySelectorAll('[class],[id]');
    for (var j = 0; j < nodes.length; j++) {
      var mark = String(nodes[j].className || '') + ' ' + String(nodes[j].id || '');
      if (!/week|周次|教学周/i.test(mark)) continue;
      var wm = String(nodes[j].textContent || '').match(/第?\s*(\d{1,2})\s*周/);
      if (wm) return Number(wm[1]);
    }
    return 0;
  }

  function dedupe(list) {
    var seen = Object.create(null);
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      var key = [c.name, c.teacher || '', c.position || '', c.day, c.startSection, c.endSection, c.weeks.join(',')].join('|');
      if (seen[key]) continue;
      seen[key] = 1;
      out.push(c);
    }
    return out;
  }

  function fail(err) {
    var code = err && err.code;
    if (code === 'EMPTY') {
      status('该学期没有排课');
      toast('课表里没有解析到课程，请确认已登录并停留在课表页');
    } else if (code === 'FORMAT') {
      status('教务页面结构有变化');
      toast('未找到课表表格，请确认已登录并停留在课表页');
    } else {
      status('导入未完成');
      toast((err && err.message) || '导入失败，请稍后重试');
    }
    setBusy(false);
  }

  function start() {
    if (busy) return Promise.resolve();
    setBusy(true);
    status('正在读取北交大课表…');
    return Promise.resolve().then(function () {
      var parsed = parseBjtuSchedule(document);
      if (!parsed.courses.length) {
        throw Object.assign(new Error('课表为空'), { code: 'EMPTY' });
      }
      var courses = dedupe(parsed.courses);
      var bodyText = document.body ? (document.body.innerText || document.body.textContent || '') : '';
      if (!bodyText && document.documentElement) bodyText = document.documentElement.textContent || '';
      var term = parseBjtuTerm(bodyText, new Date(), findCurrentWeek(document));
      var maxWeek = 0;
      for (var i = 0; i < courses.length; i++) {
        var ws = courses[i].weeks;
        if (ws.length && ws[ws.length - 1] > maxWeek) maxWeek = ws[ws.length - 1];
      }
      var totalWeeks = Math.max(1, Math.min(30, maxWeek || 20));
      var payload = {
        term: { code: term.code, name: term.name, startMonday: term.startMonday, totalWeeks: totalWeeks },
        courses: courses,
        source: 'bjtu',
        estimatedStart: term.estimated,
        skipped: parsed.skipped,
        diagnostic: parsed.diagnostic,
      };
      status('共 ' + courses.length + ' 门课程，正在生成预览…');
      post({ action: 'save', payload: payload });
    }).catch(fail);
  }

  window.__portalAdapter = { start: start, version: '1.0.0' };
  window.__bjtuAdapter = window.__portalAdapter;
  post({ action: 'ready', version: '1.0.0' });
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      parseBjtuWeeks: parseBjtuWeeks,
      parseBjtuTerm: parseBjtuTerm,
      parseBjtuSchedule: parseBjtuSchedule,
      start: start,
    };
  }
})();