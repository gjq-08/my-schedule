// checkin-bridge.js - 习惯与待办的双向联动
// 兼容现有 todos 结构：生成的待办仍是普通待办，只是多了 habit_id/habit_date。
import {
  todayStr, isScheduled, isRestDay, isPausedOn, addDays, periodUnit,
  dayAmount, daySlipAmount, computeStats, achievements, scheduleLabel, targetLabel,
  addHabitEvent, dayStatus, unitLabel,
} from './checkin-core.js';
import { loadCheckinData, saveCheckinData, habitById } from './checkin-store.js';
import { loadTodos, saveTodos } from './pages/todos.js';

function canGenerate(habit) {
  if (habit.archived_at) return false;
  if (habit.kind === 'build') {
    return habit.track === 'completion' || habit.target_scope === 'daily' || habit.schedule.type === 'weekly_count';
  }
  return habit.quit_mode === 'abstain';
}

function generatedId(habitId, date) {
  return `habit_${habitId}_${date}`.replace(/[^a-zA-Z0-9_-]/g, '_');
}

function isDoneForTodo(habit, records, date) {
  if (habit.kind === 'build') {
    const st = computeStats(habit, records, date);
    return periodUnit(habit) === 'week' ? st.weekMet : st.todayStatus === 'done';
  }
  const day = (records || {})[date];
  return !!day && day.events.some((e) => e.type === 'kept');
}

export function ensureHabitTodos(date = todayStr()) {
  const data = loadCheckinData();
  const todos = loadTodos();
  let changed = false;
  const add = [];

  for (const habit of data.habits) {
    if (!habit.generate_todo || !canGenerate(habit)) continue;
    if (!isScheduled(habit, date) || isRestDay(habit, date) || isPausedOn(habit, date)) continue;
    if ((habit.todo_dismissed || []).includes(date)) continue;
    const records = data.records[habit.id] || {};
    if (isDoneForTodo(habit, records, date)) continue;

    const existing = todos.find((t) => t.habit_id === habit.id && t.habit_date === date);
    if (existing) continue;

    add.push({
      id: generatedId(habit.id, date),
      title: habit.kind === 'quit' ? `守住 · ${habit.name}` : habit.name,
      note: habit.kind === 'quit'
        ? '确认今天没有破戒'
        : `今日目标：${targetLabel(habit)}${habit.reminder_time ? ' · ' + habit.reminder_time : ''}`,
      completed: false,
      created_at: new Date().toISOString(),
      due_date: date,
      due_time: habit.reminder_time || null,
      priority: 'low',
      remind_minutes: null,
      daily_repeat: false,
      course_id: null,
      habit_id: habit.id,
      habit_date: date,
      habit_generated: true,
    });
  }

  if (add.length) {
    saveTodos([...add, ...todos]);
    changed = true;
  }

  // 已经完成的习惯，把当天生成的待办标记完成
  const latestTodos = changed ? loadTodos() : todos;
  let synced = false;
  for (const todo of latestTodos) {
    if (!todo.habit_id || !todo.habit_date) continue;
    const habit = habitById(data, todo.habit_id);
    if (!habit) continue;
    const done = isDoneForTodo(habit, data.records[habit.id] || {}, todo.habit_date);
    if (!!todo.completed !== done) {
      todo.completed = done;
      synced = true;
    }
  }
  if (synced) saveTodos(latestTodos);
  return { added: add.length, synced };
}

export function syncTodosFromHabit(habitId, date = todayStr()) {
  const data = loadCheckinData();
  const habit = habitById(data, habitId);
  if (!habit) return;
  const todos = loadTodos();
  const done = isDoneForTodo(habit, data.records[habitId] || {}, date);
  let changed = false;

  for (const todo of todos) {
    if (todo.habit_id === habitId && todo.habit_date === date) {
      if (!!todo.completed !== done) { todo.completed = done; changed = true; }
    }
    if (habit.todo_id && todo.id === habit.todo_id) {
      if (todo.daily_repeat) {
        const next = done ? date : null;
        if (todo.last_done_date !== next) { todo.last_done_date = next; changed = true; }
      } else if (!!todo.completed !== done) {
        todo.completed = done;
        changed = true;
      }
    }
  }
  if (changed) saveTodos(todos);
}

function addTodoEvent(data, habit, date, todo) {
  if (habit.kind === 'build') {
    const st = computeStats(habit, data.records[habit.id] || {}, date);
    if (habit.track === 'completion') {
      if (st.todayStatus !== 'done') {
        addHabitEvent(data, habit.id, date, { type: 'complete', amount: 1, source: 'todo', todo_id: todo.id }, todayStr());
      }
    } else {
      const unit = periodUnit(habit);
      const remain = unit === 'week'
        ? Math.max(0, st.weekTarget - st.weekProgress)
        : Math.max(0, st.todayTarget - st.todayAmount);
      if (remain > 0) {
        addHabitEvent(data, habit.id, date, { type: 'progress', amount: remain, source: 'todo', todo_id: todo.id }, todayStr());
      }
    }
  } else if (habit.quit_mode === 'abstain') {
    const day = data.records[habit.id]?.[date];
    if (!day || !day.events.some((e) => e.type === 'kept')) {
      addHabitEvent(data, habit.id, date, { type: 'kept', amount: 1, source: 'todo', todo_id: todo.id }, todayStr());
    }
  }
}

export function handleTodoToggle(todo, completed) {
  if (!todo || !todo.id) return;
  const data = loadCheckinData();
  let habit = null;
  let generated = false;

  if (todo.habit_id) {
    habit = habitById(data, todo.habit_id);
    generated = true;
  } else {
    habit = data.habits.find((h) => h.todo_id === todo.id);
  }
  if (!habit) return;

  const date = todo.habit_date || todayStr();
  if (completed) {
    addTodoEvent(data, habit, date, todo);
  } else if (generated) {
    // 生成型待办取消勾选时，等同于撤销当天这次习惯记录
    const day = data.records[habit.id]?.[date];
    if (day) {
      if (habit.kind === 'build') day.events = day.events.filter((e) => e.type !== 'progress' && e.type !== 'complete');
      else day.events = day.events.filter((e) => e.type !== 'kept');
    }
  } else {
    // 关联型待办与习惯视为同一条：取消勾选时撤销当天对应的完成/守住记录
    const day = data.records[habit.id]?.[date];
    if (day) {
      if (habit.kind === 'build') day.events = day.events.filter((e) => e.type !== 'progress' && e.type !== 'complete');
      else day.events = day.events.filter((e) => e.type !== 'kept');
    }
  }

  saveCheckinData(data);
  if (completed) syncTodosFromHabit(habit.id, date);
}

export function removeHabitTodos(habitId) {
  const today = todayStr();
  const todos = loadTodos();
  const next = todos.filter((t) => !(t.habit_id === habitId && !t.completed && (t.habit_date || '') >= today));
  if (next.length !== todos.length) saveTodos(next);
}

export function onTodoDeleted(todo) {
  if (!todo || !todo.id) return;
  const data = loadCheckinData();
  const habit = todo.habit_id
    ? habitById(data, todo.habit_id)
    : data.habits.find((h) => h.todo_id === todo.id);
  if (!habit) return;
  if (todo.habit_id && todo.habit_date) {
    if (!habit.todo_dismissed.includes(todo.habit_date)) habit.todo_dismissed.push(todo.habit_date);
    habit.todo_dismissed.sort();
  } else {
    habit.todo_id = null;
  }
  saveCheckinData(data);
}