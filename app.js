'use strict';

/* ---------- Storage & helpers ---------- */

const APP_VERSION = 15;
const KEY = 'wt.data.v1';
const DRAFT_KEY = 'wt.draft.v1';

const $ = (s) => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s || '').trim().toLowerCase();
const num = (v) => {
  if (v === '' || v == null) return null;
  const n = parseFloat(String(v).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
};
const fmt = (n) => String(Math.round(n * 100) / 100);
const oneSet = (s) => `${s.kg ? fmt(s.kg) : 'BW'}×${s.reps}`;
// A set and its drop sets, e.g. "40×6 ↘30×3"
const setStr = (s) => oneSet(s) + (s.drops || []).map((d) => ' ↘' + oneSet(d)).join('');
const setLabel = (s) => (s.kg ? `${fmt(s.kg)} kg × ${s.reps}` : `${s.reps} reps`);

function todayISO(d = new Date()) {
  const x = new Date(d);
  x.setMinutes(x.getMinutes() - x.getTimezoneOffset());
  return x.toISOString().slice(0, 10);
}
function addDays(iso, n) {
  const d = new Date(iso + 'T12:00');
  d.setDate(d.getDate() + n);
  return todayISO(d);
}
function fmtDate(iso, year) {
  const opts = year ? { day: 'numeric', month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' };
  return new Date(iso + 'T12:00').toLocaleDateString('en-GB', opts);
}

function isValidData(s) {
  return s && Array.isArray(s.days) && Array.isArray(s.sessions);
}

function loadState() {
  let raw = null;
  try { raw = localStorage.getItem(KEY); } catch (e) { return { days: [], sessions: [] }; }
  if (raw == null) { // truly first visit on this device/browser: show the sample
    const s = sampleData();
    persist(s);
    return s;
  }
  try {
    const s = JSON.parse(raw);
    if (isValidData(s)) return s;
  } catch (e) { /* fall through */ }
  // Never overwrite saved data we can't read: keep a copy of it first.
  try { localStorage.setItem(KEY + '.unreadable.' + Date.now(), raw); } catch (e) { /* ignore */ }
  return { days: [], sessions: [] };
}
// Ask the browser not to clear our storage when the device is low on space.
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
function persist(s = state) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch (e) {
    toast('Could not save. Storage may be full or blocked.');
  }
}
function loadDraft() {
  try { return JSON.parse(localStorage.getItem(DRAFT_KEY)) || null; } catch (e) { return null; }
}
function saveDraft() {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch (e) { /* ignore */ }
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}

/* ---------- Sample data ---------- */

function sampleData() {
  // [name, sets, reps, start kg, weekly increase kg]
  const P = [
    ['Push', [['Bench Press', 3, 8, 60, 2.5], ['Overhead Press', 3, 8, 35, 1.25], ['Incline Dumbbell Press', 3, 10, 22, 1], ['Triceps Pushdown', 3, 12, 25, 1.25]]],
    ['Pull', [['Deadlift', 3, 5, 100, 5], ['Pull-up', 3, 8, 0, 0], ['Barbell Row', 3, 8, 50, 2.5], ['Biceps Curl', 3, 12, 12, 0.5]]],
    ['Legs', [['Squat', 3, 5, 80, 2.5], ['Romanian Deadlift', 3, 8, 70, 2.5], ['Leg Press', 3, 10, 120, 5], ['Calf Raise', 3, 15, 40, 2.5]]],
  ];
  const days = P.map(([name, exs]) => ({
    id: uid(), name, sample: true,
    exercises: exs.map(([n, sets, reps]) => ({ id: uid(), name: n, sets, reps })),
  }));
  const sessions = [];
  const today = todayISO();
  const WEEKS = 6;
  for (let w = 0; w < WEEKS; w++) {
    days.forEach((d, di) => {
      const date = addDays(today, -((WEEKS - 1 - w) * 7 + 6 - di * 2));
      const entries = P[di][1].map(([n, s, r, base, inc], ei) => {
        const step = w - Math.floor(w / 3); // a stall every third week
        const kg = base + inc * step;
        const sets = [];
        for (let i = 0; i < s; i++) {
          let reps = r;
          if (i === s - 1 && (w + ei) % 2 === 0) reps = r - 1;
          if (base === 0) reps = r - 2 + Math.floor(w / 2) - (i === s - 1 ? 1 : 0);
          sets.push({ kg, reps });
        }
        return { name: n, sets };
      });
      sessions.push({ id: uid(), date, dayId: d.id, dayName: d.name, savedAt: new Date(date + 'T18:00').getTime(), sample: true, entries });
    });
  }
  return { days, sessions };
}

/* ---------- Stats ---------- */

function sortedSessions() {
  return [...state.sessions].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.savedAt || 0) - (b.savedAt || 0)));
}
function topSet(sets) {
  return sets.reduce((best, s) => (!best || better(s, best) ? s : best), null);
}
function better(a, b) {
  return a.kg > b.kg || (a.kg === b.kg && a.reps > b.reps);
}
// Drop sets count toward volume and reps, but not toward the top set / PRs.
function volumeOf(sets) { return sets.reduce((t, s) => t + s.kg * s.reps + (s.drops || []).reduce((u, d) => u + d.kg * d.reps, 0), 0); }
function repsOf(sets) { return sets.reduce((t, s) => t + s.reps + (s.drops || []).reduce((u, d) => u + d.reps, 0), 0); }

// Editable rows ({ kg, reps, drops: [{ kg, reps }] } as strings) <-> saved sets
function setsToRows(sets) {
  const str = (x) => ({ kg: x.kg ? fmt(x.kg) : '', reps: String(x.reps) });
  return sets.map((x) => ({ ...str(x), drops: (x.drops || []).map(str) }));
}
function rowsToSets(rows) {
  const sets = [];
  let skipped = 0;
  for (const r of rows || []) {
    const kg = num(r.kg), reps = num(r.reps);
    const drops = [];
    for (const d of r.drops || []) {
      const dk = num(d.kg), dr = num(d.reps);
      if (dr != null && dr > 0) drops.push({ kg: Math.max(0, dk ?? 0), reps: Math.round(dr) });
      else if (dk != null) skipped++;
    }
    if (reps != null && reps > 0) sets.push({ kg: Math.max(0, kg ?? 0), reps: Math.round(reps), ...(drops.length ? { drops } : {}) });
    else if (kg != null || drops.length) skipped += 1 + drops.length;
  }
  return { sets, skipped };
}

// All logged entries for one exercise (matched by name), oldest first, with PR flags.
function seriesFor(name) {
  const n = norm(name);
  const out = [];
  let best = null;
  let bestVol = 0;
  for (const s of sortedSessions()) {
    for (const e of s.entries) {
      if (norm(e.name) !== n || !e.sets.length) continue;
      const top = topSet(e.sets);
      const volume = volumeOf(e.sets);
      const pr = best != null && better(top, best);
      const volPr = out.length > 0 && volume > bestVol;
      if (!best || better(top, best)) best = top;
      if (volume > bestVol) bestVol = volume;
      out.push({ session: s, date: s.date, sets: e.sets, top, volume, reps: repsOf(e.sets), pr, volPr });
    }
  }
  return out;
}
function lastEntry(name) {
  const s = seriesFor(name);
  return s.length ? s[s.length - 1] : null;
}
function bestSet(name) {
  return seriesFor(name).reduce((b, p) => (!b || better(p.top, b) ? p.top : b), null);
}

/* ---------- App state ---------- */

let state = loadState();
let draft = loadDraft();
let tab = 'log';
let editDraft = null; // { sessionId, date, entries: [{ name, rows: [{ kg, reps }] }] } while editing a saved session
let viewSessionId = null; // recent session opened from the Log list
let recentLimit = 10;
let recentFilter = 'all'; // workout key, or 'all'
let showDayList = false; // true when the user backed out of an in-progress workout
let progName = null;
let progMetric = 'volume';
let progMode = 'exercise';   // 'exercise' | 'workout'
let progGroup = null;        // workout key or 'all'
let compareId = null;        // session shown in the comparison card
let wMetric = 'volume';

/* ---------- Rendering ---------- */

function render() {
  document.querySelectorAll('nav.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const view = $('#view');
  if (viewSessionId && editDraft && editDraft.sessionId === viewSessionId) view.innerHTML = renderSessionEdit();
  else if (viewSessionId) view.innerHTML = renderSessionDetail();
  else if (tab === 'log') view.innerHTML = draft && !showDayList ? renderSession() : renderLogHome();
  else if (tab === 'program') view.innerHTML = renderProgram();
  else if (tab === 'progress') view.innerHTML = renderProgress();
  else view.innerHTML = renderData();
  updateScrollLock();
}

// A page that fits on the screen stays still; a longer page scrolls with the natural bounce.
// While typing, never lock, so the keyboard can always bring the field into view.
function updateScrollLock() {
  const root = document.documentElement;
  root.classList.remove('no-scroll');
  const typing = document.activeElement && document.activeElement.matches('input, select, textarea');
  if (!typing && root.scrollHeight <= window.innerHeight + 1) {
    window.scrollTo(0, 0);
    root.classList.add('no-scroll');
  }
}
window.addEventListener('resize', updateScrollLock);
document.addEventListener('focusin', updateScrollLock);
document.addEventListener('focusout', () => setTimeout(updateScrollLock, 50));

function renderLogHome() {
  const recent = sortedSessions().reverse();
  const lastDone = (d) => {
    const s = recent.find((x) => x.dayId === d.id);
    return s ? 'last ' + fmtDate(s.date) : 'not done yet';
  };
  let h = '<h1>Log workout</h1>';
  const draftDay = draft && findDay(draft.dayId);
  if (draftDay) {
    h += `<section class="card resume">
      <div><b>${esc(draftDay.name)}</b> <span class="muted small">· in progress</span></div>
      <div class="row" style="margin-top:10px">
        <button class="btn primary" data-act="resume">Continue</button>
        <button class="btn danger" data-act="discard">Discard</button>
      </div></section>`;
  }
  if (!state.days.length) {
    h += `<div class="card empty">No workout days yet.<br><br><button class="btn primary" data-act="tab" data-tab="program">Set up your program</button></div>`;
  } else {
    h += state.days.map((d) => `
      <button class="day-btn" data-act="start" data-id="${d.id}">
        <span><b>${esc(d.name || 'Untitled')}</b><small>${d.exercises.length} exercises · ${lastDone(d)}</small></span>
        <span class="go">›</span>
      </button>`).join('');
  }
  if (recent.length) {
    const groups = workoutGroups().filter((g) => recent.some((s) => workoutKey(s) === g.key));
    if (recentFilter !== 'all' && !groups.some((g) => g.key === recentFilter)) recentFilter = 'all';
    const shown = recentFilter === 'all' ? recent : recent.filter((s) => workoutKey(s) === recentFilter);
    h += '<div class="section-title">Recent sessions</div>';
    if (groups.length > 1) {
      h += `<div class="chips">
        <button class="chip ${recentFilter === 'all' ? 'on' : ''}" data-act="recent-filter" data-k="all">All</button>
        ${groups.map((g) => `<button class="chip ${recentFilter === g.key ? 'on' : ''}" data-act="recent-filter" data-k="${esc(g.key)}">${esc(g.label)}</button>`).join('')}
      </div>`;
    }
    h += '<div class="card"><ul class="list">';
    h += shown.slice(0, recentLimit).map((s) => {
      const sets = s.entries.reduce((t, e) => t + e.sets.length, 0);
      return `<li class="swipe"><button class="swipe-del" data-act="del-session" data-id="${s.id}" tabindex="-1">Delete</button>
        <button class="swipe-content session-link" data-act="view-session" data-id="${s.id}">
          <span><b>${esc(s.dayName)}</b> <span class="muted small">· ${fmtDate(s.date, true)}</span>
          <span class="muted small" style="display:block">${s.entries.length} exercises · ${sets} sets</span></span>
          <span class="go">›</span></button></li>`;
    }).join('');
    h += '</ul></div>';
    if (shown.length > recentLimit) h += '<button class="btn block" data-act="more-sessions">Show older sessions</button>';
  }
  return h;
}

function startEdit(s) {
  const entries = s.entries.map((e) => ({ name: e.name, rows: setsToRows(e.sets) }));
  // Offer the day's other exercises too, in case a whole exercise was forgotten.
  const day = findDay(s.dayId);
  if (day) {
    for (const ex of day.exercises) {
      if (!ex.name.trim() || entries.some((e) => norm(e.name) === norm(ex.name))) continue;
      entries.push({ name: ex.name.trim(), notLogged: true, rows: Array.from({ length: ex.sets }, () => ({ kg: '', reps: '' })) });
    }
  }
  editDraft = { sessionId: s.id, date: s.date, entries, dirty: false };
}

function renderSessionEdit() {
  const s = state.sessions.find((x) => x.id === editDraft.sessionId);
  let h = `<button class="back" data-act="cancel-edit">‹ Cancel</button>
    <div class="muted small" style="font-weight:600;text-transform:uppercase;letter-spacing:.05em">Editing session</div>
    <div class="session-head"><h1>${esc(s.dayName)}</h1>
    <input type="date" data-field="edit-date" value="${esc(editDraft.date)}" aria-label="Session date"></div>`;
  editDraft.entries.forEach((e, ei) => {
    h += `<section class="card">
      <div class="ex-head"><h3>${esc(e.name)}</h3>${e.notLogged ? '<span class="target">not logged</span>' : ''}</div>
      <div style="margin-top:10px">${setGrid(e.rows, { ctx: 'edit', key: ei })}</div>
      <div class="ex-actions"><button class="btn small-btn" data-act="edit-add-set" data-e="${ei}">+ Set</button></div>
    </section>`;
  });
  h += `<div class="stack" style="margin-top:16px">
    <button class="btn primary block" data-act="save-edit">Save changes</button>
    <button class="btn block" data-act="cancel-edit">Cancel</button></div>
    <p class="muted small" style="margin-top:12px">Tap ↘ to add a drop set. To remove a set, clear its reps. Empty sets aren't saved.</p>`;
  return h;
}

function renderSessionDetail() {
  const s = state.sessions.find((x) => x.id === viewSessionId);
  if (!s) { viewSessionId = null; return draft && !showDayList ? renderSession() : renderLogHome(); }
  const totalSets = s.entries.reduce((t, e) => t + e.sets.length, 0);
  const totalVol = s.entries.reduce((t, e) => t + volumeOf(e.sets), 0);
  let h = `<button class="back" data-act="close-session">‹ Back</button>
    <div class="session-head"><h1>${esc(s.dayName)}</h1>
      <button class="btn small-btn" data-act="edit-session" data-id="${s.id}">Edit</button></div>
    <div class="tiles">
      <div class="tile"><div class="k">Date</div><div class="v">${fmtDate(s.date)}</div><div class="d">${new Date(s.date + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long' })}</div></div>
      <div class="tile"><div class="k">Sets</div><div class="v">${totalSets}</div><div class="d">${s.entries.length} exercises</div></div>
      <div class="tile"><div class="k">Volume</div><div class="v">${fmt(totalVol)}</div><div class="d">kg</div></div>
    </div>`;
  for (const e of s.entries) {
    const point = seriesFor(e.name).find((p) => p.session.id === s.id);
    const top = topSet(e.sets);
    h += `<section class="card">
      <div class="ex-head"><h3>${esc(e.name)}</h3>
        <span>${point && point.pr ? '<span class="badge">PR</span>' : ''}${point && point.volPr && top.kg ? '<span class="badge">Vol PR</span>' : ''}</span></div>
      <table class="hist" style="margin-top:6px"><thead><tr><th>Set</th><th class="num">kg</th><th class="num">Reps</th></tr></thead><tbody>
      ${e.sets.map((x, i) => `<tr><td>${i + 1}</td><td class="num">${x.kg ? fmt(x.kg) : 'BW'}</td><td class="num">${x.reps}</td></tr>` +
        (x.drops || []).map((d) => `<tr class="drop-row"><td>↘ drop</td><td class="num">${d.kg ? fmt(d.kg) : 'BW'}</td><td class="num">${d.reps}</td></tr>`).join('')).join('')}
      </tbody></table>
      <div class="muted small" style="margin-top:6px">${top.kg ? `Top set ${setLabel(top)} · volume ${fmt(volumeOf(e.sets))} kg` : `${repsOf(e.sets)} reps total`}</div>
    </section>`;
  }
  h += `<div class="stack"><button class="btn block" data-act="edit-session" data-id="${s.id}">Edit session</button>
    <button class="btn block danger" data-act="del-session" data-id="${s.id}">Delete this session</button></div>`;
  return h;
}

// ctx 'log' = the workout being logged (key = exercise id); 'edit' = editing a saved session (key = entry index)
function rowsFor(ctx, key) {
  return ctx === 'log' ? draft && draft.values[key] : editDraft && editDraft.entries[key] && editDraft.entries[key].rows;
}
function rowsChanged(ctx) { if (ctx === 'log') saveDraft(); else if (editDraft) editDraft.dirty = true; }

function setGrid(rows, o) {
  const k = `data-ctx="${o.ctx}" data-k="${o.key}"`;
  let h = `<div class="set-grid"><span class="h">Set</span><span class="h">kg</span><span class="h">Reps</span><span class="h">Drop</span>`;
  rows.forEach((r, i) => {
    const ls = o.last && o.last.sets[i];
    const isPr = o.bestKg != null && num(r.kg) != null && num(r.kg) > o.bestKg;
    h += `<span class="set-no">${i + 1}</span>
      <input type="text" inputmode="decimal" autocomplete="off" data-field="setrow" ${k} data-i="${i}" data-f="kg"
        ${o.bestKg != null ? `data-best="${o.bestKg}"` : ''} class="${isPr ? 'pr' : ''}" value="${esc(r.kg)}" placeholder="${ls ? fmt(ls.kg) : 'kg'}" aria-label="Set ${i + 1} weight in kg">
      <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" data-field="setrow" ${k} data-i="${i}" data-f="reps"
        value="${esc(r.reps)}" placeholder="${ls ? ls.reps : o.defReps || 'reps'}" aria-label="Set ${i + 1} reps">
      <button class="icon drop-btn" data-act="add-drop" ${k} data-i="${i}" aria-label="Add a drop set after set ${i + 1}">↘</button>`;
    (r.drops || []).forEach((d, j) => {
      const ld = ls && ls.drops && ls.drops[j];
      h += `<div class="swipe drop-swipe"><button class="swipe-del" data-act="del-drop" ${k} data-i="${i}" data-d="${j}" tabindex="-1">Delete</button>
        <div class="swipe-content drop-grid"><span class="set-no drop-mark" aria-hidden="true">↘</span>
        <input type="text" inputmode="decimal" autocomplete="off" class="drop-in" data-field="setrow" ${k} data-i="${i}" data-d="${j}" data-f="kg"
          value="${esc(d.kg)}" placeholder="${ld ? fmt(ld.kg) : 'kg'}" aria-label="Set ${i + 1} drop ${j + 1} weight in kg">
        <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="drop-in" data-field="setrow" ${k} data-i="${i}" data-d="${j}" data-f="reps"
          value="${esc(d.reps)}" placeholder="${ld ? ld.reps : 'reps'}" aria-label="Set ${i + 1} drop ${j + 1} reps">
        <span></span></div></div>`;
    });
  });
  return h + '</div>';
}

function draftHasData() {
  const filled = (r) => String(r.kg).trim() || String(r.reps).trim();
  return !!draft && Object.values(draft.values).some((rows) => rows.some((r) => filled(r) || (r.drops || []).some(filled)));
}

function draftRows(ex) {
  const rows = draft.values[ex.id] || (draft.values[ex.id] = []);
  while (rows.length < ex.sets) rows.push({ kg: '', reps: '' });
  return rows;
}

function renderSession() {
  const day = state.days.find((d) => d.id === draft.dayId);
  if (!day) { draft = null; saveDraft(); return renderLogHome(); }
  const exercises = day.exercises.filter((e) => e.name.trim());
  let h = `<button class="back" data-act="back">‹ Workouts</button>
  <div class="session-head"><h1>${esc(day.name)}</h1>
    <input type="date" data-field="draft-date" value="${esc(draft.date)}" aria-label="Session date"></div>`;
  if (!exercises.length) h += '<div class="card empty">This day has no exercises. Add some in Program.</div>';
  for (const ex of exercises) {
    const rows = draftRows(ex);
    const last = lastEntry(ex.name);
    const best = bestSet(ex.name);
    const bestKg = best ? best.kg : null;
    h += `<section class="card">
      <div class="ex-head"><h3>${esc(ex.name)}</h3><span class="target">${ex.sets} × ${ex.reps}</span></div>
      <div class="last">${last ? `Last time (${fmtDate(last.date)}): <b>${last.sets.map(setStr).join(' · ')}</b>` : 'First time: no history yet'}</div>
      ${setGrid(rows, { ctx: 'log', key: ex.id, last, bestKg, defReps: ex.reps })}
      <div class="ex-actions">
        ${last ? `<button class="btn small-btn" data-act="copy-last" data-ex="${ex.id}">Copy last time</button>` : ''}
        <button class="btn small-btn" data-act="add-set" data-ex="${ex.id}">+ Set</button>
      </div>
    </section>`;
  }
  h += `<div class="stack" style="margin-top:16px">
    <button class="btn primary block" data-act="save-session">Save workout</button>
    <button class="btn block danger" data-act="discard">Discard</button></div>
    <p class="muted small" style="margin-top:12px">Grey numbers show last time. Tap ↘ to add a drop set. Empty sets aren't saved. A weight above your best turns orange.</p>`;
  return h;
}

function renderProgram() {
  let h = '<h1>Program</h1>';
  if (!state.days.length) h += '<p class="muted">Add a workout day (e.g. Push, Pull, Legs), then add its exercises.</p>';
  else h += '<p class="muted small" style="margin-top:-8px">Hold ☰ to reorder. Swipe left on an exercise or day to delete it.</p>';
  state.days.forEach((d, di) => {
    h += `<section class="card">
      <div class="swipe day-swipe">
      <button class="swipe-del" data-act="day-del" data-day="${d.id}" tabindex="-1">Delete</button>
      <div class="swipe-content day-head">
        <input type="text" data-field="day-name" data-day="${d.id}" value="${esc(d.name)}" placeholder="Day name" aria-label="Day name">
        <button class="icon" data-act="day-up" data-day="${d.id}" ${di === 0 ? 'disabled' : ''} aria-label="Move day up">↑</button>
        <button class="icon" data-act="day-down" data-day="${d.id}" ${di === state.days.length - 1 ? 'disabled' : ''} aria-label="Move day down">↓</button>
      </div></div>`;
    if (d.exercises.length) h += '<div class="ex-cols" aria-hidden="true"><span>Exercise</span><span>Sets × Reps</span></div>';
    d.exercises.forEach((ex) => {
      h += `<div class="ex-item swipe" data-ex="${ex.id}">
        <button class="swipe-del" data-act="ex-del" data-day="${d.id}" data-ex="${ex.id}" tabindex="-1">Delete</button>
        <div class="swipe-content ex-row">
        <div class="handle" data-day="${d.id}" aria-label="Hold and drag to reorder" title="Hold and drag to reorder">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg></div>
        <input type="text" class="ex-name" data-field="ex-name" data-day="${d.id}" data-ex="${ex.id}" value="${esc(ex.name)}" placeholder="Exercise name" aria-label="Exercise name">
        <input type="text" class="num-in" inputmode="numeric" pattern="[0-9]*" data-field="ex-sets" data-day="${d.id}" data-ex="${ex.id}" value="${ex.sets}" aria-label="Sets">
        <span class="times" aria-hidden="true">×</span>
        <input type="text" class="num-in" inputmode="numeric" pattern="[0-9]*" data-field="ex-reps" data-day="${d.id}" data-ex="${ex.id}" value="${ex.reps}" aria-label="Reps">
      </div></div>`;
    });
    h += `<button class="btn block" data-act="ex-add" data-day="${d.id}" style="margin-top:6px">+ Add exercise</button></section>`;
  });
  h += '<button class="btn primary block" data-act="day-add">+ Add workout day</button>';
  return h;
}

function exerciseNames() {
  const seen = new Map();
  for (const d of state.days) for (const e of d.exercises) if (e.name.trim() && !seen.has(norm(e.name))) seen.set(norm(e.name), e.name.trim());
  for (const s of state.sessions) for (const e of s.entries) if (!seen.has(norm(e.name))) seen.set(norm(e.name), e.name);
  return [...seen.values()];
}

function renderProgress() {
  let h = `<h1>Progress</h1>
    <div class="seg seg-wide" style="margin-bottom:12px">
      <button data-act="prog-mode" data-m="exercise" class="${progMode === 'exercise' ? 'on' : ''}">By exercise</button>
      <button data-act="prog-mode" data-m="workout" class="${progMode === 'workout' ? 'on' : ''}">By workout</button>
    </div>`;
  if (!state.sessions.length) return h + '<div class="card empty">Log a workout to see your progress here.</div>';
  return h + (progMode === 'workout' ? renderWorkoutProgress() : renderExerciseProgress());
}

/* ----- Progress: whole sessions compared ----- */

function workoutKey(s) { return findDay(s.dayId) ? s.dayId : 'name:' + norm(s.dayName); }
function sessionTotals(s) {
  let volume = 0, sets = 0, reps = 0;
  for (const e of s.entries) { volume += volumeOf(e.sets); sets += e.sets.length; reps += repsOf(e.sets); }
  return { volume, sets, reps };
}
// sessionId -> number of exercises that hit a PR in that session
function prCounts() {
  const map = {};
  const names = new Set(state.sessions.flatMap((s) => s.entries.map((e) => norm(e.name))));
  for (const n of names) for (const p of seriesFor(n)) if (p.pr) map[p.session.id] = (map[p.session.id] || 0) + 1;
  return map;
}
function workoutGroups() {
  const groups = state.days.map((d) => ({ key: d.id, label: d.name || 'Untitled' }));
  for (const s of state.sessions) {
    const k = workoutKey(s);
    if (!groups.some((g) => g.key === k)) groups.push({ key: k, label: s.dayName });
  }
  return groups;
}
const fmtBig = (n) => Math.round(n).toLocaleString('en-US');
const pctStr = (now, before) => {
  const v = (now - before) / before * 100;
  return `${v > 0 ? '+' : v < 0 ? '−' : '±'}${Math.abs(v).toFixed(1)}%`;
};
// Change badge. mode: 'abs' (+125 kg), 'pct' (+5.0%), 'both' (+125 kg (+5.0%))
function delta(now, before, unit = '', mode = 'abs') {
  if (mode === true) mode = 'pct';
  if (before == null) return '';
  const d = now - before;
  if (Math.abs(d) < 1e-9) return '<span class="delta same">±0</span>';
  const abs = `${d > 0 ? '+' : '−'}${fmtBig(Math.abs(d))}${unit}`;
  const pct = before ? pctStr(now, before) : '';
  const txt = mode === 'pct' && pct ? pct : mode === 'both' && pct ? `${abs} <span class="pct">(${pct})</span>` : abs;
  return `<span class="delta ${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'} ${txt}</span>`;
}

function renderWorkoutProgress() {
  const groups = workoutGroups();
  const all = sortedSessions();
  if (!progGroup || (progGroup !== 'all' && !groups.some((g) => g.key === progGroup))) {
    const last = all[all.length - 1];
    progGroup = last ? workoutKey(last) : 'all';
  }
  const list = progGroup === 'all' ? all : all.filter((s) => workoutKey(s) === progGroup);
  const prevOf = (s) => { const k = workoutKey(s); let p = null; for (const x of all) { if (x === s) break; if (workoutKey(x) === k) p = x; } return p; };
  const prs = prCounts();

  let h = `<select data-field="group-select" aria-label="Workout" style="margin-bottom:12px">
    ${groups.map((g) => `<option value="${esc(g.key)}" ${g.key === progGroup ? 'selected' : ''}>${esc(g.label)}</option>`).join('')}
    <option value="all" ${progGroup === 'all' ? 'selected' : ''}>All workouts</option></select>`;
  if (!list.length) return h + '<div class="card empty">No sessions of this workout yet.</div>';

  const last = list[list.length - 1];
  const lastT = sessionTotals(last);
  const lastPrev = prevOf(last);
  const prSessions = list.filter((s) => prs[s.id]).length;
  h += `<div class="tiles">
    <div class="tile"><div class="k">Sessions</div><div class="v">${list.length}</div><div class="d">${list.length > 1 && progGroup !== 'all' && sessionTotals(list[0]).volume ? `${delta(lastT.volume, sessionTotals(list[0]).volume, '', 'pct')} since first` : `since ${fmtDate(list[0].date)}`}</div></div>
    <div class="tile"><div class="k">Last volume</div><div class="v">${fmtBig(lastT.volume)}</div><div class="d">${lastPrev ? delta(lastT.volume, sessionTotals(lastPrev).volume, '', true) : 'kg'}</div></div>
    <div class="tile"><div class="k">With a PR</div><div class="v">${prSessions}</div><div class="d">of ${list.length} sessions</div></div>
  </div>`;

  // Comparison: chosen session vs the previous session of the same workout
  const cur = list.find((s) => s.id === compareId) || last;
  const prev = prevOf(cur);
  const ct = sessionTotals(cur), pt = prev && sessionTotals(prev);
  h += `<section class="card" id="compare">
    <div class="chart-head"><h3>${esc(cur.dayName)}: ${fmtDate(cur.date)}${prev ? ` vs ${fmtDate(prev.date)}` : ''}</h3>
      <button class="btn small-btn" data-act="view-session" data-id="${cur.id}">Open</button></div>`;
  if (!prev) {
    h += `<p class="muted small" style="margin:6px 0 0">This is the first ${esc(cur.dayName)} session, so there's nothing to compare it with yet.</p>`;
  } else {
    h += `<div class="cmp-totals">
        <div><div class="k">Volume</div><b>${fmtBig(ct.volume)} kg</b>${delta(ct.volume, pt.volume, ' kg', 'both')}</div>
        <div><div class="k">Sets</div><b>${ct.sets}</b>${delta(ct.sets, pt.sets, '', 'both')}</div>
        <div><div class="k">Reps</div><b>${ct.reps}</b>${delta(ct.reps, pt.reps, '', 'both')}</div>
      </div>
      <table class="hist cmp"><thead><tr><th>Exercise</th><th class="num">${fmtDate(prev.date)}</th><th class="num">${fmtDate(cur.date)}</th></tr></thead><tbody>`;
    const names = [...new Set([...cur.entries, ...prev.entries].map((e) => norm(e.name)))];
    for (const n of names) {
      const a = prev.entries.find((e) => norm(e.name) === n), b = cur.entries.find((e) => norm(e.name) === n);
      const name = (b || a).name;
      const ta = a && topSet(a.sets), tb = b && topSet(b.sets);
      let change = '';
      if (a && b) change = (ta.kg || tb.kg) ? delta(volumeOf(b.sets), volumeOf(a.sets), ' kg', 'both') : delta(repsOf(b.sets), repsOf(a.sets), ' reps', 'both');
      const weightPct = ta && tb && ta.kg && tb.kg && ta.kg !== tb.kg ? `<div>${delta(tb.kg, ta.kg, '', 'pct')}</div>` : '';
      h += `<tr><td>${esc(name)}<br>${change}</td>
        <td class="num muted">${ta ? setStr(ta) : '—'}</td>
        <td class="num"><b>${tb ? setStr(tb) : '—'}</b>${weightPct}</td></tr>`;
    }
    h += `</tbody></table><p class="muted small" style="margin:8px 0 0">Top set per exercise, with the % change in its weight. Under each name: the change in that exercise's volume.</p>`;
  }
  h += '</section>';

  // Trend chart
  const metricVal = (s) => { const t = sessionTotals(s); return wMetric === 'volume' ? t.volume : wMetric === 'reps' ? t.reps : t.sets; };
  h += `<section class="card chart">
    <div class="chart-head"><h3>${wMetric === 'volume' ? 'Session volume (kg)' : wMetric === 'reps' ? 'Total reps' : 'Total sets'}</h3>
      <div class="seg">
        <button data-act="wmetric" data-m="volume" class="${wMetric === 'volume' ? 'on' : ''}">Volume</button>
        <button data-act="wmetric" data-m="reps" class="${wMetric === 'reps' ? 'on' : ''}">Reps</button>
        <button data-act="wmetric" data-m="sets" class="${wMetric === 'sets' ? 'on' : ''}">Sets</button></div></div>
    ${lineChart(list.map((s) => ({ date: s.date, y: metricVal(s), pr: !!prs[s.id], label: `${s.dayName} · ${wMetric === 'volume' ? fmtBig(metricVal(s)) + ' kg' : metricVal(s) + ' ' + wMetric}` })), wMetric)}
    <div class="legend"><i></i>Session with a PR</div></section>`;

  // Session list
  h += `<section class="card"><h3 style="margin-bottom:6px">Sessions</h3>
    <table class="hist"><thead><tr><th>Date</th><th class="num">Volume</th><th class="num">vs last</th></tr></thead><tbody>
    ${[...list].reverse().map((s) => {
      const t = sessionTotals(s), p = prevOf(s);
      return `<tr class="tap ${s.id === cur.id ? 'sel' : ''}" data-compare="${s.id}">
        <td style="white-space:nowrap">${fmtDate(s.date, true)}${progGroup === 'all' ? `<div class="muted small">${esc(s.dayName)}</div>` : ''}${prs[s.id] ? `<div><span class="badge">${prs[s.id]} PR${prs[s.id] > 1 ? 's' : ''}</span></div>` : ''}</td>
        <td class="num">${fmtBig(t.volume)} kg<div class="muted small">${t.sets} sets</div></td>
        <td class="num">${p ? delta(t.volume, sessionTotals(p).volume, '', true) : '<span class="muted small">first</span>'}</td></tr>`;
    }).join('')}
    </tbody></table>
    <p class="muted small" style="margin:10px 0 0">Tap a session to compare it with the one before it.</p></section>`;
  return h;
}

/* ----- Progress: one exercise ----- */

function renderExerciseProgress() {
  const names = exerciseNames();
  let h = '';
  if (!names.length) return '<div class="card empty">Log a workout to see your progress here.</div>';
  if (!progName || !names.some((n) => norm(n) === norm(progName))) progName = names[0];
  h += `<select data-field="prog-select" aria-label="Exercise" style="margin-bottom:12px">
    ${names.map((n) => `<option ${norm(n) === norm(progName) ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select>`;

  const series = seriesFor(progName);
  if (!series.length) return h + '<div class="card empty">No sessions logged for this exercise yet.</div>';

  const best = series.reduce((b, p) => (!b || better(p.top, b.top) ? p : b), null);
  const bestVol = series.reduce((b, p) => (!b || p.volume > b.volume ? p : b), null);
  const bodyweight = series.every((p) => p.top.kg === 0);
  const metric = bodyweight ? 'reps' : progMetric;

  const first = series[0];
  const startVal = bodyweight ? first.top.reps : first.top.kg;
  const bestVal = bodyweight ? best.top.reps : best.top.kg;
  const gain = series.length > 1 && startVal ? pctStr(bestVal, startVal) : null;
  const gainCls = gain == null ? '' : bestVal > startVal ? 'up' : bestVal < startVal ? 'down' : 'same';
  h += `<div class="tiles tiles-2">
    <div class="tile"><div class="k">Best set</div><div class="v">${setLabel(best.top)}</div><div class="d">${fmtDate(best.date, true)}</div></div>
    <div class="tile"><div class="k">Since start</div><div class="v delta-v ${gainCls}">${gain ?? '—'}</div>
      <div class="d">${gain == null ? 'needs 2+ sessions' : bodyweight ? `${startVal} → ${bestVal} reps` : `${fmt(startVal)} → ${fmt(bestVal)} kg top set`}</div></div>
    <div class="tile"><div class="k">${bodyweight ? 'Most reps' : 'Best volume'}</div><div class="v">${bodyweight ? Math.max(...series.map((p) => p.reps)) : fmt(bestVol.volume) + ' kg'}</div><div class="d">${bodyweight ? 'in a session' : fmtDate(bestVol.date, true)}</div></div>
    <div class="tile"><div class="k">Sessions</div><div class="v">${series.length}</div><div class="d">since ${fmtDate(series[0].date)}</div></div>
  </div>`;

  if (!bodyweight) {
    h += `<section class="card chart">
      <div class="chart-head"><h3>Top set weight (kg)</h3></div>
      ${lineChart(series.map((p) => ({ date: p.date, y: p.top.kg, pr: p.pr, label: setLabel(p.top) })), 'kg')}
      <div class="legend"><i></i>Personal record</div></section>`;
  }
  h += `<section class="card chart">
    <div class="chart-head"><h3>${metric === 'volume' ? 'Volume (kg)' : 'Total reps'}</h3>
      ${bodyweight ? '' : `<div class="seg">
        <button data-act="metric" data-m="volume" class="${metric === 'volume' ? 'on' : ''}">Volume</button>
        <button data-act="metric" data-m="reps" class="${metric === 'reps' ? 'on' : ''}">Reps</button></div>`}
    </div>
    ${lineChart(series.map((p) => ({
      date: p.date,
      y: metric === 'volume' ? p.volume : p.reps,
      pr: metric === 'volume' ? p.volPr : p.pr,
      label: metric === 'volume' ? fmt(p.volume) + ' kg' : p.reps + ' reps',
    })), metric === 'volume' ? 'kg' : 'reps')}
    ${metric === 'volume' ? '<div class="muted small">Volume = kg × reps, summed over all sets.</div>' : ''}
  </section>`;

  h += `<section class="card"><h3 style="margin-bottom:6px">History</h3>
    <table class="hist"><thead><tr><th>Date</th><th>Sets</th><th class="num">${bodyweight ? 'Reps' : 'Volume'}</th></tr></thead><tbody>
    ${series.map((p, i) => ({ p, prev: series[i - 1] })).reverse().map(({ p, prev }) => `<tr class="${p.pr || p.volPr ? 'pr' : ''}">
      <td style="white-space:nowrap">${fmtDate(p.date, true)}<br>${p.pr ? '<span class="badge">PR</span>' : ''}${p.volPr && !bodyweight ? '<span class="badge">Vol PR</span>' : ''}</td>
      <td>${p.sets.map(setStr).join(', ')}</td>
      <td class="num">${bodyweight ? p.reps : fmt(p.volume) + ' kg'}${prev ? `<div>${bodyweight ? delta(p.reps, prev.reps, '', 'pct') : delta(p.volume, prev.volume, '', 'pct')}</div>` : ''}</td></tr>`).join('')}
    </tbody></table>
    <p class="muted small" style="margin:10px 0 0">PR = heaviest top set so far (more reps at the same weight counts too). Vol PR = highest volume so far. % = change from the previous session.</p>
  </section>`;
  return h;
}

function lineChart(pts, unit) {
  if (!pts.length) return '';
  const W = 340, H = 170, L = 42, R = 12, T = 14, B = 24;
  const xs = pts.map((p) => new Date(p.date + 'T12:00').getTime());
  const x0 = Math.min(...xs), x1 = Math.max(...xs);
  const ys = pts.map((p) => p.y);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  let y0 = yMin, y1 = yMax;
  if (y0 === y1) { const d = Math.max(1, Math.abs(y0) * 0.1); y0 -= d; y1 += d; }
  else { const pad = (y1 - y0) * 0.15; y0 -= pad; y1 += pad; }
  if (y0 < 0 && yMin >= 0) y0 = 0;
  // spread points evenly when several share a date
  const X = (t, i) => (x1 === x0 ? (pts.length === 1 ? L + (W - L - R) / 2 : L + (i / (pts.length - 1)) * (W - L - R)) : L + ((t - x0) / (x1 - x0)) * (W - L - R));
  const Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const tick = (v) => (Math.abs(v) >= 10000 ? (v / 1000).toFixed(1) + 'k' : Math.abs(v) >= 100 ? String(Math.round(v)) : String(Math.round(v * 10) / 10));
  let s = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Line chart">`;
  for (const k of [0, 0.5, 1]) {
    const v = y0 + (y1 - y0) * k, y = Y(v);
    s += `<line class="grid" x1="${L}" x2="${W - R}" y1="${y}" y2="${y}"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${tick(v)}</text>`;
  }
  s += `<text x="${L}" y="${H - 6}" text-anchor="start">${fmtDate(pts[0].date)}</text>`;
  if (pts.length > 1) s += `<text x="${W - R}" y="${H - 6}" text-anchor="end">${fmtDate(pts[pts.length - 1].date)}</text>`;
  const coords = pts.map((p, i) => [X(xs[i], i), Y(p.y)]);
  if (coords.length > 1) s += `<path class="line" d="M${coords.map((c) => c.join(',')).join('L')}"/>`;
  pts.forEach((p, i) => {
    s += `<circle class="dot ${p.pr ? 'pr' : ''}" cx="${coords[i][0]}" cy="${coords[i][1]}" r="${p.pr ? 5 : 3.5}"><title>${fmtDate(p.date, true)}: ${esc(p.label)}</title></circle>`;
  });
  return s + '</svg>';
}

function lastBackupLabel() {
  let t = 0;
  try { t = Number(localStorage.getItem('wt.lastExport')) || 0; } catch (e) { /* ignore */ }
  if (!t) return '<span style="color:var(--danger)">never</span>';
  const days = Math.floor((Date.now() - t) / 86400000);
  const when = days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  return days > 14 ? `<span style="color:var(--danger)">${when}</span>` : when;
}

function renderData() {
  const hasSample = state.days.some((d) => d.sample) || state.sessions.some((s) => s.sample);
  return `<h1>Data</h1>
    <section class="card stack">
      <div class="data-head"><h3>Backup</h3><span class="small">Last: ${lastBackupLabel()}</span></div>
      <p class="muted small">Saved only on this phone. The home-screen app and Safari keep separate data, so export a backup now and then.</p>
      <div class="row">
        <button class="btn primary" data-act="export">Export JSON</button>
        <button class="btn" data-act="import">Import JSON</button>
      </div>
    </section>
    <section class="card stack">
      <div class="data-head"><h3>Manage</h3><span class="muted small">${state.days.length} days · ${state.sessions.length} sessions</span></div>
      <div class="row">
        ${hasSample
          ? '<button class="btn danger" data-act="clear-sample">Remove sample</button>'
          : '<button class="btn" data-act="load-sample">Load sample</button>'}
        <button class="btn danger" data-act="erase">Erase all</button>
      </div>
    </section>
    <p class="muted small" style="text-align:center">Version ${APP_VERSION}</p>`;
}

/* ---------- Actions ---------- */

const findDay = (id) => state.days.find((d) => d.id === id);
const move = (arr, i, dir) => {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
};
function touchDay(d) { if (d) delete d.sample; }
function focusLast(selector) {
  const els = document.querySelectorAll(selector);
  const el = els[els.length - 1];
  if (el) { el.focus(); el.select && el.select(); el.scrollIntoView({ block: 'center' }); }
}

const actions = {
  tab(b) { tab = b.dataset.tab; viewSessionId = null; editDraft = null; render(); window.scrollTo(0, 0); },
  'view-session'(b) { viewSessionId = b.dataset.id; enterSub(); },
  'close-session'() { viewSessionId = null; editDraft = null; render(); window.scrollTo(0, 0); slideIn(-1); },
  'edit-session'(b) {
    const s = state.sessions.find((x) => x.id === b.dataset.id);
    if (!s) return;
    startEdit(s); render(); window.scrollTo(0, 0); slideIn(1);
  },
  'edit-add-set'(b) {
    editDraft.entries[b.dataset.e].rows.push({ kg: '', reps: '' });
    editDraft.dirty = true; render();
  },
  'cancel-edit'() {
    if (editDraft && editDraft.dirty && !confirm('Discard your changes to this session?')) return;
    editDraft = null; render(); window.scrollTo(0, 0); slideIn(-1);
  },
  'save-edit'() {
    const s = state.sessions.find((x) => x.id === editDraft.sessionId);
    if (!s) { editDraft = null; render(); return; }
    const entries = [];
    let skipped = 0;
    for (const e of editDraft.entries) {
      const r = rowsToSets(e.rows);
      skipped += r.skipped;
      if (r.sets.length) entries.push({ name: e.name, sets: r.sets });
    }
    if (!entries.length) { toast('A session needs at least one set. Use Delete to remove it.'); return; }
    if (skipped && !confirm(`${skipped} set(s) have a weight but no reps and won't be saved. Save anyway?`)) return;
    s.entries = entries;
    s.date = editDraft.date || s.date;
    persist();
    editDraft = null;
    render(); window.scrollTo(0, 0);
    toast('Session updated');
  },
  'more-sessions'() { recentLimit += 10; render(); },
  'recent-filter'(b) { recentFilter = b.dataset.k; recentLimit = 10; render(); },
  'add-drop'(b) {
    const rows = rowsFor(b.dataset.ctx, b.dataset.k);
    const row = rows && rows[b.dataset.i];
    if (!row) return;
    (row.drops = row.drops || []).push({ kg: '', reps: '' });
    rowsChanged(b.dataset.ctx); render();
    const j = row.drops.length - 1;
    const input = document.querySelector(`[data-field="setrow"][data-ctx="${b.dataset.ctx}"][data-k="${b.dataset.k}"][data-i="${b.dataset.i}"][data-d="${j}"][data-f="kg"]`);
    if (input) input.focus();
  },
  'del-drop'(b) {
    const rows = rowsFor(b.dataset.ctx, b.dataset.k);
    const row = rows && rows[b.dataset.i];
    if (!row || !row.drops) return;
    row.drops.splice(Number(b.dataset.d), 1);
    rowsChanged(b.dataset.ctx); render();
  },

  start(b) {
    const day = findDay(b.dataset.id);
    if (!day) return;
    showDayList = false;
    if (draft && draft.dayId === day.id) { enterSub(); return; }
    if (draftHasData() && !confirm(`You have an unsaved ${findDay(draft.dayId)?.name || ''} workout. Discard it and start ${day.name}?`)) return;
    draft = { dayId: day.id, date: todayISO(), values: {} };
    day.exercises.forEach((ex) => draftRows(ex));
    saveDraft(); enterSub();
  },
  'add-set'(b) {
    draft.values[b.dataset.ex].push({ kg: '', reps: '' });
    saveDraft(); render();
  },
  'copy-last'(b) {
    const day = findDay(draft.dayId);
    const ex = day && day.exercises.find((e) => e.id === b.dataset.ex);
    const last = ex && lastEntry(ex.name);
    if (!last) return;
    draft.values[ex.id] = setsToRows(last.sets);
    draftRows(ex);
    saveDraft(); render();
  },
  back() {
    if (draftHasData()) showDayList = true; // keep it; offer "Continue" on the list
    else { draft = null; saveDraft(); }
    render(); window.scrollTo(0, 0); slideIn(-1);
  },
  resume() { showDayList = false; enterSub(); },
  discard() {
    if (draftHasData() && !confirm('Discard this workout? Entered sets will be lost.')) return;
    draft = null; showDayList = false; saveDraft(); render();
  },
  'save-session'() {
    const day = findDay(draft.dayId);
    if (!day) return;
    const entries = [];
    let skipped = 0;
    for (const ex of day.exercises.filter((e) => e.name.trim())) {
      const r = rowsToSets(draft.values[ex.id]);
      skipped += r.skipped;
      if (r.sets.length) entries.push({ name: ex.name.trim(), sets: r.sets });
    }
    if (!entries.length) { toast('Enter reps for at least one set first.'); return; }
    if (skipped && !confirm(`${skipped} set(s) have a weight but no reps (or no main set) and won't be saved. Save anyway?`)) return;

    const prs = entries.filter((e) => {
      const best = bestSet(e.name);
      return best && better(topSet(e.sets), best);
    }).map((e) => `${e.name} ${setLabel(topSet(e.sets))}`);

    state.sessions.push({ id: uid(), date: draft.date || todayISO(), dayId: day.id, dayName: day.name, savedAt: Date.now(), entries });
    persist();
    draft = null; saveDraft();
    render(); window.scrollTo(0, 0);
    toast(prs.length ? `Saved. New PR: ${prs.join(', ')}` : 'Workout saved');
  },
  'del-session'(b) {
    const s = state.sessions.find((x) => x.id === b.dataset.id);
    if (!s || !confirm(`Delete ${s.dayName} on ${fmtDate(s.date, true)}?`)) return;
    state.sessions = state.sessions.filter((x) => x !== s);
    if (viewSessionId === s.id) viewSessionId = null;
    persist(); render();
  },

  'day-add'() {
    state.days.push({ id: uid(), name: '', exercises: [] });
    persist(); render(); focusLast('[data-field="day-name"]');
  },
  'day-up'(b) { move(state.days, state.days.indexOf(findDay(b.dataset.day)), -1); persist(); render(); },
  'day-down'(b) { move(state.days, state.days.indexOf(findDay(b.dataset.day)), 1); persist(); render(); },
  'day-del'(b) {
    const d = findDay(b.dataset.day);
    if (!d || !confirm(`Delete "${d.name || 'Untitled'}" and its exercises? Logged sessions are kept.`)) return;
    state.days = state.days.filter((x) => x !== d);
    if (draft && draft.dayId === d.id) { draft = null; saveDraft(); }
    persist(); render();
  },
  'ex-add'(b) {
    const d = findDay(b.dataset.day);
    touchDay(d);
    d.exercises.push({ id: uid(), name: '', sets: 3, reps: 10 });
    persist(); render(); focusLast(`[data-field="ex-name"][data-day="${d.id}"]`);
  },
  'ex-up'(b) { const d = findDay(b.dataset.day); touchDay(d); move(d.exercises, d.exercises.findIndex((e) => e.id === b.dataset.ex), -1); persist(); render(); },
  'ex-down'(b) { const d = findDay(b.dataset.day); touchDay(d); move(d.exercises, d.exercises.findIndex((e) => e.id === b.dataset.ex), 1); persist(); render(); },
  'ex-del'(b) {
    const d = findDay(b.dataset.day);
    const ex = d.exercises.find((e) => e.id === b.dataset.ex);
    touchDay(d);
    d.exercises = d.exercises.filter((e) => e !== ex);
    persist(); render();
  },

  metric(b) { progMetric = b.dataset.m; render(); },
  'prog-mode'(b) { progMode = b.dataset.m; render(); },
  wmetric(b) { wMetric = b.dataset.m; render(); },

  export() {
    const data = { app: 'workout-tracker', version: 1, exportedAt: new Date().toISOString(), days: state.days, sessions: state.sessions };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `workouts-${todayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    try { localStorage.setItem('wt.lastExport', String(Date.now())); } catch (e) { /* ignore */ }
    render();
    toast('Backup exported');
  },
  import() { $('#importFile').value = ''; $('#importFile').click(); },
  'clear-sample'() {
    if (!confirm('Remove the sample program and sample sessions? Sample days you have edited are kept.')) return;
    state.days = state.days.filter((d) => !d.sample);
    state.sessions = state.sessions.filter((s) => !s.sample);
    if (draft && !findDay(draft.dayId)) { draft = null; saveDraft(); }
    persist(); render(); toast('Sample data removed');
  },
  'load-sample'() {
    const s = sampleData();
    state.days.push(...s.days);
    state.sessions.push(...s.sessions);
    persist(); render(); toast('Sample data loaded');
  },
  erase() {
    if (!confirm('Erase ALL workout days and sessions on this device? Export a backup first if you might want them.')) return;
    state = { days: [], sessions: [] };
    draft = null; saveDraft();
    persist(); render(); toast('All data erased');
  },
};

/* ---------- Import ---------- */

function sanitize(raw) {
  if (!isValidData(raw)) throw new Error('This file is not a workout backup.');
  const int = (v, d) => { const n = parseInt(v, 10); return n > 0 ? n : d; };
  const days = raw.days.map((d) => ({
    id: String(d.id || uid()),
    name: String(d.name || ''),
    ...(d.sample ? { sample: true } : {}),
    exercises: (Array.isArray(d.exercises) ? d.exercises : []).map((e) => ({
      id: String(e.id || uid()), name: String(e.name || ''), sets: int(e.sets, 3), reps: int(e.reps, 10),
    })),
  }));
  const sessions = raw.sessions
    .filter((s) => s && /^\d{4}-\d{2}-\d{2}$/.test(s.date) && Array.isArray(s.entries))
    .map((s) => ({
      id: String(s.id || uid()),
      date: s.date,
      dayId: String(s.dayId || ''),
      dayName: String(s.dayName || 'Workout'),
      savedAt: Number(s.savedAt) || 0,
      ...(s.sample ? { sample: true } : {}),
      entries: s.entries
        .filter((e) => e && Array.isArray(e.sets))
        .map((e) => ({
          name: String(e.name || ''),
          sets: e.sets.map((x) => {
            const one = (y) => ({ kg: Math.max(0, Number(y.kg) || 0), reps: Math.max(0, Math.round(Number(y.reps) || 0)) });
            const drops = (Array.isArray(x.drops) ? x.drops : []).map(one).filter((d) => d.reps > 0);
            return { ...one(x), ...(drops.length ? { drops } : {}) };
          }).filter((x) => x.reps > 0),
        }))
        .filter((e) => e.name && e.sets.length),
    }));
  return { days, sessions };
}

$('#importFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const data = sanitize(JSON.parse(reader.result));
      if (!confirm(`Replace your current data (${state.days.length} days, ${state.sessions.length} sessions) with this backup (${data.days.length} days, ${data.sessions.length} sessions)?`)) return;
      state = data;
      draft = null; saveDraft();
      persist(); render(); toast('Backup imported');
    } catch (err) {
      alert('Import failed: ' + (err.message || 'invalid file'));
    }
  };
  reader.readAsText(file);
});

/* ---------- Events ---------- */

document.addEventListener('click', (e) => {
  const row = e.target.closest('tr[data-compare]');
  if (row) {
    compareId = row.dataset.compare; render();
    const c = document.getElementById('compare');
    if (c) c.scrollIntoView({ behavior: reduceMotion.matches ? 'auto' : 'smooth', block: 'start' });
    return;
  }
  const b = e.target.closest('button[data-act]');
  if (b && !b.disabled && actions[b.dataset.act]) actions[b.dataset.act](b, e);
});

document.addEventListener('input', (e) => {
  const t = e.target;
  const f = t.dataset.field;
  if (!f) return;
  if (f === 'setrow') {
    const rows = rowsFor(t.dataset.ctx, t.dataset.k);
    const row = rows && rows[t.dataset.i];
    if (!row) return;
    const target = t.dataset.d != null ? row.drops && row.drops[t.dataset.d] : row;
    if (!target) return;
    target[t.dataset.f] = t.value;
    rowsChanged(t.dataset.ctx);
    if (t.dataset.f === 'kg' && t.dataset.best != null) {
      const best = num(t.dataset.best), kg = num(t.value);
      t.classList.toggle('pr', best != null && kg != null && kg > best);
    }
    return;
  }
  if (f === 'draft-date' && draft) { draft.date = t.value || todayISO(); saveDraft(); return; }
  if (f === 'edit-date' && editDraft) { if (t.value) { editDraft.date = t.value; editDraft.dirty = true; } return; }
  if (f === 'prog-select') { progName = t.value; render(); return; }
  if (f === 'group-select') { progGroup = t.value; compareId = null; render(); return; }

  const d = t.dataset.day && findDay(t.dataset.day);
  if (!d) return;
  touchDay(d);
  if (f === 'day-name') d.name = t.value;
  else {
    const ex = d.exercises.find((x) => x.id === t.dataset.ex);
    if (!ex) return;
    if (f === 'ex-name') ex.name = t.value;
    if (f === 'ex-sets' || f === 'ex-reps') {
      const n = parseInt(t.value, 10);
      if (n > 0 && n <= 99) ex[f === 'ex-sets' ? 'sets' : 'reps'] = n;
    }
  }
  persist();
});

// Snap invalid numbers in the program editor back to the stored value.
document.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.field !== 'ex-sets' && t.dataset.field !== 'ex-reps') return;
  const ex = findDay(t.dataset.day)?.exercises.find((x) => x.id === t.dataset.ex);
  if (ex) t.value = t.dataset.field === 'ex-sets' ? ex.sets : ex.reps;
});

/* ---------- Drag to reorder exercises (Program tab) ---------- */

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');

let drag = null;

document.addEventListener('pointerdown', (e) => {
  const handle = e.target.closest('.handle');
  if (!handle || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  const item = handle.closest('.ex-item');
  const items = [...item.parentElement.querySelectorAll(':scope > .ex-item')];
  const sy = window.scrollY;
  drag = {
    handle, item, items,
    from: items.indexOf(item), to: items.indexOf(item),
    dayId: handle.dataset.day,
    pointerId: e.pointerId,
    startY: e.clientY + sy,
    startScroll: sy,
    lastY: e.clientY,
    height: item.getBoundingClientRect().height,
    centers: items.map((el) => { const r = el.getBoundingClientRect(); return r.top + sy + r.height / 2; }),
  };
  try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  item.classList.add('lifting');
  items.forEach((el) => { if (el !== item) el.classList.add('shifting'); });
  if (navigator.vibrate) navigator.vibrate(10);
  drag.raf = requestAnimationFrame(dragTick);
});

function dragUpdate() {
  const d = drag;
  const c = d.centers;
  let dy = d.lastY + window.scrollY - d.startY;
  dy = Math.max(c[0] - c[d.from] - d.height / 2, Math.min(c[c.length - 1] - c[d.from] + d.height / 2, dy));
  d.item.style.transform = `translateY(${dy}px) scale(1.02)`;
  const center = c[d.from] + dy;
  let to = d.from;
  d.items.forEach((el, i) => {
    let shift = 0;
    if (i > d.from && c[i] < center) { shift = -d.height; to++; }
    if (i < d.from && c[i] > center) { shift = d.height; to--; }
    if (i !== d.from) el.style.transform = shift ? `translateY(${shift}px)` : '';
  });
  if (to !== d.to && navigator.vibrate) navigator.vibrate(5);
  d.to = to;
}

// Keeps the dragged item under the finger and scrolls when it nears the top or bottom.
function dragTick() {
  if (!drag) return;
  const top = 70, bottom = window.innerHeight - 120;
  const startClientY = drag.startY - drag.startScroll;
  // Only scroll once the finger has actually moved toward that edge.
  if (drag.lastY < top && drag.lastY < startClientY - 20) window.scrollBy(0, -Math.ceil((top - drag.lastY) / 5));
  else if (drag.lastY > bottom && drag.lastY > startClientY + 20) window.scrollBy(0, Math.ceil((drag.lastY - bottom) / 5));
  dragUpdate();
  drag.raf = requestAnimationFrame(dragTick);
}

document.addEventListener('pointermove', (e) => {
  if (!drag || e.pointerId !== drag.pointerId) return;
  e.preventDefault();
  drag.lastY = e.clientY;
}, { passive: false });

function dragEnd(e) {
  if (!drag || e.pointerId !== drag.pointerId) return;
  const d = drag; drag = null;
  cancelAnimationFrame(d.raf);
  const oldTop = d.item.getBoundingClientRect().top;
  const day = findDay(d.dayId);
  if (day && d.to !== d.from) {
    const [moved] = day.exercises.splice(d.from, 1);
    day.exercises.splice(d.to, 0, moved);
    touchDay(day);
    persist();
  }
  const id = d.item.dataset.ex;
  render();
  // Let the item settle into its new slot.
  const placed = document.querySelector(`.ex-item[data-ex="${id}"]`);
  if (placed && placed.animate && !reduceMotion.matches) {
    const delta = oldTop - placed.getBoundingClientRect().top;
    placed.animate([{ transform: `translateY(${delta}px) scale(1.02)` }, { transform: 'none' }], { duration: 180, easing: 'ease-out' });
  }
}
document.addEventListener('pointerup', dragEnd);
document.addEventListener('pointercancel', dragEnd);

/* ---------- Swipe left to delete (iPhone style) ---------- */

const DEL_W = 88;
let rowSwipe = null;
let openRow = null;

function closeOpenRow(except) {
  if (openRow && openRow !== except) {
    openRow.classList.remove('open');
    const c = openRow.querySelector(':scope > .swipe-content');
    if (c) c.style.transform = '';
    openRow = null;
  }
}

document.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1) return;
  const row = e.target.closest('.swipe');
  if (!row || e.target.closest('.handle') || e.target.closest('.swipe-del')) {
    if (!row && !e.target.closest('.swipe-del')) closeOpenRow();
    return;
  }
  closeOpenRow(row);
  const t = e.touches[0];
  rowSwipe = { row, content: row.querySelector(':scope > .swipe-content'), x: t.clientX, y: t.clientY, time: Date.now(),
    base: row.classList.contains('open') ? -DEL_W : 0, dx: 0, active: false };
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (!rowSwipe) return;
  const t = e.touches[0];
  const dx = t.clientX - rowSwipe.x, dy = t.clientY - rowSwipe.y;
  if (!rowSwipe.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { rowSwipe = null; return; }
    // Closed rows open with a left swipe; an open row can also be pushed back to the right.
    if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2 && (dx < 0 || rowSwipe.base < 0)) {
      rowSwipe.active = true;
      rowSwipe.row.classList.add('swiping');
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    } else return;
  }
  e.preventDefault();
  const w = rowSwipe.row.offsetWidth;
  let x = rowSwipe.base + dx;
  if (x > 0) x = 0;
  if (x < -w) x = -w;
  rowSwipe.dx = dx;
  rowSwipe.content.style.transform = `translateX(${x}px)`;
}, { passive: false });

function endRowSwipe() {
  if (!rowSwipe) return;
  const rs = rowSwipe; rowSwipe = null;
  if (!rs.active) return;
  rs.row.classList.remove('swiping');
  const w = rs.row.offsetWidth;
  const x = Math.min(0, rs.base + rs.dx);
  const speed = rs.dx / Math.max(1, Date.now() - rs.time); // px per ms, negative = left
  if (x < -w * 0.6) {
    // Long swipe: delete straight away, like Mail.
    rs.content.style.transform = `translateX(${-w}px)`;
    const btn = rs.row.querySelector(':scope > .swipe-del');
    setTimeout(() => { rs.content.style.transform = ''; rs.row.classList.remove('open'); openRow = null; btn && btn.click(); }, 180);
    return;
  }
  const open = x < -DEL_W / 2 || (speed < -0.4 && rs.dx < -20);
  rs.content.style.transform = '';
  rs.row.classList.toggle('open', open);
  openRow = open ? rs.row : null;
}
document.addEventListener('touchend', endRowSwipe);
document.addEventListener('touchcancel', endRowSwipe);

// While a row is open, a tap anywhere else just closes it (as on iPhone).
document.addEventListener('click', (e) => {
  if (!openRow) return;
  if (e.target.closest('.swipe-del') && openRow.contains(e.target)) return;
  e.preventDefault(); e.stopPropagation();
  closeOpenRow();
}, true);

/* ---------- Navigation: animations, swipe back, history ---------- */

const standalone = navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// dir 1 = going forward (new screen comes from the right), -1 = going back
function slideIn(dir) {
  const v = $('#view');
  if (reduceMotion.matches || !v.animate) return;
  v.animate(
    [{ transform: `translateX(${dir * 28}%)`, opacity: 0.4 }, { transform: 'none', opacity: 1 }],
    { duration: 260, easing: 'cubic-bezier(.2,.8,.2,1)' }
  );
}
function enterSub() {
  render(); window.scrollTo(0, 0); slideIn(1);
  try { history.pushState({ sub: true }, ''); } catch (e) { /* ignore */ }
}
function canGoBack() {
  return viewSessionId != null || (tab === 'log' && draft != null && !showDayList);
}
function goBack() {
  if (editDraft) actions['cancel-edit']();
  else if (viewSessionId != null) actions['close-session']();
  else if (canGoBack()) actions.back();
}

// Browser back button / Safari's own edge swipe
window.addEventListener('popstate', () => { if (canGoBack()) goBack(); });

// Finger swipe from the left side to the right = back
let swipe = null;
const view = $('#view');
document.addEventListener('touchstart', (e) => {
  if (e.touches.length !== 1 || !canGoBack()) return;
  const t = e.touches[0];
  // In Safari (not installed) the browser owns the very edge for its own back swipe.
  if (t.clientX > window.innerWidth * 0.4 || (!standalone && t.clientX < 24)) return;
  if (e.target.closest('.swipe.open, .swipe-del')) return;
  swipe = { x: t.clientX, y: t.clientY, time: Date.now(), dx: 0, active: false };
}, { passive: true });

document.addEventListener('touchmove', (e) => {
  if (!swipe) return;
  const t = e.touches[0];
  const dx = t.clientX - swipe.x, dy = t.clientY - swipe.y;
  if (!swipe.active) {
    if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; return; }
    if (dx > 12 && dx > Math.abs(dy) * 1.5) {
      swipe.active = true;
      view.classList.add('dragging');
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    } else return;
  }
  e.preventDefault();
  swipe.dx = Math.max(0, dx);
  view.style.transition = 'none';
  view.style.transform = `translateX(${swipe.dx}px)`;
}, { passive: false });

function endSwipe() {
  if (!swipe) return;
  const s = swipe; swipe = null;
  if (!s.active) return;
  const speed = s.dx / Math.max(1, Date.now() - s.time);
  const done = s.dx > window.innerWidth * 0.33 || (speed > 0.5 && s.dx > 40);
  view.style.transition = `transform ${done ? 180 : 220}ms ease-out`;
  view.style.transform = done ? 'translateX(100vw)' : 'translateX(0)';
  setTimeout(() => {
    view.classList.remove('dragging');
    view.style.transition = '';
    view.style.transform = '';
    if (done) goBack();
  }, done ? 180 : 220);
}
document.addEventListener('touchend', endSwipe);
document.addEventListener('touchcancel', endSwipe);

render();
if (canGoBack()) { try { history.pushState({ sub: true }, ''); } catch (e) { /* ignore */ } }

/* ---------- Offline + updates ---------- */

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.register('sw.js').then((reg) => {
    // A home-screen app resumes instead of reloading, so check for updates on every return.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch(() => {});
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return; // first install: nothing to refresh
    reloading = true;
    location.reload(); // a new version was installed; unsaved workout is kept in storage
  });
}
