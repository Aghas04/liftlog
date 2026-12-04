import { MUSCLES, EQUIPMENT, REGIONS, CUSTOM_SPLIT, EQUIPMENT_PROFILES, ANGLES, regionsOf, exerciseRegions, primaryRegion } from './data.js';
import { searchExercises, matchSuggestions } from './search.js';
import { mergeExercise, mergePreview, moveHistory } from './merge.js';
import { packWorkout, unpackWorkout, resolveShared } from './together.js';
import { workoutsCsv } from './export.js';
import { tipsFor } from './tips.js';
import { GEAR, GEAR_KEYS, FREE_WEIGHTS, FULL_GYM, fitsGear, isFullGym, capDumbbell, capWeight } from './equipment.js';
import { howTo, videoUrl, SYMPTOMS, PAIN_SYMPTOMS } from './howto.js';
import { buildWorkout, paceFromHistory, setsForMinutes, exerciseForRegion, hasPaceHistory } from './builder.js';
import {
  state, save, replaceState, uid, allExercises, exercise, increment, restFor, bodyweightOn, usageCounts, exSetting, setExSetting,
  dayType, visibleSplits, saveSoon, flushSave, loadProblem, onOutsideChange, setLearnedRests, learnedRest,
} from './store.js';
import { learnRests } from './rest.js';
import { cardDrag, isDragging } from './drag.js';
import { APP_VERSION } from './version.js';
import {
  suggest, targetFor, workingSets, sessionE1RM, epley, warmupSets, swapWeight, zoneFor, fatigueLoad, applyWeightChange, weightFit, fitSets,
  personalFatigueRate, fatigueFactor, DEFAULT_FATIGUE_RATE, calibrationFrom, loadFor, deloadSuggestion, deloadSetCount, retargetFrom, workWeightOf,
} from './engine.js';
import { PLAN_DAYS, recommendSplits, readinessAdjust, swapSuggestions, splitById, slotLetter, weeklyTargets, goalSizing, modelSeconds } from './planner.js';
import {
  createPlan, blockedLifts, maintainPlan, currentWeek, upcomingDays, weekVolume, todayOf, nextTraining, pausePlan, resumePlan, setWeekDays, editSession,
  unexclude, excludeLift, dropFromBlock, sessionEntries, runReview, approveReview, postponeReview, reviewDue, isPaused, blockWeek,
  replacementFor, swapOptions, STRENGTH_ZONE, planPool, regeneratePlan,
} from './plancontrol.js';
import {
  recommendSplit, deloadAdvice, achievements, monthRecap, strengthLevels, muscleSets,
  regionSets, regionTargets, regionLastDirect, neglectedRegions, DIRECT, weekKey as planWeekKey, phaseHint,
} from './insights.js';
import { listPhotos, photoBlob, addPhoto, deletePhoto, putPhoto } from './photos.js';
import { workoutCard, shareOrDownload } from './share.js';
import { readHealthExport } from './healthimport.js';
import { lineChart } from './charts.js';
import {
  weightUnit, lengthUnit, fmtWeight, fmtLength, toDisplay, fromDisplay, toLength, fromLength, isKg, stepChoices, snapToStep, LB_PER_KG,
} from './units.js';
import { countUp, confetti } from './fx.js';
import { platesFor, platesSvg, PLATE_SETS } from './plates.js';
import { muscleMap } from './bodymap.js';

const ACCENTS = { lime: '#c4f542', cyan: '#3ed4ff', purple: '#9b8cff', orange: '#ff9447', red: '#ff5f6d' };

function applyTheme() {
  const hex = ACCENTS[state.settings.accent] || ACCENTS.lime;
  document.documentElement.style.setProperty('--accent', hex);
  document.documentElement.style.setProperty('--hit', hex);
}

const $ = sel => document.querySelector(sel);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Weights are stored in lb; these show them in the user's unit.
const U = () => state.settings.units || 'lb';
const wu = () => weightUnit(U());
const fmtW = w => fmtWeight(w, U());
const dispW = lb => Math.round(toDisplay(lb, U()));
const fmtNum = v => (v == null || v === '' ? '' : String(Math.round(v * 10) / 10));
// Body measurements: lengths stored in inches, body fat in %.
const measureUnit = kind => (kind === 'bodyfat' ? '%' : lengthUnit(U()));
const fmtM = (v, kind) => (kind === 'bodyfat' ? fmtNum(v) : fmtLength(v, U()));
const DAY = 86400000;

const ui = {
  tab: 'workout',
  historyId: null,
  progressEx: null,
  progressMetric: 'e1rm',
  sheet: null,
  ranges: loadRanges(), // chart key -> range id
  openCards: new Set(), // finished exercises opened again
  secOpen: new Set(['workout']), // open Settings sections
  timerMini: (() => { try { return !!localStorage.getItem('liftlog.timerMini'); } catch { return false; } })(),
};

function loadRanges() {
  try { return JSON.parse(localStorage.getItem('liftlog.ranges')) || {}; } catch { return {}; }
}

// ---------- Icons ----------
const ICON = {
  workout: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 7v10M18 7v10M3 10v4M21 10v4M6 12h12"/></svg>',
  history: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/></svg>',
  progress: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19h16M5 15l4-4 3 3 7-7"/><path d="M15 7h4v4"/></svg>',
  plan: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.5h6V4M9 10h6M9 14h6M9 18h3"/></svg>',
  health: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/></svg>',
  gear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  arrow: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
};

// Small equipment glyphs shown next to exercise names.
const EQUIP_ICON = {
  barbell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M2 12h20M5 8v8M8 6v12M16 6v12M19 8v8"/></svg>',
  dumbbell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M8 12h8M5 8v8M8 7v10M16 7v10M19 8v8"/></svg>',
  cable: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="5" r="2.5"/><path d="M12 7.5V17M8 19h8M12 17v2"/></svg>',
  machine: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><rect x="6" y="4" width="12" height="16" rx="2"/><path d="M6 9h12M6 13h12M6 17h12"/></svg>',
  bodyweight: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="4.5" r="2"/><path d="M5 9l7 1 7-1M12 10v5l-3 6M12 15l3 6"/></svg>',
  plate_loaded: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.5"/></svg>',
  smith: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M5 3v18M19 3v18M3 10h18"/></svg>',
  ez_bar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12h4l2-2 2 4 2-4 2 4 2-2h6M4 9v6M20 9v6"/></svg>',
  trap_bar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M8 6h8l4 6-4 6H8l-4-6z"/></svg>',
  kettlebell: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M8.5 8a3.5 3.5 0 0 1 7 0"/><circle cx="12" cy="14.5" r="6"/></svg>',
  assisted: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20V5M7 10l5-5 5 5M6 20h12"/></svg>',
};

// ---------- Helpers ----------
function relDays(iso) {
  const d = Math.floor((startOfDay(Date.now()) - startOfDay(new Date(iso).getTime())) / DAY);
  if (d <= 0) return 'today';
  if (d === 1) return 'yesterday';
  return `${d} days ago`;
}
function startOfDay(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
const fmtDate = iso => new Date(iso).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const isBW = ex => ex.equipment === 'bodyweight';
// Assisted machines store assistance as a negative weight; the user sees and types it as a positive number.
const isAssist = ex => ex.equipment === 'assisted';
// Timed holds (planks, hangs): the reps field holds seconds.
const isTimed = ex => !!ex.timed;
const repsTxt = (ex, n) => (isTimed(ex) ? `${n}s` : `${n}`);
const shownW = (ex, w) => (isAssist(ex) && w != null && w !== '' ? -w : w);
const stars = () => state.settings.gymStars || [];

function toast(msg, ms = 2200) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), ms);
}

const fmtK = v => (v >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : v >= 1e4 ? Math.round(v / 1000) + 'k' : Math.round(v).toLocaleString());

// Undo: snapshot the whole state before a destructive change.
let undoSnap = null;
let undoAfter = null;
function withUndo(label, fn) {
  undoSnap = JSON.stringify(state);
  fn();
  undoAfter = JSON.stringify(state);
  document.querySelector('.undo-toast')?.remove();
  const el = document.createElement('div');
  el.className = 'undo-toast';
  el.innerHTML = `<span>${esc(label)}</span><button data-act="undo">Undo</button>`;
  document.body.appendChild(el);
  clearTimeout(withUndo.t);
  withUndo.t = setTimeout(() => { el.remove(); undoSnap = null; }, 5000);
}

function prToast(detail) {
  document.querySelector('.pr-toast')?.remove();
  const el = document.createElement('div');
  el.className = 'pr-toast';
  el.innerHTML = `<span class="pr-trophy">🏆</span><div><b>New PR!</b><small>${esc(detail)}</small></div>`;
  document.body.appendChild(el);
  setTimeout(() => el.classList.add('out'), 2600);
  setTimeout(() => el.remove(), 3000);
}

// Form reset: a lift done lighter on purpose to fix technique. Goals, stall
// checks, plan reviews and PRs restart from it; old sessions stay in history.
const resetOf = id => exSetting(id, 'formReset') || null;
const formResets = () => Object.fromEntries(Object.entries(state.exerciseSettings).filter(([, v]) => v?.formReset?.at).map(([id, v]) => [id, v.formReset.at]));
// Start about 20% under the old working weight; the first clean set then sets
// the rest (practical starting point, corrected by your own first set).
const RESET_FRACTION = 0.8;
function resetStart(ex, zone) {
  const r = resetOf(ex.id);
  if (!r?.oldWeight || isTimed(ex) || isBW(ex) || isAssist(ex)) return null;
  const weight = snapToStep(r.oldWeight * RESET_FRACTION, increment(ex));
  if (!(weight > 0)) return null;
  const [lo, hi] = zone || zoneFor(ex);
  const mid = Math.round((lo + hi) / 2);
  return { weight, reps: Array.from({ length: r.sets || 3 }, (_, i) => Math.max(lo, mid - (i ? 1 : 0))), kind: 'guess',
    reason: `Form reset: about 20% under your old ${fmtW(toDisplay(r.oldWeight, U()))} ${wu()}. Full range, lower under control, stop with about 2 reps left; your first set sets the rest.` };
}

function getW(ctx) {
  return ctx === 'active' ? state.activeWorkout : state.workouts.find(w => w.id === ctx);
}

// Past sessions of an exercise, oldest first. Only workouts before `beforeIso` if given.
// After a form reset, only sessions from the reset on (all: true for every session).
function historyFor(exId, { excludeId, beforeIso, all = false } = {}) {
  const out = [];
  const since = all ? null : resetOf(exId)?.at;
  for (const w of state.workouts) {
    if (w.id === excludeId) continue;
    if (beforeIso && w.date >= beforeIso) continue;
    if (since && w.date < since) continue;
    w.exercises.forEach((e, i) => {
      if (e.exId !== exId) return;
      out.push({ date: w.date, difficulty: e.difficulty, sets: e.sets, deload: e.deload, fatigue: fatigueAt(w, i, false), bw: bodyweightOn(w.date) });
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

// How tired an exercise's muscle is from the lifts before it in workout `w`.
// planned: count every working set listed (today's plan); otherwise only sets done.
function fatigueAt(w, idx, planned) {
  const prior = {};
  w.exercises.slice(0, idx).forEach(e => {
    const m = exercise(e.exId).muscle;
    prior[m] = (prior[m] || 0) + (planned ? e.sets.filter(s => !s.warmup).length : workingSets(e).length);
  });
  return fatigueLoad(prior, exercise(w.exercises[idx]?.exId ?? '').muscle);
}

// Fatigue for a lift about to be added at position idx of the active workout.
function fatigueFor(exId, idx) {
  const w = state.activeWorkout;
  const probe = { exercises: [...w.exercises.slice(0, idx), { exId, sets: [] }] };
  return fatigueAt(probe, idx, true);
}

// Re-suggest lifts not started yet after the workout's order or size changes.
// Weights you've changed by hand are kept; only their rep goals update.
function refreshPlan() {
  const w = state.activeWorkout;
  if (!w) return;
  const bw = bodyweightOn();
  w.exercises.forEach((e, i) => {
    if (e.sets.some(s => s.done) || e.suggestion?.kind === 'guess' || e.suggestion?.kind === 'calibrate') return;
    const ex = exercise(e.exId);
    const sug = fitSets(suggestionFor(ex, fatigueAt(w, i, true), e.zone), e.sets.filter(s => !s.warmup).length, ex);
    if (!sug) return;
    const old = e.suggestion;
    e.suggestion = sug;
    let k = 0;
    for (const s of e.sets) {
      if (s.warmup) continue;
      const planned = sug.weights?.[k] ?? sug.weight;
      const oldPlanned = old?.weights?.[k] ?? old?.weight;
      if (!old || s.weight == null || s.weight === oldPlanned) s.weight = planned;
      const reps = s.weight === planned ? sug.reps[k] ?? sug.reps.at(-1) : targetFor(sug, ex, s.weight, k, bw);
      s.target = reps ? { weight: s.weight, reps } : s.target;
      k++;
    }
  });
  save();
}

function loadOf(ex, weight, dateIso) {
  return loadFor(ex, weight, bodyweightOn(dateIso));
}

function sessionVolume(ex, sets, dateIso) {
  return sets.reduce((sum, s) => sum + loadOf(ex, s.weight, dateIso) * s.reps, 0);
}

function workoutVolume(w) {
  return w.exercises.reduce((sum, e) => sum + sessionVolume(exercise(e.exId), workingSets(e), w.date), 0);
}

function weightLabel(ex, w) {
  if (isAssist(ex)) return w ? `${fmtW(-w)} ${wu()} assist` : 'No assist';
  if (isBW(ex)) return w ? `BW + ${fmtW(w)} ${wu()}` : 'Bodyweight';
  return `${fmtW(w)} ${wu()}`;
}

function setsSummary(ex, sets) {
  const ws = sets.filter(s => s.done && s.reps > 0);
  if (!ws.length) return '';
  const sameW = ws.every(s => s.weight === ws[0].weight);
  if (isTimed(ex) && !ws.some(s => s.weight)) return ws.map(s => `${s.reps}s`).join(', ');
  if (sameW) return `${weightLabel(ex, ws[0].weight)} × ${ws.map(s => repsTxt(ex, s.reps)).join(', ')}`;
  return ws.map(s => `${isAssist(ex) ? `−${fmtW(-s.weight)}` : fmtW(s.weight) || 'BW'}×${s.reps}`).join(', ');
}

const FEEL = { easy: 'Easy', hard: 'Hard', too_hard: 'Too hard' };

// ---------- Workout actions ----------
// `from` is a past workout or a template: its exercises (and supersets) are
// copied in order. An exercise with `sets` (built workouts) gets that many.
// extra: fields stored on the workout (e.g. plan: { id, seq }). readiness:
// today's answers; on a rough day a set comes off some exercises.
function startWorkout(dayId, from, template, name, extra = {}, readiness = null) {
  state.activeWorkout = {
    id: uid(), dayType: dayId, startedAt: new Date().toISOString(), exercises: [], timer: null,
    ...(template ? { templateId: template.id, templateName: template.name } : name ? { templateName: name } : {}),
    ...extra,
  };
  const w = state.activeWorkout;
  const groups = {};
  for (const e of from?.exercises || []) {
    const entry = buildEntry(e.exId, null, fatigueFor(e.exId, w.exercises.length), e.zone);
    if (e.group) entry.group = groups[e.group] ||= uid();
    if (e.rest) entry.rest = e.rest;
    // Planned set counts shrink in a deload week, like the suggestion's own sets do.
    if (e.sets > 0) resizeSets(entry, inDeload() ? deloadSetCount(e.sets) : e.sets);
    w.exercises.push(entry);
  }
  if (readiness) {
    const work = w.exercises.map(e => ({ sets: e.sets.filter(x => !x.warmup).length, main: !!e.zone }));
    const adj = readinessAdjust(work, readiness);
    adj.items.forEach((it, i) => { if (it.sets !== work[i].sets) resizeSets(w.exercises[i], it.sets); });
    w.readiness = { ...readiness, poor: adj.poor, trimmed: adj.trimmed };
    if (adj.trimmed) setTimeout(() => toast(`Rough day: ${adj.trimmed} set${adj.trimmed > 1 ? 's' : ''} trimmed`), 400);
  }
  if (template) {
    const timesUsed = state.workouts.filter(x => x.templateId === template.id).length;
    const offers = swapSuggestions({
      entries: w.exercises, neglect: neglectList(), exercises: pool().exercises, usage: pool().usage, blocked: blocked(),
      equipment: state.plan?.profile.equipment || 'gym', lookup: exercise, timesUsed,
    });
    if (offers.length) w.swapOffers = offers;
  }
  save();
  requestWakeLock();
  ui.tab = 'workout';
  ui.historyId = null;
  closeSheet();
  render(true);
  window.scrollTo(0, 0);
}

// Set an exercise entry to exactly n working sets. Extra sets continue the
// suggestion's rep pattern for their position.
function resizeSets(entry, n) {
  const ex = exercise(entry.exId);
  if (maxSetsPref()) n = Math.min(n, maxSetsPref());
  const warm = entry.sets.filter(s => s.warmup);
  // Not started: the suggestion itself takes the plan's set count, so the 🎯
  // line and the rows match and extra sets get the planned drop.
  if (entry.suggestion && !entry.sets.some(s => s.done && !s.warmup)) {
    const old = entry.suggestion;
    entry.suggestion = fitSets(old, n, ex);
    const before = entry.sets.filter(s => !s.warmup);
    const planned = k => old.weights?.[k] ?? old.weight;
    entry.sets = [...warm, ...setsFrom(entry.suggestion).map((s, k) => {
      const b = before[k];
      // A weight you'd already changed stays, with its goal.
      return b && b.weight != null && planned(k) != null && Math.abs(b.weight - planned(k)) > 1e-9 ? b : s;
    })];
    return;
  }
  const work = entry.sets.filter(s => !s.warmup).slice(0, n);
  while (work.length < n) {
    const prev = work.at(-1) || { weight: null, target: null };
    // An extra set (the plan has more sets than last time) follows the set before it.
    const reps = prev.target?.reps ?? (entry.suggestion && prev.weight != null ? targetFor(entry.suggestion, ex, prev.weight, work.length, bodyweightOn()) : null);
    work.push({ weight: prev.weight ?? null, reps: null, target: reps ? { weight: prev.weight, reps } : null, done: false });
  }
  entry.sets = [...warm, ...work];
}

// Neglected muscle regions, most urgent first, honoring snoozes and opt-outs.
function neglectList() {
  return neglectedRegions(state.workouts, exercise, {
    ignored: state.settings.ignoredRegions, snoozed: state.settings.neglectSnooze, weeklyTarget: state.settings.weeklyTarget,
  });
}

const inDeload = () => !!state.settings.deloadUntil && Date.now() < new Date(state.settings.deloadUntil).getTime();

function setsFrom(sug) {
  return sug
    ? sug.reps.map((r, i) => { const w = sug.weights?.[i] ?? sug.weight; return { weight: w, reps: null, target: { weight: w, reps: r }, done: false }; })
    : [{ weight: null, reps: null, target: null, done: false }];
}

// The lifter's overall fatigue rate from all lifts. Cached until workouts change.
let rateCache = null;
function personalRate() {
  const key = `${state.workouts.length}|${state.workouts.at(-1)?.id}|${state.bodyweight.length}`;
  if (rateCache?.key === key) return rateCache.value;
  const ids = new Set(state.workouts.flatMap(w => w.exercises.map(e => e.exId)));
  const pointsByLift = [...ids].map(id => {
    const ex = exercise(id);
    return historyFor(id)
      .filter(h => workingSets(h).length && !h.deload)
      .map(h => ({ t: new Date(h.date).getTime() / DAY, e1rm: sessionE1RM(h, ex, bodyweightOn(h.date)), f: h.fatigue }));
  });
  rateCache = { key, value: personalFatigueRate(pointsByLift) };
  return rateCache.value;
}

// zone: rep range override (strength-goal main lifts use [3, 6]).
// Your rep range (Settings) for weighted lifts; bodyweight, assisted and timed
// lifts keep their own. null = the research defaults (engine.zoneFor).
const REP_CHOICES = [null, [6, 8], [8, 10], [8, 12], [10, 12], [12, 15]];
const prefZone = ex => (state.settings.repRange && !isTimed(ex) && !isBW(ex) && !isAssist(ex) ? state.settings.repRange : null);
// Before a big weight jump a lift may go a little past your range (to 12, or 3 past a higher top).
const repExtTop = r => (r[1] < 12 ? 12 : r[1] + 3);
const maxSetsPref = () => state.settings.maxSets || null;

function suggestionFor(ex, fatigue = 0, zone = null) {
  const inc = increment(ex);
  const pz = prefZone(ex);
  if (pz) zone = pz;
  let sug = suggest(ex, historyFor(ex.id), {
    increment: inc, bodyweight: bodyweightOn(), fatigue, fatigueRate: personalRate().rate,
    formatWeight: v => `${fmtW(v)} ${wu()}`, ...(zone ? { zone } : {}), ...(pz ? { extTop: repExtTop(pz) } : {}), phase: state.settings.dietPhase || 'maintain',
  });
  // After switching to kg, old lb weights (135 lb = 61.23 kg) aren't real kg
  // loads; snap those onto the step grid. Weights already typed in kg stay as is.
  if (sug && isKg(U()) && sug.weight > 0) {
    const kg = toDisplay(sug.weight, 'kg');
    if (Math.abs(kg * 4 - Math.round(kg * 4)) > 0.02) sug = { ...sug, weight: snapToStep(sug.weight, inc), ...(sug.weights ? { weights: sug.weights.map(w => snapToStep(w, inc)) } : {}) };
  }
  if (sug && inDeload()) {
    // 'deloadWeek' (not 'deload'): only these sessions get excluded from future
    // estimates. A lighter session after missed targets still counts normally.
    sug = deloadSuggestion(sug, ex, inc, bodyweightOn());
  }
  sug = capFor(sug, ex, workoutGear()?.maxDb);
  // The heaviest weight this lift goes to at your gym (a maxed-out machine).
  const top = exSetting(ex.id, 'maxWeight');
  return top ? capWeight(sug, ex, top, (wt, i) => targetFor({ ...sug, zone: [1, 30] }, ex, wt, i, bodyweightOn()), 'machine') : sug;
}

// Heaviest-dumbbell limit: that dumbbell with more reps.
const capFor = (sug, ex, maxDb) => capDumbbell(sug, ex, maxDb, (wt, i) => targetFor({ ...sug, zone: [1, 30] }, ex, wt, i, bodyweightOn()));

// A new lift's starting point from another version of the same movement you've
// done (barbell bench -> dumbbell bench): its last working weight, to convert.
function relatedStart(ex) {
  if (!ex?.movement || ex.timed) return null;
  let best = null;
  for (const x of allExercises()) {
    if (x.id === ex.id || x.movement !== ex.movement) continue;
    const h = historyFor(x.id).filter(s => workingSets(s).length).at(-1);
    if (h && (!best || h.date > best.date)) best = { ex: x, date: h.date, weight: workWeightOf(workingSets(h)) };
  }
  return best && best.weight > 0 ? { ex: best.ex, weight: best.weight } : null;
}

// A set 2+ reps off its goal: the rest of this lift's sets follow today's
// performance. Sets whose reps you've typed stay. Returns the changed set indexes.
function retargetRest(c) {
  const bw = bodyweightOn();
  const adj = retargetFrom(c.e.suggestion, c.ex, c.s, bw);
  if (!adj) return [];
  const at = c.e.sets.indexOf(c.s);
  const changed = [];
  let k = 0;
  c.e.sets.forEach((s, i) => {
    if (i <= at || s.warmup || s.done || s.reps != null) return;
    const w = s.weight ?? c.s.weight;
    const reps = targetFor(adj, c.ex, w, k++, bw);
    if (reps && reps !== s.target?.reps) { s.target = { weight: w, reps }; changed.push(i); }
  });
  if (changed.length) toast(c.s.reps < c.s.target.reps ? 'Harder than planned today: next sets adjusted' : 'Stronger than planned: next sets raised');
  return changed;
}

// Rebuild a lift you haven't started (new step, machine limit, form reset):
// fresh goals, same number of sets as before.
function rebuildEntry(e, fatigue) {
  const n = e.sets.filter(s => !s.warmup).length;
  const fresh = buildEntry(e.exId, null, fatigue, e.zone);
  e.suggestion = fresh.suggestion;
  e.sets = fresh.sets;
  if (n > 0) resizeSets(e, n);
}

// A fresh exercise entry. `from` gives a rough starting weight when swapping
// to a lift with no history: { ex, weight }.
// zone: rep range override kept on the entry (strength-goal main lifts).
function buildEntry(exId, from, fatigue = 0, zone = null) {
  const ex = exercise(exId);
  zone = prefZone(ex) || zone;
  let sug = suggestionFor(ex, fatigue, zone);
  // Your most sets per lift (Settings).
  if (sug && maxSetsPref() && sug.reps.length > maxSetsPref()) sug = fitSets(sug, maxSetsPref(), ex);
  if (!sug) sug = resetStart(ex, zone);
  if (!sug && !from) from = relatedStart(ex);
  if (!sug && from) {
    const weight = swapWeight(from.ex, ex, from.weight, increment(ex));
    if (weight) {
      const [lo, hi] = zone || zoneFor(ex);
      const mid = Math.round((lo + hi) / 2);
      sug = { weight, reps: [mid, mid, mid - 1], kind: 'guess', reason: `Rough guess from ${from.ex.name} — adjust to what feels right.` };
    }
  }
  return { uid: uid(), exId, difficulty: 'hard', sets: setsFrom(sug), suggestion: sug, ...(zone ? { zone } : {}) };
}

function addExercise(exId, doRender = true) {
  const w = state.activeWorkout;
  if (!w) return;
  w.exercises.push(buildEntry(exId, null, fatigueFor(exId, w.exercises.length)));
  save();
  if (doRender) {
    closeSheet();
    render();
    const cards = document.querySelectorAll('.ex-card');
    cards[cards.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

// at: when it ended (a workout left open: the time of its last set).
function finishWorkout(at = null) {
  const w = state.activeWorkout;
  const prs = workoutPRs(w);
  const exercises = w.exercises
    .map(e => ({
      exId: e.exId,
      difficulty: e.difficulty,
      ...(e.suggestion?.kind === 'deloadWeek' ? { deload: true } : {}),
      ...(e.group ? { group: e.group } : {}),
      sets: e.sets.filter(s => s.done && s.reps > 0).map(({ weight, reps, target, warmup, pr }) => ({ weight: weight || 0, reps, target, warmup: !!warmup, done: true, ...(pr ? { pr: true } : {}) })),
    }))
    .filter(e => e.sets.length);
  const saved = {
    id: w.id, dayType: w.dayType, date: w.startedAt, finishedAt: at || new Date().toISOString(), exercises,
    ...(w.templateId ? { templateId: w.templateId } : {}),
    ...(w.templateName ? { templateName: w.templateName } : {}),
    ...(w.plan ? { plan: w.plan } : {}),
    ...(w.readiness ? { readiness: w.readiness } : {}),
    ...(w.together ? { together: true } : {}),
  };
  state.workouts.push(saved);
  state.workouts.sort((a, b) => a.date.localeCompare(b.date));
  state.activeWorkout = null;
  ui.focus = false;
  save();
  stopTimer();
  releaseWakeLock();
  closeSheet();
  const fresh = syncAchievements();
  render(true);
  window.scrollTo(0, 0);
  celebrate(saved, prs, fresh);
}

// Record newly earned achievements; returns the new ones.
function syncAchievements() {
  const fresh = achievements(state.workouts, exercise, bodyweightOn, U()).filter(a => a.earned && !state.achievements[a.id]);
  for (const a of fresh) state.achievements[a.id] = new Date().toISOString();
  if (fresh.length) save();
  return fresh;
}

// Full-screen "workout complete" moment.
function celebrate(w, prs, fresh = []) {
  const dt = dayType(w.dayType);
  const sets = w.exercises.reduce((n, e) => n + workingSets(e).length, 0);
  const mins = Math.max(1, Math.round((new Date(w.finishedAt) - new Date(w.date)) / 60000));
  const { streak } = weekStats();
  const prRow = p => `<div class="cel-pr"><span>🏆</span><div><b>${esc(p.name)}</b><small>New best · ${dispW(p.now)} ${wu()} est. 1RM (+${dispW(p.now - p.prev)})</small></div></div>`;
  const el = document.createElement('div');
  el.className = 'celebrate';
  el.style.setProperty('--c', dt.color);
  el.innerHTML = `
    <button class="cel-x" data-act="closeCelebrate" aria-label="Close">✕</button>
    <div class="cel-inner">
      <div class="cel-ico">${dt.icon}</div>
      <div class="eyebrow">Workout complete</div>
      <h1>${esc(dt.name)} crushed.</h1>
      <div class="cel-stats">
        <div><b data-count="${mins}">0</b><span>minutes</span></div>
        <div><b data-count="${sets}">0</b><span>sets</span></div>
        <div><b data-count="${dispW(workoutVolume(w))}">0</b><span>${wu()} moved</span></div>
      </div>
      ${prs.length ? `<div class="cel-prs">${prs.slice(0, 4).map(prRow).join('')}</div>` : ''}
      ${prs.length > 4 ? `<details class="cel-more"><summary>+${prs.length - 4} more PRs</summary><div class="cel-prs">${prs.slice(4).map(prRow).join('')}</div></details>` : ''}
      ${fresh.length ? `<div class="cel-awards">${fresh.map(a => `<div class="cel-aw"><span>${a.icon}</span><div><small>Achievement unlocked</small><b>${esc(a.name)}</b></div></div>`).join('')}</div>` : ''}
      ${streak ? `<div class="cel-streak">🔥 ${streak}-week streak — keep it going</div>` : ''}
      <div class="row cel-btns">
        <button class="btn" data-act="shareWorkout" data-id="${w.id}">Share</button>
        <button class="btn primary" data-act="closeCelebrate">Done</button>
      </div>
    </div>`;
  document.body.appendChild(el);
  countUp(el);
  confetti([dt.color, ACCENTS[state.settings.accent] || ACCENTS.lime, '#ffffff', '#ffd34d']);
}

function workoutPRs(w, excludeId) {
  const prs = [];
  for (const e of w.exercises) {
    const ex = exercise(e.exId);
    const bw = bodyweightOn(w.date || w.startedAt);
    const done = { sets: e.sets.filter(s => s.done && s.reps > 0) };
    const now = sessionE1RM(done, ex, bw);
    if (!now) continue;
    const r = resetOf(e.exId);
    const after = r && (w.date || w.startedAt) >= r.at;
    const hist = historyFor(e.exId, { excludeId, all: !after });
    if (!hist.length) continue;
    const prev = Math.max(...hist.map(h => sessionE1RM(h, ex, bodyweightOn(h.date))));
    if (now > prev + 0.01) prs.push({ name: after ? `${ex.name} (clean form)` : ex.name, now, prev });
  }
  return prs;
}

// ---------- Rest timer ----------
let audioCtx = null;
function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch { /* no audio */ }
}
function beep(times = 3, vol = 0.4) {
  if (!audioCtx) return;
  try {
    const t0 = audioCtx.currentTime;
    [0, 0.25, 0.5].slice(0, times).forEach(off => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, t0 + off);
      g.gain.exponentialRampToValueAtTime(vol, t0 + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + off + 0.18);
      o.connect(g).connect(audioCtx.destination);
      o.start(t0 + off);
      o.stop(t0 + off + 0.2);
    });
  } catch { /* ignore */ }
  navigator.vibrate?.([200, 100, 200]);
}

function startTimer(exId, override) {
  const w = state.activeWorkout;
  if (!w) return;
  const secs = override ?? restFor(exId);
  w.timer = { end: Date.now() + secs * 1000, total: secs, exId, beeped: false };
  save();
  tick();
}
function stopTimer() {
  if (state.activeWorkout) { state.activeWorkout.timer = null; save(); }
  $('#timer').hidden = true;
}
function adjustTimer(delta) {
  const t = state.activeWorkout?.timer;
  if (!t) return;
  t.end += delta * 1000;
  t.total = Math.max(1, t.total + delta);
  if (t.end > Date.now()) t.beeped = false;
  save();
  tick();
}

function tick() {
  holdTick();
  const w = state.activeWorkout;
  const el = $('#timer');
  const elapsed = $('#elapsed');
  if (w && elapsed) {
    const m = Math.floor((Date.now() - new Date(w.startedAt).getTime()) / 60000);
    elapsed.textContent = m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60}m`;
  }
  const t = w?.timer;
  if (ui.focus) focusTick();
  if (!t || ui.focus) { el.hidden = true; return; }
  const left = Math.round((t.end - Date.now()) / 1000);
  const over = left <= 0;
  if (over && !t.beeped) { t.beeped = true; save(); beep(); }
  if (left < -300) { stopTimer(); return; }
  const a = Math.abs(left);
  const txt = `${over ? '+' : ''}${Math.floor(a / 60)}:${String(a % 60).padStart(2, '0')}`;
  const pct = over ? 100 : Math.max(0, Math.min(100, 100 - (left / t.total) * 100));
  // Heads-up buzz 10 seconds before the next set.
  if (!over && left <= 10 && left > 0 && !t.warned) { t.warned = true; if (navigator.vibrate) navigator.vibrate(60); else beep(1, 0.12); }
  // Build the controls once so taps aren't lost when the numbers update.
  if (!el.firstElementChild) {
    el.innerHTML = `
      <button class="ring" data-act="focusOpen" aria-label="Full-screen timer"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="44" class="track"/><circle cx="50" cy="50" r="44" class="fill"/></svg><span class="t"></span></button>
      <div class="tt"><div class="lbl"></div><div class="next"></div>
        <div class="tbtns"><button data-act="timerAdj" data-d="-15">−15s</button><button data-act="timerAdj" data-d="15">+15s</button><button data-act="timerStop" aria-label="Skip rest">Skip</button><button class="tmini" data-act="timerMini" aria-label="Smaller timer">▾</button></div></div>`;
  }
  el.hidden = false;
  // Color slides from a calm blue while you rest to your accent color as the
  // next set gets close; the last 10 seconds pulse, then it glows when done.
  const mix = over ? 100 : Math.round(Math.max(0, Math.min(100, (pct - 40) / 60 * 100)));
  el.style.setProperty('--c', `color-mix(in srgb, var(--accent) ${mix}%, #3ed4ff)`);
  el.className = [over ? 'over' : '', !over && left <= 10 ? 'soon' : '', ui.timerMini ? 'mini' : ''].join(' ').trim();
  el.querySelector('.t').textContent = txt;
  el.querySelector('.lbl').textContent = over ? 'Go — next set!' : left <= 10 ? 'Get ready…' : `Resting · ${exercise(t.exId).name}`;
  el.querySelector('.next').textContent = upNextText(w);
  const C = 2 * Math.PI * 44;
  el.querySelector('.fill').style.strokeDasharray = `${(pct / 100) * C} ${C}`;
}

// "Up next: Bench Press · set 3 of 4 · 185 lb × 8"
function upNextText(w) {
  for (const e of w.exercises) {
    const work = e.sets.filter(x => !x.warmup);
    const k = work.findIndex(x => !x.done);
    if (k < 0) continue;
    const ex = exercise(e.exId);
    const st = work[k];
    const wt = st.weight ?? st.target?.weight;
    const load = wt != null ? weightLabel(ex, wt) : '';
    const reps = st.target?.reps ? ` × ${repsTxt(ex, st.target.reps)}` : '';
    return `Up next: ${ex.name} · set ${k + 1} of ${work.length}${load ? ` · ${load}${reps}` : ''}`;
  }
  return 'Last set done — finish when ready';
}

// Bring the exercise you're on into view.
function scrollToCurrent() {
  const card = document.querySelector('.ex-card.current');
  if (card) card.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
setInterval(tick, 500);

// Keep the screen on during a workout where supported.
let wakeLock = null;
async function requestWakeLock() {
  try { if ('wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); wakeLock?.addEventListener('release', () => { wakeLock = null; }); } catch { wakeLock = null; }
}
function releaseWakeLock() { wakeLock?.release?.(); wakeLock = null; }
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (state.activeWorkout) requestWakeLock();
    tick();
  }
});

// ---------- Rendering: exercise card ----------
// How a finished set compares to its goal. One short is a normal attempt at
// "one more rep than last time"; two or more short is a miss (same rule the
// suggestion engine uses).
function setStatus(s) {
  if (!s.done || !s.target || s.reps == null) return '';
  if (s.reps <= s.target.reps - 2) return 'miss';
  if (s.reps === s.target.reps - 1) return 'near';
  return '';
}

function setRow(ctx, ei, si, e, ex, s, live) {
  const status = setStatus(s);
  const bw = isBW(ex);
  return `
  <div class="set-row ${s.done ? 'done' : ''} ${status} ${s.done && s.pr ? 'pr' : ''}" data-w="${ctx}" data-e="${ei}" data-s="${si}">
    <button class="set-num ${s.warmup ? 'warm' : ''}" data-act="warmup" aria-label="Toggle warm-up">${s.warmup ? 'W' : si + 1 - e.sets.slice(0, si).filter(x => x.warmup).length}</button>
    <div class="stepper">
      <button data-act="step" data-f="weight" data-d="-1" aria-label="Less weight">−</button>
      <input data-field="weight" inputmode="decimal" value="${fmtW(shownW(ex, s.weight))}" placeholder="${isAssist(ex) ? 'assist' : bw ? '+0' : wu()}" aria-label="${isAssist(ex) ? 'Assistance' : 'Weight'}">
      <button data-act="step" data-f="weight" data-d="1" aria-label="More weight">+</button>
    </div>
    <div class="stepper reps">
      ${isTimed(ex) && live && !s.done
        ? `<button class="hold-btn" data-act="holdToggle" aria-label="Time this hold">${holdingRow(ctx, ei, si) ? '■' : '▶'}</button>`
        : '<button data-act="step" data-f="reps" data-d="-1" aria-label="Fewer reps">−</button>'}
      <input data-field="reps" inputmode="numeric" value="${s.reps ?? ''}" placeholder="${s.target ? s.target.reps : isTimed(ex) ? 'sec' : 'reps'}" aria-label="${isTimed(ex) ? 'Seconds' : 'Reps'}">
      <button data-act="step" data-f="reps" data-d="1" aria-label="More reps">+</button>
    </div>
    <button class="check" data-act="done" aria-label="Mark set done">${ICON.check}</button>
    ${s.target || (s.done && s.pr) ? `<div class="goal">${goalText(s, ex)}</div>` : ''}
  </div>`;
}

function goalText(s, ex) {
  const status = setStatus(s);
  const parts = [];
  if (s.done && s.pr) parts.push('🏆 New PR');
  const g = s.target ? `goal ${s.target.reps}${ex && isTimed(ex) ? 's' : ''}` : '';
  if (s.target) parts.push(status === 'miss' ? `missed · ${g}` : status === 'near' ? `1 short · ${g}` : g);
  return parts.join(' · ');
}

// Best estimated 1RM for an exercise before this set: past sessions plus
// other finished sets in the current workout.
function bestBefore(c) {
  const hist = historyFor(c.e.exId, { excludeId: c.w.id });
  if (!hist.length) return null;
  let best = Math.max(...hist.map(h => sessionE1RM(h, c.ex, bodyweightOn(h.date))));
  c.e.sets.forEach(s => {
    if (s !== c.s && s.done && !s.warmup && s.reps > 0) best = Math.max(best, epley(loadOf(c.ex, s.weight), s.reps));
  });
  return best;
}

// Index of the exercise you're on: the first one with sets left.
const currentIndex = w => w.exercises.findIndex(e => !cardComplete(e));

// A finished exercise folds down to one line (tap to open it again).
function doneCardHtml(w, ctx, ei) {
  const e = w.exercises[ei];
  const ex = exercise(e.exId);
  const pr = e.sets.some(s => s.done && s.pr);
  return `<section class="ex-card done-card" data-w="${ctx}" data-e="${ei}" style="--c:${dayType(w.dayType)?.color}">
    <button class="dc-head" data-act="toggleCard" data-uid="${e.uid}">
      <span class="dc-check">${ICON.check}</span>
      <div class="dc-txt"><b>${esc(ex.name)}${pr ? ' <em class="dc-pr">🏆 PR</em>' : ''}</b><small>${esc(setsSummary(ex, e.sets.filter(x => !x.warmup)))}</small></div>
      <span class="dc-open">Edit</span>
    </button>
    <div class="feel compact"><div class="seg">${Object.entries(FEEL).map(([v, l]) => `<button data-act="feel" data-v="${v}" class="${(e.difficulty || 'hard') === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
  </section>`;
}

function exCard(w, ctx, ei, live) {
  const e = w.exercises[ei];
  if (live && cardComplete(e) && !ui.openCards?.has(e.uid)) return doneCardHtml(w, ctx, ei);
  const ex = exercise(e.exId);
  const isCurrent = live && currentIndex(w) === ei;
  // A past workout shows the session before it as it was (form reset or not).
  const hist = live ? historyFor(e.exId) : historyFor(e.exId, { excludeId: w.id, beforeIso: w.date, all: true });
  const last = [...hist].reverse().find(h => workingSets(h).length);
  const sug = e.suggestion;
  const note = exSetting(e.exId, 'note');

  let sugHtml = '';
  if (live) {
    if (sug?.kind === 'calibrate') {
      sugHtml = `<div class="suggest"><div class="target">🎯 Targets set from your first set</div><div class="why">Later sets aim to match it, then drop about a rep each.</div></div>`;
    } else if (sug && isTimed(ex)) {
      sugHtml = `<div class="suggest"><div class="target">⏱ ${sug.reps.map(r => `${r}s`).join(' · ')}${sug.weight ? ` · ${weightLabel(ex, sug.weight)}` : ''}</div><div class="why">${esc(sug.reason)}</div></div>`;
    } else if (sug) {
      // The workout-order adjustment stays out of sight mid-workout; it's one tap away.
      const pk = pickedInfo(e, ex);
      const target = pk ? pk.target : planText(ex, sug);
      const based = sug.basedOn ? `<div class="why">Goals based on ${relDays(sug.basedOn.date)}: ${esc(setsSummary(ex, sug.basedOn.sets))}${sug.basedOn.why === 'best' ? ' (your best recent session)' : ' (when this lift came at a similar point in the workout)'}.</div>` : '';
      sugHtml = `<div class="suggest"><div class="target">🎯 ${target}</div><div class="picked">${pk ? pk.html : ''}</div><div class="why reason"${pk ? ' hidden' : ''}>${esc(sug.reason)}</div>${based}${restNoteHtml(e)}
        ${sug.fatigueNote ? `<details class="why-more"><summary>Why this number?</summary><p>${esc(sug.fatigueNote)}</p></details>` : ''}
        ${sug.bigJump ? '<button class="link-btn" data-act="exMenu">Set a smaller weight step for this lift</button>' : ''}
        ${(isBW(ex) || isAssist(ex)) && !bodyweightOn() ? '<button class="link-btn" data-act="tab" data-tab="health">Log your bodyweight for smarter targets</button>' : ''}</div>
        ${sug.stalled && !e.sets.some(s => s.done) ? `<div class="banner info stall"><div>No progress in the last 3 sessions. Pick one to get it moving again:</div>
          <div class="banner-btns"><button data-act="stallReset">10% lighter, build back up</button><button data-act="addSet">Add a set</button><button data-act="stallSwap">Swap it</button></div></div>` : ''}`;
    } else {
      const [lo, hi] = e.zone || zoneFor(ex);
      if (isTimed(ex)) sugHtml = `<div class="suggest first"><div class="why">New hold: tap ▶ to time it and stop when your form starts to break. Next time the app sets a goal.</div></div>`;
      else sugHtml = `<div class="suggest first"><div class="why">New lift: pick a weight you could do about ${Math.min(hi, lo + 4)} times with good form and stop with 2 reps left. After the first set, the app sets targets for the rest.</div></div>`;
    }
  }
  const rs = live ? resetOf(e.exId) : null;
  const lastHtml = last
    ? `<div class="last">Last (${relDays(last.date)}): ${esc(setsSummary(ex, last.sets))}${last.difficulty && last.difficulty !== 'hard' ? ` · ${FEEL[last.difficulty]}` : ''}</div>`
    : rs ? `<div class="last">Form reset ${relDays(rs.at)}: building back from ${esc(weightLabel(ex, rs.oldWeight || 0))} with clean reps.</div>` : '';

  return `
  <section class="ex-card ${cardComplete(e) ? 'complete' : ''} ${e.group ? 'ss' : ''} ${isCurrent ? 'current' : ''}" data-w="${ctx}" data-e="${ei}" style="--c:${dayType(w.dayType)?.color}">
    ${isCurrent ? '<div class="now-tag">▶ Now</div>' : ''}
    ${e.group ? `<div class="ss-label">🔗 Superset ${groupLetter(w, e.group)}</div>` : ''}
    <div class="ex-head">
      <div><span class="tag">${EQUIP_ICON[ex.equipment] || ''}${MUSCLES[ex.muscle] || ''}</span><h3>${esc(ex.name)}</h3></div>
      <div class="ex-tools">
        ${live && ['barbell', 'smith', 'plate_loaded'].includes(ex.equipment) ? `<button data-act="platesSheet" aria-label="Plate calculator">Plates</button>` : ''}
        ${live ? `<button data-act="howtoOpen" aria-label="How to do it">How to</button>` : ''}
        ${live ? `<button data-act="restSheet">⏱ ${restFor(e.exId)}s</button>` : ''}
        ${live
          ? `<button data-act="exMenu" aria-label="Exercise options">•••</button>`
          : `<button data-act="removeEx" aria-label="Remove exercise">✕</button>`}
      </div>
    </div>
    ${note ? `<div class="ex-note">📝 ${esc(note)}</div>` : ''}
    ${e.zone ? `<div class="zone-tag">Strength · ${e.zone[0]}–${e.zone[1]} reps</div>` : ''}${sugHtml}${lastHtml}
    <div class="set-head"><span>Set</span><span>${isAssist(ex) ? 'Assist ' + wu() : isBW(ex) ? '+ ' + wu() : wu()}</span><span>${isTimed(ex) ? 'Seconds' : 'Reps'}</span><span></span></div>
    ${e.sets.map((s, si) => setRow(ctx, ei, si, e, ex, s, live)).join('')}
    <div class="set-actions">
      <button class="minus" data-act="removeSet">− Set</button>
      <button data-act="addSet">+ Add set</button>
    </div>
    <div class="feel">
      <span>How did it feel?</span>
      <div class="seg">
        ${Object.entries(FEEL).map(([v, l]) => `<button data-act="feel" data-v="${v}" class="${(e.difficulty || 'hard') === v ? 'on' : ''}">${l}</button>`).join('')}
      </div>
    </div>
  </section>`;
}

function groupLetter(w, g) {
  const groups = [...new Set(w.exercises.map(x => x.group).filter(Boolean))];
  return String.fromCharCode(65 + groups.indexOf(g));
}

// After a set: start rest, or hand off to the next lift in a superset.
function afterSet(c) {
  const { w, e } = c;
  if (c.s.warmup) { startTimer(e.exId, Math.min(60, restFor(e.exId))); return; }
  if (!e.group) { startTimer(e.exId); return; }
  const doneCount = x => x.sets.filter(s => s.done && !s.warmup).length;
  const mine = doneCount(e);
  const next = w.exercises.find(x => x !== e && x.group === e.group && doneCount(x) < mine && x.sets.some(s => !s.done && !s.warmup));
  if (!next) { startTimer(e.exId); return; }
  stopTimer();
  toast(`Superset → ${exercise(next.exId).name}`);
  const idx = w.exercises.indexOf(next);
  setTimeout(() => document.querySelectorAll('.ex-card')[idx]?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
}

function cardComplete(e) {
  return e.sets.length > 0 && e.sets.every(s => s.done);
}

function refreshRow(row) {
  const { w: ctx, e: ei, s: si } = row.dataset;
  const w = getW(ctx);
  const e = w.exercises[+ei];
  const ex = exercise(e.exId);
  const tmp = document.createElement('div');
  tmp.innerHTML = setRow(ctx, +ei, +si, e, ex, e.sets[+si], ctx === 'active');
  row.replaceWith(tmp.firstElementChild);
}

function refreshCard(card) {
  const { w: ctx, e: ei } = card.dataset;
  const tmp = document.createElement('div');
  tmp.innerHTML = exCard(getW(ctx), ctx, +ei, ctx === 'active');
  card.replaceWith(tmp.firstElementChild);
  updateProgress();
}

// ---------- Rendering: views ----------
function setProgress(w) {
  let done = 0, total = 0;
  for (const e of w.exercises) for (const s of e.sets) if (!s.warmup) { total++; if (s.done) done++; }
  return { done, total };
}

const exerciseCountText = w => {
  const i = currentIndex(w);
  return i < 0 ? 'all done 🎉' : `exercise ${i + 1} of ${w.exercises.length}`;
};

function updateProgress() {
  const w = state.activeWorkout;
  const el = $('#setProg');
  if (!w || !el) return;
  const ec = $('#exCount'); if (ec) ec.textContent = exerciseCountText(w);
  const { done, total } = setProgress(w);
  el.querySelector('i').style.width = total ? (done / total) * 100 + '%' : '0';
  $('#setCount').textContent = `${done}/${total} sets`;
}

function viewWorkout() {
  const w = state.activeWorkout;
  if (w) {
    const dt = dayType(w.dayType);
    const { done, total } = setProgress(w);
    return `
    <div class="active" style="--c:${dt.color}">
      <div class="workout-head">
        <div class="top">
          <div class="wh-title"><span class="day-ico sm">${dt.icon}</span>
            <div><h1>${esc(dt.name)}</h1><div class="sub">${w.templateName ? `<span class="tpl-tag">${esc(w.templateName)}</span> ` : ''}<span id="elapsed">0 min</span> · <span id="setCount">${done}/${total} sets</span>${w.exercises.length ? ` · <span id="exCount">${exerciseCountText(w)}</span>` : ''}</div></div></div>
          <div class="wh-btns"><button class="focus-btn" data-act="focusOpen" aria-label="Focus mode">⛶ Focus</button><button class="finish-btn" data-act="finishSheet">Finish</button></div>
        </div>
        <div class="prog" id="setProg"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div>
      </div>
      ${staleHtml(w)}
      ${swapOffersHtml(w)}
      ${w.exercises.map((_, i) => exCard(w, 'active', i, true)).join('')}
      ${w.exercises.length ? '' : `<div class="empty"><div class="big-ico">${dt.icon}</div>Add your first exercise to get started.</div>`}
      ${workoutTipHtml(w, dt)}
      <button class="btn primary day" data-act="picker">+ Add exercise</button>
      ${w.exercises.length ? `<div class="row" style="margin-top:10px"><button class="btn ghost" data-act="saveTplSheet">💾 Save as template</button><button class="btn ghost" data-act="shareTogether">👥 Train together</button></div>` : ''}
    </div>`;
  }

  const needsBackup = state.workouts.length >= 3 &&
    (!state.settings.lastBackup || Date.now() - new Date(state.settings.lastBackup).getTime() > 7 * DAY);
  const lastOf = id => [...state.workouts].sort((a, b) => b.date.localeCompare(a.date)).find(x => x.dayType === id);
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  const { thisWeek, streak } = weekStats();
  const days = new Set(state.workouts.map(w => startOfDay(new Date(w.date).getTime())));
  const monday = weekKey(Date.now());
  const today = startOfDay(Date.now());
  const week = ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((l, i) => {
    const t = startOfDay(monday + i * DAY + 3600000);
    return `<div class="wd ${days.has(t) ? 'on' : ''} ${t === today ? 'today' : ''}"><span>${l}</span><i></i></div>`;
  }).join('');
  const splits = visibleSplits();
  const planWk = state.plan ? planWeekNow() : null;
  const pick = !planWk && splits.length ? recommendSplit(state.workouts, exercise, splits) : null;
  const neglect = neglectList();
  const pickHtml = !pick ? '' : pick.rest
    ? `<div class="pick-card rest"><span class="day-ico">😴</span><div class="pick-txt"><small>Today</small><b>Rest day</b><span>${esc(pick.reason)}</span></div></div>`
    : `<button class="pick-card" style="--c:${pick.day.color}" data-act="start" data-day="${pick.day.id}">
        <span class="day-ico">${pick.day.icon}</span>
        <div class="pick-txt"><small>Today's pick</small><b>${esc(pick.day.name)}</b><span>${esc(pick.reason)}</span></div>
        <span class="go">${ICON.arrow}</span></button>`;
  return `
  <div class="top">
    <div><div class="eyebrow">${greeting}</div><h1>Let's lift.</h1></div>
    <button class="icon-btn" data-act="settings" aria-label="Settings">${ICON.gear}</button>
  </div>
  <div class="week-card">
    <div class="week-stats">
      <div><b data-count="${thisWeek}">${thisWeek}</b><span>this week</span></div>
      <div><b data-count="${streak}" data-prefix="${streak ? '🔥 ' : ''}">${streak ? '🔥 ' + streak : '0'}</b><span>week streak</span></div>
      <div><b data-count="${state.workouts.length}">${state.workouts.length}</b><span>total</span></div>
    </div>
    <div class="week-days">${week}</div>
  </div>
  ${!isStandalone() && isPhone() ? `<button class="banner install-banner" data-act="installSheet"><div>📲 <b>Add to Home Screen</b> so your data is kept safe.</div><span>How?</span></button>` : ''}
  ${needsBackup ? `<div class="banner"><div>It's been a while since your last backup.</div><button data-act="export">Back up</button></div>` : ''}
  ${phaseBannerHtml()}
  ${deloadBanner()}
  ${reviewCardHtml()}
  ${planWk ? todayPlanHtml(planWk) : pickHtml}
  ${planWk ? "" : planIntroHtml(true)}
  <button class="pick-card build-card" style="--c:${CUSTOM_SPLIT.color}" data-act="buildSheet">
    <span class="day-ico">${CUSTOM_SPLIT.icon}</span>
    <div class="pick-txt"><small>Custom</small><b>Build today's workout</b><span>Choose the volume, it picks the lifts${neglect[0] ? ` and covers ${esc(neglect[0].name.toLowerCase())}` : ''}.</span></div>
    <span class="go">${ICON.arrow}</span></button>
  ${attentionHtml(neglect.slice(0, 3))}
  <div class="section-title row-title"><span>${planWk || pick?.day ? 'Or pick any split' : 'Pick today’s split'}</span><button data-act="splitsSheet">Edit splits</button></div>
  <div class="days">
    ${splits.length ? '' : `<button class="btn ghost" data-act="splitEdit">+ Add your first split</button>`}
    ${splits.map(d => {
      const l = lastOf(d.id);
      const n = state.templates.filter(t => t.splitId === d.id).length;
      return `<button class="day-btn ${pick?.day?.id === d.id ? 'suggested' : ''}" style="--c:${d.color}" data-act="start" data-day="${d.id}">
        <span class="day-ico">${d.icon}</span>
        <div class="day-txt"><strong>${esc(d.name)}</strong>
          <span class="muscles">${d.muscles.map(m => MUSCLES[m]).join(' · ')}</span>
          <span class="when">${l ? `Last done ${relDays(l.date)}` : 'Not done yet'}${n ? ` · ${n} template${n > 1 ? 's' : ''}` : ''}</span></div>
        <span class="go">${ICON.arrow}</span></button>`;
    }).join('')}
  </div>`;
}

// Home card listing neglected regions, each with snooze and opt-out.
function attentionHtml(list) {
  if (!list.length) return '';
  return `<div class="card attn">
    <div class="attn-head">⚠️ Needs attention</div>
    ${list.map(n => `<div class="attn-row">
      <div class="attn-txt"><b>${esc(n.name)}</b><small>${esc(n.reason)}</small></div>
      <button data-act="snoozeRegion" data-r="${n.region}">Snooze</button>
      <button class="muted" data-act="ignoreRegion" data-r="${n.region}">Don't track</button>
    </div>`).join('')}
  </div>`;
}

// One gentle tip per workout: a neglected region this workout's split can
// train that no lift in the workout covers yet, with a one-tap add.
function workoutTipHtml(w, dt) {
  if (w.tipDismissed) return '';
  const covered = new Set();
  for (const e of w.exercises) for (const [r, wt] of Object.entries(exerciseRegions(exercise(e.exId)))) if (wt >= DIRECT) covered.add(r);
  const n = neglectList().find(x => !covered.has(x.region) && dt.muscles.includes(x.muscle));
  if (!n) return '';
  const p = pool();
  const ex = exerciseForRegion(n.region, p.exercises, p.usage);
  if (!ex) return '';
  return `<div class="tip">
    <div>💡 <b>${esc(n.name)}</b>: ${esc(n.reason.charAt(0).toLowerCase() + n.reason.slice(1))}. Add ${esc(ex.name)}?</div>
    <div class="banner-btns"><button data-act="tipAdd" data-id="${ex.id}">Add</button><button class="muted" data-act="tipDismiss" aria-label="Dismiss tip">✕</button></div>
  </div>`;
}

function deloadBanner() {
  if (inDeload()) {
    const until = new Date(state.settings.deloadUntil).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    return `<div class="banner info"><div>🧘 <b>Deload week</b> until ${until}. Suggestions are about 15% lighter.</div><button data-act="endDeload">End</button></div>`;
  }
  const dismissed = state.settings.deloadDismissed && Date.now() - new Date(state.settings.deloadDismissed).getTime() < 14 * DAY;
  const advice = !dismissed && deloadAdvice(state.workouts, exercise, bodyweightOn, Date.now(), formResets());
  if (!advice) return '';
  const names = advice.stalled.slice(0, 3).map(id => exercise(id).name).join(', ');
  return `<div class="banner deload"><div>📉 <b>${advice.stalled.length} lifts have stalled</b> (${esc(names)}). A lighter week often gets you moving again.</div>
    <div class="banner-btns"><button data-act="startDeload">Start deload</button><button class="muted" data-act="dismissDeload">Not now</button></div></div>`;
}

function weekStats() {
  const weeks = new Set(state.workouts.map(w => weekKey(new Date(w.date).getTime())));
  let streak = 0;
  let wk = weekKey(Date.now());
  if (!weeks.has(wk)) wk -= 7 * DAY;
  while (weeks.has(wk)) { streak++; wk = weekKey(wk - 3 * DAY); }
  const thisWeek = state.workouts.filter(w => weekKey(new Date(w.date).getTime()) === weekKey(Date.now())).length;
  return { thisWeek, streak };
}

function viewHistory() {
  if (ui.historyId) {
    const w = state.workouts.find(x => x.id === ui.historyId);
    if (!w) { ui.historyId = null; return viewHistory(); }
    return `
    <div class="top"><button class="back-link" data-act="histBack">‹ History</button>
      <div class="row" style="flex:none;gap:8px">
        <button class="btn" style="width:auto;min-height:36px" data-act="shareWorkout" data-id="${w.id}">Share</button>
        <button class="btn danger" style="width:auto;min-height:36px" data-act="deleteWorkout">Delete</button>
      </div></div>
    <h1 style="font-size:24px">${esc(dayType(w.dayType)?.name)}</h1>
    <div class="muted" style="margin:4px 0 14px">${fmtDate(w.date)} · ${dispW(workoutVolume(w)).toLocaleString()} ${wu()} volume</div>
    ${w.exercises.map((_, i) => exCard(w, w.id, i, false)).join('')}
    <p class="muted small">Edits save automatically and update future suggestions.</p>`;
  }
  if (!state.workouts.length) return `<div class="top"><h1>History</h1></div><div class="empty">No workouts yet. Your saved workouts show up here.</div>`;
  const list = [...state.workouts].sort((a, b) => b.date.localeCompare(a.date));
  let month = '';
  return `<div class="top"><h1>History</h1></div>` + list.map(w => {
    const m = new Date(w.date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const head = m !== month ? `<div class="section-title">${m}</div>` : '';
    month = m;
    const sets = w.exercises.reduce((n, e) => n + workingSets(e).length, 0);
    const dt = dayType(w.dayType);
    return `${head}<button class="card hist" style="--c:${dt?.color}" data-act="openWorkout" data-id="${w.id}">
      <span class="day-ico sm">${dt?.icon || ''}</span>
      <div class="hist-txt">
        <div class="top-line"><strong>${esc(dt?.name)}${w.templateName ? ` <span class="tpl-tag">${esc(w.templateName)}</span>` : ''}</strong><span class="muted small">${fmtDate(w.date)}</span></div>
        <div class="ex-names">${w.exercises.length} exercises · ${sets} sets · ${esc(w.exercises.map(e => exercise(e.exId).name).join(', '))}</div>
      </div>
    </button>`;
  }).join('');
}

function weekKey(t) {
  const d = new Date(startOfDay(t));
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

// Chart time ranges: [id, label, days, phrase]
const RANGES = [
  ['1m', '1M', 31, 'in 1 month'], ['3m', '3M', 92, 'in 3 months'], ['6m', '6M', 183, 'in 6 months'],
  ['1y', '1Y', 366, 'in 1 year'], ['5y', '5Y', 1827, 'in 5 years'], ['all', 'All', Infinity, 'all time'],
];
const rangeOf = key => RANGES.find(r => r[0] === (ui.ranges[key] || 'all'));

function inRange(points, key) {
  const since = Date.now() - rangeOf(key)[2] * DAY;
  return points.filter(p => p.x >= since);
}

function rangeChips(key) {
  const cur = rangeOf(key)[0];
  return `<div class="range">${RANGES.map(([v, l]) => `<button data-act="range" data-k="${key}" data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}

// Chart for a filtered range, or a hint when there isn't enough data.
function rangedChart(points, total, opts, emptyMsg) {
  if (points.length > 1) return lineChart(points, opts);
  const msg = total > 1 ? 'Not enough entries in this range. Try a longer one.' : emptyMsg;
  return `<div class="empty" style="padding:24px">${msg}</div>`;
}

function subTabs(act, current, items) {
  return `<div class="seg subtabs">${items.map(([v, l]) => `<button data-act="${act}" data-v="${v}" class="${current === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
}

function viewProgress() {
  const sub = ui.progressView || 'overview';
  const head = `<div class="top"><h1>Progress</h1></div>${subTabs('progressView', sub, [['overview', 'Overview'], ['lifts', 'Lifts'], ['awards', 'Awards']])}`;
  if (sub === 'awards') return head + progressAwards();
  if (!state.workouts.length) return head + `<div class="empty">Log a few workouts and your progress will appear here.</div>`;
  return head + (sub === 'lifts' ? progressLifts() : progressOverview());
}

function progressOverview() {
  const { thisWeek, streak } = weekStats();

  // Calendar: last 16 weeks, Monday-first columns
  const days = new Set(state.workouts.map(w => startOfDay(new Date(w.date).getTime())));
  const start = weekKey(Date.now()) - 15 * 7 * DAY;
  const today = startOfDay(Date.now());
  let cal = '';
  for (let i = 0; i < 16 * 7; i++) {
    const t = startOfDay(start + i * DAY + 3600000);
    cal += t > today ? '<i style="visibility:hidden"></i>' : `<i class="${days.has(t) ? 'on' : ''} ${t === today ? 'today' : ''}"></i>`;
  }

  // Monthly recap
  const off = ui.recapOffset || 0;
  const m = new Date();
  m.setDate(1);
  m.setMonth(m.getMonth() + off);
  const r = monthRecap(state.workouts, exercise, bodyweightOn, m.getFullYear(), m.getMonth());
  const volDelta = r.prevVolume ? Math.round(((r.volume - r.prevVolume) / r.prevVolume) * 100) : null;
  const fav = r.favorite && dayType(r.favorite);
  const recap = `
  <div class="card recap">
    <div class="recap-head">
      <button data-act="recapNav" data-d="-1" aria-label="Previous month">‹</button>
      <b>${m.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</b>
      <button data-act="recapNav" data-d="1" aria-label="Next month" ${off >= 0 ? 'disabled' : ''}>›</button>
    </div>
    ${r.workouts ? `
    <div class="recap-grid">
      <div><b>${r.workouts}</b><span>workouts</span></div>
      <div><b>${r.sets}</b><span>sets</span></div>
      <div><b>${fmtK(toDisplay(r.volume, U()))}</b><span>${wu()} moved${volDelta != null ? ` <em class="${volDelta >= 0 ? 'up' : 'down'}">${volDelta >= 0 ? '+' : ''}${volDelta}%</em>` : ''}</span></div>
      <div><b>${r.prSets}</b><span>PR sets</span></div>
    </div>
    ${r.improved ? `<div class="recap-line">📈 Most improved: <b>${esc(exercise(r.improved.exId).name)}</b> +${(r.improved.gain * 100).toFixed(1)}% <span class="muted">(${dispW(r.improved.from)} → ${dispW(r.improved.to)} ${wu()} e1RM)</span></div>` : ''}
    ${fav ? `<div class="recap-line">${fav.icon} Favorite split: <b>${esc(fav.name)}</b></div>` : ''}
    ${barelyTrained(m, r.workouts)}`
    : `<p class="muted small" style="margin:6px 0 0">No workouts this month.</p>`}
  </div>`;

  // Weekly set targets
  const sets = muscleSets(state.workouts, exercise, new Date(Date.now() - 7 * DAY).toISOString());
  const target = state.settings.weeklyTarget;
  const behind = Object.entries(MUSCLES).filter(([k]) => (sets[k] || 0) < target / 2).map(([, n]) => n);
  const neglect = neglectList();

  return `
  <div class="stats">
    <div class="stat"><b data-count="${thisWeek}">${thisWeek}</b><span>this week</span></div>
    <div class="stat"><b data-count="${streak}">${streak}</b><span>week streak</span></div>
    <div class="stat"><b data-count="${state.workouts.length}">${state.workouts.length}</b><span>workouts</span></div>
  </div>
  <div class="card"><div class="cal">${cal}</div></div>

  <div class="section-title">Monthly recap</div>
  ${recap}

  ${neglect.length ? `<div class="section-title">Needs attention</div>${attentionHtml(neglect.slice(0, 5))}` : ''}

  <div class="section-title">Weekly sets · last 7 days</div>
  <div class="card mm-card">
    ${muscleMap(sets)}
    <div class="tbars">${regionRows(sets, target, neglect)}</div>
    <p class="muted small" style="margin:10px 0 0">Tap a muscle to see its parts. Goal: ${target} sets per muscle a week (change in Settings).${behind.length ? ` Behind: ${behind.join(', ')}.` : ' Every muscle is on track 💪'}</p>
  </div>`;
}

// Recap line: tracked regions that got under one set's worth of work all month.
function barelyTrained(monthStart, workoutCount) {
  if (workoutCount < 4) return '';
  const start = new Date(monthStart.getFullYear(), monthStart.getMonth(), 1).toISOString();
  const end = new Date(monthStart.getFullYear(), monthStart.getMonth() + 1, 1).toISOString();
  const r = regionSets(state.workouts, exercise, start, end);
  const ignored = new Set(state.settings.ignoredRegions);
  const low = Object.keys(REGIONS).filter(x => !ignored.has(x) && (r[x] || 0) < 1).map(x => REGIONS[x].name);
  return low.length ? `<div class="recap-line">🔍 Barely trained: <b>${esc(low.slice(0, 3).join(', '))}</b>${low.length > 3 ? ` +${low.length - 3} more` : ''}</div>` : '';
}

// Muscle bars that open into their regions: effective sets this week vs the
// region's share of the target, and when it last got direct work.
function regionRows(sets, target, neglect) {
  const weekAgo = new Date(Date.now() - 7 * DAY).toISOString();
  const rSets = regionSets(state.workouts, exercise, weekAgo);
  const rTargets = regionTargets(target);
  const last = regionLastDirect(state.workouts, exercise);
  const flagged = new Set(neglect.map(n => n.region));
  const ignored = new Set(state.settings.ignoredRegions);
  const fmt1 = v => String(Math.round(v * 10) / 10);
  return Object.entries(MUSCLES).map(([m, name]) => {
    const n = sets[m] || 0;
    const rs = regionsOf(m).filter(r => !ignored.has(r));
    const flag = rs.some(r => flagged.has(r));
    return `<details class="mrow">
      <summary class="tbar ${n >= target ? 'hit' : n === 0 ? 'zero' : ''}"><span>${name}${flag ? '<em class="flag-dot">!</em>' : ''}</span><div><i style="width:${Math.min(1, n / target) * 100}%"></i></div><b>${n}/${target}</b></summary>
      <div class="rbars">${rs.map(r => {
        const v = rSets[r] || 0;
        const t = rTargets[r];
        const d = last[r] ? Math.floor((Date.now() - last[r]) / DAY) : null;
        const when = d == null ? 'No direct work yet' : d === 0 ? 'Direct work today' : `Last direct work ${d} day${d > 1 ? 's' : ''} ago`;
        return `<div class="rbar ${flagged.has(r) ? 'flag' : ''}"><span>${REGIONS[r].name}</span><div><i style="width:${Math.min(1, v / t) * 100}%"></i></div><b>${fmt1(v)}/${Math.round(t)}</b><small>${when}</small></div>`;
      }).join('') || '<p class="muted small">All parts of this muscle are hidden (Settings → Tracked areas).</p>'}</div>
    </details>`;
  }).join('');
}

function progressLifts() {
  // Exercises with history, most recent first
  const seen = new Map();
  const byDate = [...state.workouts].sort((a, b) => b.date.localeCompare(a.date));
  for (const w of byDate) for (const e of w.exercises) if (!seen.has(e.exId)) seen.set(e.exId, w.date);
  const exIds = [...seen.keys()];
  if (!ui.progressEx || !seen.has(ui.progressEx)) ui.progressEx = exIds[0];
  const ex = exercise(ui.progressEx);
  const hist = historyFor(ui.progressEx, { all: true }).filter(h => workingSets(h).length);
  const reset = resetOf(ui.progressEx);
  const resetT = reset ? new Date(reset.at).getTime() : null;
  const metricFn = {
    e1rm: h => sessionE1RM(h, ex, bodyweightOn(h.date)),
    top: h => Math.max(...workingSets(h).map(s => loadOf(ex, s.weight, h.date))),
    volume: h => sessionVolume(ex, workingSets(h), h.date),
  }[ui.progressMetric];
  // Holds chart the longest hold in seconds (no unit conversion).
  const timedLift = isTimed(ex);
  ui.chartUnit = timedLift ? 's' : null;
  const allPoints = hist.map(h => ({ x: new Date(h.date).getTime(), y: timedLift ? sessionE1RM(h, ex, 0) : toDisplay(metricFn(h), U()), info: setsSummary(ex, h.sets) })).filter(p => p.y > 0);
  // Flag PRs over the full history so a short range doesn't invent new "bests".
  // After a form reset, PRs count from the reset (clean-form bests).
  let best = -Infinity;
  allPoints.forEach((p, i) => {
    if (resetT && p.x >= resetT && best !== -Infinity && (allPoints[i - 1]?.x ?? 0) < resetT) best = -Infinity;
    p.pr = best !== -Infinity && p.y > best + 0.01; best = Math.max(best, p.y);
  });
  const points = inRange(allPoints, 'lift');
  const cleanPts = resetT ? points.filter(p => p.x >= resetT) : points;
  const cleanLast = resetT ? allPoints.filter(p => p.x >= resetT).at(-1) : null;
  const oldTop = resetT ? Math.max(0, ...allPoints.filter(p => p.x < resetT).map(p => p.y)) : 0;
  const resetHtml = reset ? `<div class="chart-info">Form reset ${relDays(reset.at)}${cleanLast && oldTop && ui.progressMetric !== 'volume' ? `: clean form is at <b>${Math.round((cleanLast.y / oldTop) * 100)}%</b> of your old best` : ': log a clean session to start the new line'}. <button class="link-btn" data-act="undoFormReset" data-id="${ui.progressEx}">Undo reset</button></div>` : '';
  ui.chartPoints = points;
  const lastY = allPoints.at(-1)?.y ?? 0;
  // Change over the range, from the reset on when there is one (the planned drop isn't a loss).
  const firstY = cleanPts[0]?.y ?? 0;
  const delta = firstY && cleanPts.length > 1 ? ((cleanPts.at(-1).y - firstY) / firstY) * 100 : 0;
  const metricName = timedLift ? 'Longest hold' : { e1rm: 'Est. 1-rep max', top: 'Top set weight', volume: 'Session volume' }[ui.progressMetric];

  // PRs
  const prs = exIds.map(id => {
    const x = exercise(id);
    const hs = historyFor(id).filter(h => workingSets(h).length);
    const best = Math.max(0, ...hs.map(h => sessionE1RM(h, x, bodyweightOn(h.date))));
    let heavy = null;
    for (const h of hs) for (const s of workingSets(h)) if (!heavy || s.weight > heavy.weight || (s.weight === heavy.weight && s.reps > heavy.reps)) heavy = s;
    return { x, best, heavy };
  }).filter(p => p.heavy);

  // Strength levels
  const std = state.settings.standards;
  const bw = bodyweightOn();
  const levels = strengthLevels(state.workouts, exercise, bw, std, formResets());
  const strength = !std
    ? `<p class="muted small" style="margin-top:0">Compare your lifts to common strength standards. Pick a set:</p>
       <div class="chips"><button data-act="setStandards" data-v="male">Men's standards</button><button data-act="setStandards" data-v="female">Women's standards</button></div>`
    : !bw
      ? `<p class="muted small" style="margin:0">Log your bodyweight in the Health tab to see strength levels.</p>`
      : levels.length
        ? levels.map(l => `
          <div class="lvl">
            <div class="lvl-top"><b>${esc(l.name)}</b><span class="lvl-badge l${l.levelIdx}">${l.level}</span></div>
            <div class="lvl-bar"><i style="width:${l.pct * 100}%"></i></div>
            <div class="muted small">${dispW(l.e1rm)} ${wu()} e1RM · ${l.ratio.toFixed(2)}× bodyweight${l.next ? ` · ${dispW(l.next.lb)} ${wu()} to ${l.next.level}` : ' · top level!'}</div>
          </div>`).join('') + `<p class="muted small" style="margin:8px 0 0">Rough guide only. Change standards in Settings.</p>`
        : `<p class="muted small" style="margin:0">Log bench press, back squat, deadlift or overhead press to see where you stand.</p>`;

  return `
  <select class="ex-select" data-field="progressEx">
    ${exIds.map(id => `<option value="${id}" ${id === ui.progressEx ? 'selected' : ''}>${esc(exercise(id).name)}</option>`).join('')}
  </select>
  <button class="move-link" data-act="${exercise(ui.progressEx).custom ? 'matchSheet' : 'moveSheet'}" data-id="${ui.progressEx}">${exercise(ui.progressEx).custom ? '🔗 Match to a library exercise' : '↔️ Logged under the wrong exercise? Move history'}</button>
  <div class="seg" style="margin-bottom:10px">
    ${[['e1rm', 'Strength'], ['top', 'Top set'], ['volume', 'Volume']].map(([v, l]) => `<button data-act="metric" data-v="${v}" class="${ui.progressMetric === v ? 'on' : ''}">${l}</button>`).join('')}
  </div>
  <div class="chart-wrap">
    <div class="chart-head"><div><div class="muted small">${metricName}</div><b>${Math.round(lastY).toLocaleString()} ${timedLift ? 's' : wu()}</b></div>
      ${cleanPts.length > 1 ? `<span class="delta ${delta >= 0 ? 'up' : 'down'}">${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta).toFixed(1)}% ${resetT && points[0]?.x < resetT ? 'since reset' : rangeOf('lift')[3]}</span>` : ''}</div>
    ${allPoints.length > 1 ? rangeChips('lift') : ''}
    ${rangedChart(points, allPoints.length, { prs: ui.progressMetric !== 'volume', trend: !resetT || cleanPts.length >= 3, splitAt: resetT }, 'Log this lift again to see a trend.')}
    ${resetHtml}
    ${points.length > 1 ? `<div class="chart-info" id="chartInfo">Tap a point to see that session. ★ = new best${points.length >= 3 ? ' · dotted line = trend' : ''}</div>` : ''}
  </div>

  <div class="section-title">Strength level</div>
  <div class="card">${strength}</div>

  <div class="section-title">Fatigue profile</div>
  <div class="card">${fatigueProfile()}</div>

  <div class="section-title">Personal records</div>
  <div class="card pr-list">
    ${prs.map(p => `<div class="pr"><span>${esc(p.x.name)}</span><span class="muted">${isTimed(p.x) ? `longest hold <b>${Math.round(p.best)}s</b>` : `${esc(weightLabel(p.x, p.heavy.weight))} × ${p.heavy.reps}${p.best ? ` · <b>${dispW(p.best)}</b> e1RM` : ''}`}</span></div>`).join('')}
  </div>`;
}

// What the app has learned about how fast this lifter tires within a workout.
function fatigueProfile() {
  const p = personalRate();
  // Drop after a big block of related work (about 16 sets of helper-muscle work).
  const drop = r => Math.round((1 - fatigueFactor(10, r)) * 100);
  const yours = drop(p.rate);
  const avg = drop(DEFAULT_FATIGUE_RATE);
  if (!p.lifts) {
    return `<p class="muted small" style="margin:0">Still learning. Do lifts at different points in your workouts (early one day, later another) and the app works out how fast you tire. Until then it assumes an average rate (about −${avg}% after a big block of related sets).</p>`;
  }
  const ratio = p.rate / DEFAULT_FATIGUE_RATE;
  const label = ratio < 0.8 ? 'You hold strength well when tired 💪' : ratio > 1.2 ? 'You tire faster than average' : 'About average';
  return `
    <div class="lvl-top"><b>${label}</b><span class="lvl-badge l3">−${yours}%</span></div>
    <div class="fp-bars">
      <div><span>You</span><div><i style="width:${Math.min(100, yours * 3)}%"></i></div><b>−${yours}%</b></div>
      <div class="avg"><span>Average</span><div><i style="width:${Math.min(100, avg * 3)}%"></i></div><b>−${avg}%</b></div>
    </div>
    <p class="muted small" style="margin:8px 0 0">Strength lost after a big block of related sets. Learned from ${p.lifts} lift${p.lifts > 1 ? 's' : ''} (${p.sessions} sessions). New lifts start from your number.</p>`;
}

function progressAwards() {
  const list = achievements(state.workouts, exercise, bodyweightOn, U());
  const earned = list.filter(a => a.earned);
  const shortDate = iso => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  const tile = a => `
    <div class="award ${a.earned ? 'on' : ''}">
      <div class="aw-ico">${a.icon}</div>
      <b>${esc(a.name)}</b>
      <small>${esc(a.desc)}</small>
      ${a.earned
        ? `<small class="aw-date">${state.achievements[a.id] ? shortDate(state.achievements[a.id]) : 'Unlocked'}</small>`
        : `<div class="aw-bar"><i style="width:${a.progress * 100}%"></i></div>`}
    </div>`;
  // Unlocked first, then closest to unlocking.
  const sorted = [...earned, ...list.filter(a => !a.earned).sort((a, b) => b.progress - a.progress)];
  return `
  <div class="awards-head"><b data-count="${earned.length}">${earned.length}</b><span>of ${list.length} achievements unlocked</span></div>
  <div class="awards">${sorted.map(tile).join('')}</div>`;
}

const MEASURES = {
  waist: ['Waist', 'in'], chest: ['Chest', 'in'], arms: ['Arms', 'in'], thighs: ['Thighs', 'in'],
  hips: ['Hips', 'in'], neck: ['Neck', 'in'], calves: ['Calves', 'in'], bodyfat: ['Body fat', '%'],
};

function viewHealth() {
  const sub = ui.healthView || 'weight';
  const head = `<div class="top"><h1>Health</h1></div>${subTabs('healthView', sub, [['weight', 'Weight'], ['body', 'Body'], ['photos', 'Photos']])}`;
  if (sub === 'body') return head + healthBody();
  if (sub === 'photos') return head + healthPhotos();
  return head + healthWeight();
}

function healthWeight() {
  const entries = [...state.bodyweight].sort((a, b) => a.date.localeCompare(b.date));
  const allPoints = entries.map(b => ({ x: new Date(b.date + 'T12:00:00').getTime(), y: toDisplay(b.lb, U()), info: '' }));
  const points = inRange(allPoints, 'bw');
  const cur = entries.at(-1);
  const change = points.length > 1 ? points.at(-1).y - points[0].y : null;
  return `
  <div class="card">
    <div class="row" style="align-items:flex-end">
      <label class="field" style="margin:0"><span>Bodyweight (${wu()})</span><input id="bwInput" inputmode="decimal" placeholder="${cur ? fmtW(cur.lb) : isKg(U()) ? 'e.g. 80' : 'e.g. 180'}"></label>
      <label class="field" style="margin:0"><span>Date</span><input id="bwDate" type="date" value="${todayStr()}" max="${todayStr()}"></label>
    </div>
    <button class="btn primary" style="margin-top:12px" data-act="saveBW">Save weight</button>
  </div>
  ${cur ? `
  <div class="chart-wrap">
    <div class="chart-head"><div><div class="muted small">Bodyweight</div><b>${fmtW(cur.lb)} ${wu()}</b></div>
      ${change != null ? `<span class="delta muted">${change >= 0 ? '+' : ''}${fmtNum(change)} ${wu()} ${rangeOf('bw')[3]}</span>` : ''}</div>
    ${allPoints.length > 1 ? rangeChips('bw') : ''}
    ${rangedChart(points, allPoints.length, { trend: points.length >= 3 }, 'Log again on another day to see a trend.')}
  </div>` : `<p class="muted small">Your bodyweight is also used for strength levels and for pull-ups, dips and other bodyweight lifts.</p>`}
  <div class="card import-card">
    <span class="imp-ico">❤️</span>
    <div><b>Import from Apple Health</b><p class="muted small">Bring in your past bodyweight, body fat and waist readings.</p></div>
    <button class="btn" style="width:auto" data-act="healthImportSheet">Import</button>
  </div>
  ${cur ? `
  <div class="section-title">Entries</div>
  <div class="card">
    ${[...entries].reverse().slice(0, 60).map(b => `<div class="set-line"><span>${new Date(b.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
      <span>${fmtW(b.lb)} ${wu()} <button class="muted" style="margin-left:12px" data-act="delBW" data-id="${b.id}" aria-label="Delete entry">✕</button></span></div>`).join('')}
  </div>` : ''}`;
}

function healthBody() {
  const byKind = {};
  for (const m of [...state.measurements].sort((a, b) => a.date.localeCompare(b.date))) (byKind[m.kind] ||= []).push(m);
  const kinds = Object.keys(MEASURES).filter(k => byKind[k]);
  if (!ui.measureKind || !byKind[ui.measureKind]) ui.measureKind = kinds[0];
  const sel = byKind[ui.measureKind] || [];
  const [selName] = MEASURES[ui.measureKind] || [];
  const selUnit = measureUnit(ui.measureKind);
  const allPoints = sel.map(m => ({ x: new Date(m.date + 'T12:00:00').getTime(), y: ui.measureKind === 'bodyfat' ? m.value : toLength(m.value, U()), info: '' }));
  const points = inRange(allPoints, 'measure');
  const mChange = points.length > 1 ? points.at(-1).y - points[0].y : null;
  return `
  <div class="card">
    <div class="row" style="align-items:flex-end">
      <label class="field" style="margin:0"><span>Measurement</span>
        <select id="mKind">${Object.entries(MEASURES).map(([k, [n]]) => `<option value="${k}" ${k === ui.measureKind ? 'selected' : ''}>${n} (${measureUnit(k)})</option>`).join('')}</select></label>
      <label class="field" style="margin:0"><span>Value</span><input id="mValue" inputmode="decimal" placeholder="e.g. 32.5"></label>
    </div>
    <label class="field" style="margin:12px 0 0"><span>Date</span><input id="mDate" type="date" value="${todayStr()}" max="${todayStr()}"></label>
    <button class="btn primary" style="margin-top:12px" data-act="saveMeasure">Save measurement</button>
  </div>
  ${kinds.length ? `
  <div class="measure-grid">
    ${kinds.map(k => {
      const list = byKind[k];
      const [n] = MEASURES[k];
      const u = measureUnit(k);
      const d = list.length > 1 ? list.at(-1).value - list[0].value : null;
      return `<button class="measure ${k === ui.measureKind ? 'on' : ''}" data-act="measureKind" data-v="${k}">
        <span>${n}</span><b>${fmtM(list.at(-1).value, k)}<small>${u}</small></b>
        ${d != null ? `<em>${d >= 0 ? '+' : ''}${fmtM(d, k)} ${u}</em>` : '<em>&nbsp;</em>'}</button>`;
    }).join('')}
  </div>
  <div class="chart-wrap">
    <div class="chart-head"><div><div class="muted small">${selName}</div><b>${fmtM(sel.at(-1).value, ui.measureKind)} ${selUnit}</b></div>
      ${mChange != null ? `<span class="delta muted">${mChange >= 0 ? '+' : ''}${fmtM(mChange, ui.measureKind)} ${selUnit} ${rangeOf('measure')[3]}</span>` : ''}</div>
    ${allPoints.length > 1 ? rangeChips('measure') : ''}
    ${rangedChart(points, allPoints.length, { trend: points.length >= 3 }, `Log ${selName.toLowerCase()} again to see a trend.`)}
  </div>
  <div class="card">
    ${[...sel].reverse().map(m => `<div class="set-line"><span>${new Date(m.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</span>
      <span>${fmtM(m.value, ui.measureKind)} ${selUnit} <button class="muted" style="margin-left:12px" data-act="delMeasure" data-id="${m.id}" aria-label="Delete entry">✕</button></span></div>`).join('')}
  </div>` : `<p class="muted small">Track waist, arms, chest and more. Measure at the same time of day for the clearest trend.</p>`}`;
}

function healthPhotos() {
  return `
  <div class="card">
    <div class="row" style="align-items:flex-end">
      <label class="field" style="margin:0"><span>Photo date</span><input id="photoDate" type="date" value="${todayStr()}" max="${todayStr()}"></label>
      <label class="btn primary">📷 Add photo<input type="file" id="photoInput" accept="image/*" hidden></label>
    </div>
    <p class="muted small" style="margin:10px 0 0">Photos stay on this phone only and aren't part of backups. Tap one to view, then Compare to see two side by side.</p>
  </div>
  ${ui.compareFrom ? `<div class="banner info"><div>Tap another photo to compare.</div><button data-act="cancelCompare">Cancel</button></div>` : ''}
  <div id="photoGrid" class="photo-grid"><div class="muted small">Loading…</div></div>`;
}

// Photos come from IndexedDB, so the grid fills in after render.
let photoUrls = [];
async function loadPhotoGrid() {
  const grid = $('#photoGrid');
  if (!grid) return;
  photoUrls.forEach(u => URL.revokeObjectURL(u));
  photoUrls = [];
  let list = [];
  try { list = await listPhotos(); } catch { grid.innerHTML = '<div class="muted small">Photos aren’t available in this browser.</div>'; return; }
  if (!list.length) { grid.innerHTML = '<div class="empty">No photos yet. Take one every few weeks in the same spot and lighting.</div>'; return; }
  const items = await Promise.all(list.map(async p => {
    const blob = await photoBlob(p.id);
    const url = URL.createObjectURL(blob);
    photoUrls.push(url);
    return `<button class="ph ${ui.compareFrom?.id === p.id ? 'sel' : ''}" data-act="openPhoto" data-id="${p.id}" data-date="${p.date}"><img src="${url}" alt=""><span>${new Date(p.date + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></button>`;
  }));
  if ($('#photoGrid') === grid) grid.innerHTML = items.join('');
}

function renderTabs() {
  const tabs = [['workout', 'Workout'], ['plan', 'Plan'], ['history', 'History'], ['progress', 'Progress'], ['health', 'Health']];
  $('#tabs').innerHTML = tabs.map(([id, l]) => `<button data-act="tab" data-tab="${id}" class="${ui.tab === id ? 'on' : ''}">${ICON[id]}${l}</button>`).join('');
}

// animate: play the entrance animation (tab switches, starting/finishing).
function render(animate = false) {
  // Mid-drag the cards must stay put: render once the card is dropped.
  if (isDragging()) { setTimeout(() => render(animate), 250); return; }
  const views = { workout: viewWorkout, plan: viewPlan, history: viewHistory, progress: viewProgress, health: viewHealth };
  const view = $('#view');
  rateCache = null; // history edits can change what's been learned
  learnedRests();
  keepPlanCurrent();
  view.innerHTML = views[ui.tab]();
  if (animate) {
    const items = view.querySelectorAll(':scope > *, .active > *, .days > *');
    items.forEach((n, i) => n.style.setProperty('--i', Math.min(i, 12)));
    view.classList.remove('enter');
    void view.offsetWidth;
    view.classList.add('enter');
    countUp(view);
  }
  // Plan tab: the day list opens at today.
  const sc = ui.tab === 'plan' && $('#planScroll');
  const todayRow = sc && sc.querySelector('.plan-day.today');
  if (todayRow) sc.scrollTop = todayRow.offsetTop - sc.querySelector('.plan-day').offsetTop;
  renderTabs();
  if (ui.focus && state.activeWorkout) focusRender(); else closeFocusLayer();
  renderSheet();
  tick();
  if (ui.tab === 'health' && ui.healthView === 'photos') loadPhotoGrid();
}

// ---------- Weekly plan ----------
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LEVEL_INFO = {
  beginner: ['Beginner', 'Under a year of steady lifting'],
  intermediate: ['Intermediate', '1–3 years of steady lifting'],
  advanced: ['Advanced', '3+ years, progress comes slowly. Plans aim for the most growth: up to 30 sets a muscle a week when your time allows'],
};
const GOAL_INFO = {
  muscle: ['Build muscle', '6–12 reps on everything'],
  strength: ['Get stronger', 'Main lifts 3–6 reps, the rest 6–12'],
};
const blocked = () => blockedLifts(state.settings, state.plan);
const usable = () => { const b = new Set(blocked()); return allExercises().filter(e => !b.has(e.id)); };
const pace = () => paceFromHistory(state.workouts, state.settings.defaultRest);
// Rest learned per lift from your set times (rest.js), recomputed when history changes.
let restCache = { key: null, map: {} };
function learnedRests() {
  const ws = state.workouts, last = ws.at(-1);
  const key = `${ws.length}:${last?.id}:${last?.finishedAt}:${ws.reduce((n, w) => n + w.exercises.length, 0)}`;
  if (restCache.key !== key) { restCache = { key, map: learnRests(ws, exercise) }; setLearnedRests(restCache.map); }
  return restCache.map;
}
const restSecsMap = () => Object.fromEntries(Object.entries(learnedRests()).map(([id, r]) => [id, r.rest]));
// How your real workout times compare with the per-lift timing (set length from
// reps, learned or rule rests, warm-ups, changes): the median over your last 6
// finished workouts, kept within 0.75-1.5. null until there's one to measure.
function timeScale() {
  const rests = restSecsMap();
  const r = state.workouts.filter(w => w.finishedAt).slice(-6).map(w => {
    const n = w.exercises.reduce((s, e) => s + workingSets(e).length, 0);
    const model = modelSeconds(w, exercise, { rests, restSec: state.settings.defaultRest });
    const real = (new Date(w.finishedAt) - new Date(w.date)) / 1000;
    return n >= 6 && model > 0 && real > 0 ? real / model : null;
  }).filter(x => x && x > 0.4 && x < 3).sort((a, b) => a - b);
  return r.length ? Math.min(1.5, Math.max(0.75, r[Math.floor(r.length / 2)])) : null;
}
const clock = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
// What plans and suggestions may pick: common versions plus anything you've used or starred.
const pool = () => planPool(usable(), { usage: usageCounts(), stars: stars() });
// Equipment setups for "Build today's workout". Weekly plans always use the full gym.
const gearSetups = () => [FULL_GYM, ...(state.settings.gearSetups || [])];
const currentSetup = () => gearSetups().find(x => x.id === state.settings.gearLast) || FULL_GYM;
const gearOf = g => (isFullGym(g.gear) && !g.maxDb ? null : { name: g.name, gear: g.gear, maxDb: g.maxDb || null });
const gearSummary = g => `${GEAR.filter(([k]) => g.gear.includes(k)).map(([, l]) => l).join(', ') || 'Bodyweight only'}${g.maxDb ? ` · dumbbells up to ${fmtW(toDisplay(g.maxDb, U()))} ${wu()}` : ''}`;
// The active workout's equipment, if it was built for a smaller gym.
const workoutGear = () => state.activeWorkout?.gear || null;
const fitsWorkout = (ex, all) => all || !workoutGear() || fitsGear(ex, workoutGear().gear);
const tplGear = t => (t.gear ? { gear: t.gear } : {});
// What the builder may pick with this equipment: the usual pool, topped up with
// every fitting lift for muscles that would be left with fewer than 3 options.
function gearPool(gear) {
  const p = pool();
  if (!gear) return p;
  const fit = usable().filter(e => fitsGear(e, gear.gear));
  const list = planPool(fit, { usage: usageCounts(), stars: stars() }).exercises;
  const ids = new Set(list.map(e => e.id));
  for (const m of Object.keys(MUSCLES)) {
    if (list.filter(e => e.muscle === m).length >= 3) continue;
    for (const e of fit) if (e.muscle === m && !e.custom && !ids.has(e.id)) { list.push(e); ids.add(e.id); }
  }
  return { exercises: list, usage: p.usage };
}
// deload / deloadNext: a deload week covers this week / next week, so the plan plans fewer sets.
const planCtx = () => {
  const p = pool();
  const until = state.settings.deloadUntil ? new Date(state.settings.deloadUntil).getTime() : 0;
  const nextMon = planWeekKey(Date.now()) + 7 * DAY + 12 * 3600000;
  // A deload that touched last week: its low volume isn't a shortfall to make up.
  const lastMon = planWeekKey(Date.now()) - 7 * DAY;
  return { exercises: p.exercises, lookup: exercise, blocked: blocked(), usage: p.usage, deload: inDeload(), perLift: true, rests: restSecsMap(), timeScale: timeScale(), supersets: state.settings.supersets !== false, maxSets: maxSetsPref() || 4, repRange: state.settings.repRange || null, deloadNext: until > nextMon, deloadPrev: until > lastMon && until - 7 * DAY < planWeekKey(Date.now()) };
};
const todayIdx = () => (new Date().getDay() + 6) % 7;

// Ended pauses, long breaks, spent edits. Saves only when something changed.
function keepPlanCurrent() {
  if (!state.plan) return;
  const r = maintainPlan(state.plan, state.workouts, Date.now(), exercise);
  if (!r.changed) return;
  state.plan = r.plan;
  save();
  if (r.events.includes('eased')) setTimeout(() => toast('Welcome back — this week is a little lighter'), 300);
  else if (r.events.includes('resumed')) setTimeout(() => toast('Plan resumed'), 300);
}

const planWeekNow = () => (state.plan ? currentWeek(state.plan, state.workouts, exercise, Date.now(), pace(), planCtx()) : null);
const planDayBySeq = (week, seq) => week?.days.find(d => d.kind === 'train' && d.session.seq === seq) || null;
// This week plus a projection up to 6 days past today.
const planUpcoming = () => upcomingDays(state.plan, state.workouts, exercise, Date.now(), pace(), planCtx());
const sessionMuscles = s => [...new Set(s.items.map(i => i.muscle))].map(m => MUSCLES[m]).join(' · ');

// Home: today's planned workout leads.
function todayPlanHtml(week) {
  const plan = state.plan;
  if (isPaused(plan)) {
    return `<div class="pick-card rest"><span class="day-ico">⏸️</span><div class="pick-txt"><small>Plan paused</small><b>Until ${fmtDate(plan.pausedUntil)}</b><span>Train whenever you like, nothing is scheduled.</span></div></div>`;
  }
  const today = todayOf(week);
  if (today.kind === 'train') {
    const s = today.session;
    const dt = PLAN_DAYS[s.type];
    return `<button class="pick-card" style="--c:${dt.color}" data-act="planStart" data-seq="${s.seq}">
      <span class="day-ico">${dt.icon}</span>
      <div class="pick-txt"><small>Today's plan</small><b>${esc(s.name)}</b><span>${s.items.length} exercises · ≈ ${s.estMinutes} min · ${esc(sessionMuscles(s))}</span></div>
      <span class="go">${ICON.arrow}</span></button>`;
  }
  const next = nextTraining(week) || planUpcoming().days.find(d => d.week === 1 && d.kind === 'train');
  const nextTxt = next ? `Next: ${esc(next.session.name)} on ${next.week ? 'next ' : ''}${WEEKDAYS[next.weekday]}.` : 'Next week starts Monday.';
  const head = today.kind === 'done' ? ['✅', 'Done for today', 'Nice work. ' + nextTxt]
    : today.kind === 'activity' ? ['🏃', esc(today.activity.name), nextTxt]
      : ['😴', 'Rest day', nextTxt];
  return `<div class="pick-card rest"><span class="day-ico">${head[0]}</span><div class="pick-txt"><small>Today</small><b>${head[1]}</b><span>${head[2]}</span></div>
    ${next && !next.week && today.kind !== 'done' ? `<button class="mini-btn" data-act="planStart" data-seq="${next.session.seq}">Do it today</button>` : ''}</div>`;
}

function reviewCardHtml() {
  if (!state.plan || !reviewDue(state.plan)) return '';
  return `<div class="card review-card"><div><b>🏁 Block ${state.plan.blockNo || 1} complete</b>
    <small>See how each muscle progressed and approve next block's changes.</small></div>
    <div class="banner-btns"><button data-act="reviewSheet">Review</button></div></div>`;
}

function planIntroHtml(compact) {
  if (compact) {
    return `<button class="pick-card plan-cta" data-act="planSetup">
      <span class="day-ico">🗓️</span>
      <div class="pick-txt"><small>New</small><b>Get a weekly plan</b><span>Pick your days, it plans every session and adapts as you go.</span></div>
      <span class="go">${ICON.arrow}</span></button>`;
  }
  return `<div class="card plan-intro">
    <div class="big-ico">🗓️</div>
    <h3>A plan that adapts to you</h3>
    <p class="muted">Tell it which days you train and for how long. It picks a split, spreads each muscle's weekly sets across your days, keeps your main lifts steady for a 4–6 week block, and adjusts volume per muscle from how you actually progress.</p>
    <div class="stack"><button class="btn primary" data-act="planSetup">Set up my plan</button>
    <button class="btn ghost" data-act="whySheet">Why this works</button></div>
  </div>`;
}

function viewPlan() {
  const plan = state.plan;
  if (!plan) {
    return `<div class="top"><div><div class="eyebrow">Weekly plan</div><h1>Your plan</h1></div>
      <button class="icon-btn" data-act="settings" aria-label="Settings">${ICON.gear}</button></div>${planIntroHtml(false)}`;
  }
  const split = splitById(plan.splitId);
  const up = planUpcoming();
  const week = up.thisWeek;
  const paused = isPaused(plan);
  const bw = Math.min(blockWeek(plan) + 1, plan.blockWeeks || 5);
  const tIdx = todayIdx();
  const rows = up.days.map((d, i) => {
    const date = new Date(d.date + 'T12:00:00');
    const when = `<div class="pd-date"><b>${WEEKDAYS[d.weekday]}</b><small>${date.getDate()}</small></div>`;
    const act = d.activity && d.kind !== 'activity' ? ` · ${esc(d.activity.name)}` : '';
    let body, attrs = '', color = '#8b93a1';
    if (d.kind === 'train') {
      const s = d.session;
      color = PLAN_DAYS[s.type].color;
      body = `<b>${esc(s.name)}</b><small>${s.items.length} exercises · ≈ ${s.estMinutes} min${act}</small>`;
      attrs = `data-act="planSession" data-seq="${s.seq}"`;
    } else if (d.kind === 'done') {
      const w = state.workouts.find(x => x.id === d.workoutId);
      const name = w?.templateName || (w && dayType(w.dayType).name) || 'Workout';
      color = d.session ? PLAN_DAYS[d.session.type].color : dayType(w?.dayType).color;
      body = `<b>✓ ${esc(name)}</b><small>Done${act}</small>`;
      attrs = `data-act="openWorkoutFromPlan" data-id="${d.workoutId}"`;
    } else if (d.kind === 'missed') {
      body = `<b>Missed</b><small>Its session moves to your next day${act}</small>`;
    } else if (d.kind === 'activity') {
      body = `<b>${esc(d.activity.name)}</b><small>${d.activity.legs ? 'Hard on legs' : 'Other activity'}</small>`;
    } else if (d.kind === 'before') {
      body = `<b>—</b><small>${plan.activeFrom ? 'Plan was paused' : 'Before your plan started'}</small>`;
    } else if (d.kind === 'paused') {
      body = `<b>Paused</b><small>&nbsp;</small>`;
    } else {
      body = `<b>Rest</b><small>${act ? act.slice(3) : 'Recover'}</small>`;
    }
    const tag = attrs ? 'button' : 'div';
    const divider = d.week === 1 && up.days[i - 1]?.week === 0 ? `<div class="pd-divider">Next week · planned ahead</div>` : '';
    const isToday = d.week === 0 && d.weekday === tIdx;
    return `${divider}<${tag} class="plan-day ${d.kind} ${isToday ? 'today' : ''} ${d.week ? 'ahead' : ''}" style="--c:${color}" ${attrs}>${when}<div class="pd-body">${body}</div>${attrs ? `<span class="pd-go">›</span>` : ''}</${tag}>`;
  }).join('');
  // Weekly sets per muscle: planned target vs done so far.
  // This calendar week: done so far (any workout) + still planned, vs the usual goal.
  const wv = weekVolume(week, state.workouts, exercise);
  const pct = (v, g) => Math.min(100, (v / g) * 100);
  const vol = Object.entries(wv).filter(([, v]) => v.goal > 0)
    .map(([m, v]) => `<div class="vol-row"><span>${MUSCLES[m]}</span>
      <div class="vol-bar"><i style="width:${pct(v.done, v.goal)}%"></i><i class="planned" style="width:${Math.max(0, Math.min(100 - pct(v.done, v.goal), pct(v.planned, v.goal)))}%"></i></div>
      <small>${v.done + v.planned}/${v.goal}</small><em>${v.done} done · ${v.planned} planned${v.usual ? ` · usual goal ${v.usual}` : ''}</em></div>`).join('');
  // Why the goal is what it is: the level's most, sized to session length.
  const sz = goalSizing(plan.profile, pace(), plan.splitId);
  const lvlName = { beginner: 'beginners', intermediate: 'intermediate lifters', advanced: 'advanced lifters' }[plan.profile.level] || 'your level';
  const sizing = sz.goal < sz.min
    ? `<p class="muted small">Your ${plan.profile.days.length} × ${plan.profile.minutes}-minute sessions hold about ${sz.goal} sets a week for each big muscle at your pace, so that's the goal: one you can reach. Research suggests ${sz.min}–${sz.max} for ${lvlName}; fewer sets still build muscle, just less per week. Sessions of about ${sz.minutesForMin} minutes, or more days, would reach ${sz.min}.</p>`
    : sz.goal < sz.max
    ? `<p class="muted small">Big muscles aim for ${sz.goal} sets a week. The most for ${lvlName} is ${sz.max}; ${sz.splitCap && sz.splitCap <= sz.goal ? `this split trains each muscle ${sz.freq} times a week, at most 10 sets a session, so ${sz.splitCap} is what it holds (Upper / Lower or Full Body on 6 days reaches ${sz.max}).` : `the goal is sized to what your ${plan.profile.minutes}-minute sessions hold at your pace (about ${Math.round(pace() / 6) / 10} min a set, with 90 s rests on isolation lifts).${sz.minutesForMax > plan.profile.minutes ? ` Sessions of about ${sz.minutesForMax} minutes would allow ${sz.max}.` : ''}`}</p>`
    : `<p class="muted small">Big muscles aim for ${sz.goal} sets a week, the most for ${lvlName}.</p>`;
  const partial = week.notes.some(n => /mid-week/.test(n));
  return `
  <div class="top"><div><div class="eyebrow">Block ${plan.blockNo || 1} · week ${bw} of ${plan.blockWeeks || 5}</div><h1 class="plan-title">${esc(split.name)}</h1></div>
    <button class="icon-btn" data-act="settings" aria-label="Settings">${ICON.gear}</button></div>
  ${paused ? `<div class="banner info"><div>⏸️ <b>Paused</b> until ${fmtDate(plan.pausedUntil)}.</div><button data-act="planResume">Resume</button></div>` : ''}
  ${reviewCardHtml()}
  ${tIdx ? `<p class="pd-hint">Today and the 6 days after it. Scroll up for earlier days.</p>` : ''}
  <div class="plan-week scroller" id="planScroll">${rows}</div>
  ${week.notes.length ? `<div class="plan-notes">${week.notes.map(n => `<p>ℹ️ ${esc(n)}</p>`).join('')}</div>` : ''}
  ${vol ? `<details class="card vol-card"><summary>Sets per muscle this week</summary>
    <p class="muted small">Mon–Sun. Solid = done in any workout, light = still planned, out of this week's goal.${partial ? ' Your plan started mid-week, so this week aims for the days left (each session its normal size, no cramming); next week aims for the usual goal.' : ''}</p>${sizing}${vol}
    <p class="muted small">Small muscles also count half of the sets they get from bigger lifts (triceps from presses, for example), the way the research counts them; glutes and shoulders get half credit from squats, lunges, deadlifts and presses. Some can sit a little over the goal: small muscles always keep some direct work for the parts bigger lifts miss, like the triceps long head.</p></details>` : ''}
  <div class="plan-actions">
    <button class="btn" data-act="planDaysSheet">📅 Change days this week</button>
    <button class="btn" data-act="planRegen">🔄 Regenerate upcoming workouts</button>
    ${paused ? '' : `<button class="btn" data-act="planPauseSheet">⏸️ Pause plan</button>`}
    <button class="btn" data-act="planSetup">⚙️ Plan settings</button>
    <button class="btn ghost" data-act="whySheet">📚 Why this works</button>
  </div>`;
}

// Rep range shown for a planned item.
function itemZone(it) {
  const [lo, hi] = prefZone(exercise(it.exId)) || (it.main ? STRENGTH_ZONE : zoneFor(exercise(it.exId)));
  return `${lo}–${hi} ${exercise(it.exId).timed ? 'seconds' : 'reps'}`;
}

function startPlanned(seq, readiness) {
  const week = planWeekNow();
  const day = planDayBySeq(week, seq);
  if (!day) { toast('That session is no longer planned'); render(); return; }
  const s = day.session;
  startWorkout(`plan_${s.type}`, { exercises: sessionEntries(s) }, null, s.name, { plan: { id: state.plan.id, seq } }, readiness);
}

// Edit a planned session (this week, or the slot for the rest of the block).
function applyPlanEdit(seq, i, action, to) {
  const scope = ui.sheet?.scope || 'week';
  const day = planDayBySeq(planUpcoming(), seq);
  const it = day?.session.items[i];
  if (!it) return;
  const weekOf = p => currentWeek(p, state.workouts, exercise, Date.now(), pace());
  // A lift swapped in to cover a part this week: the edit applies to the planned one.
  const r = editSession(state.plan, { seq, type: day.session.type, slot: day.session.slot, action, from: it.orig || it.exId, to, scope }, { ...planCtx(), weekOf });
  state.plan = r.plan;
  save();
  // Say what else moved so every part stays trained.
  const also = r.changes.map(c => `${c.name || `${PLAN_DAYS[c.type].name} ${slotLetter(c.slot)}`}: ${exercise(c.to).name} for ${REGIONS[c.region].name.toLowerCase()}`);
  if (also.length) toast(`Changed. To keep everything trained: ${also.join('; ')}`, 5000);
  else toast(scope === 'block' ? 'Changed for the rest of the block' : 'Changed for this session');
  openSheet({ type: 'planSession', seq, scope });
  render();
}

// A mid-workout swap or removal in a planned workout: recorded for today's
// session only, so the rest of the week can make up the volume. It never
// keeps the lift out of future plans (that's "Don't plan this lift again").
function learnFromWorkoutEdit(fromId, toId) {
  const w = state.activeWorkout;
  if (!w?.plan || !state.plan || w.plan.id !== state.plan.id) return;
  const action = toId ? 'swap' : 'remove';
  const type = w.dayType.slice(5);
  state.plan = editSession(state.plan, { seq: w.plan.seq, type, slot: 0, action, from: fromId, to: toId, scope: 'week' }, planCtx()).plan;
}

// When the workout last moved: the latest ticked set, else its start.
const lastActive = w => Math.max(new Date(w.startedAt).getTime(), ...w.exercises.flatMap(e => e.sets.filter(s => s.doneAt).map(s => new Date(s.doneAt).getTime())));
// Left open for 3+ hours: offer to finish it as of the last set.
function staleHtml(w) {
  const last = lastActive(w);
  if (Date.now() - last < 3 * 3600000 || !w.exercises.some(e => e.sets.some(s => s.done))) return '';
  return `<div class="banner info"><div>Still training? Nothing logged since ${new Date(last).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.</div>
    <div class="banner-btns"><button data-act="finishStale">Finish as of then</button></div></div>`;
}

// The plan's sets as text: "185 lb × 11 · 10 · 9" (pyramids set by set).
const planText = (ex, sug) => (sug.weights ? sug.weights.map((w, i) => `${weightLabel(ex, w)} × ${sug.reps[i]}`).join(' · ') : `${weightLabel(ex, sug.weight)} × ${sug.reps.join(' · ')}`);

// You picked a different weight than the plan: the 🎯 line shows the sets as
// they now stand, what the plan was, what today's estimate predicts at your
// weight, and whether it still fits the rep range (weightFit has the evidence).
function pickedInfo(e, ex) {
  const sug = e.suggestion;
  if (!sug || isTimed(ex) || sug.kind === 'calibrate') return null;
  const work = e.sets.filter(s => !s.warmup);
  const planned = k => sug.weights?.[k] ?? sug.weight;
  if (!work.some((s, k) => s.weight != null && Math.abs(s.weight - planned(k)) > 1e-9)) return null;
  const goals = work.map(s => ({ w: s.weight ?? s.target?.weight, r: s.done ? s.reps : s.target?.reps }));
  const same = goals.every(g => g.w === goals[0].w);
  const target = same ? `${weightLabel(ex, goals[0].w)} × ${goals.map(g => g.r ?? '–').join(' · ')}` : goals.map(g => `${weightLabel(ex, g.w)} × ${g.r ?? '–'}`).join(' · ');
  const k = Math.max(0, work.findIndex(s => !s.done));
  const s = work[k];
  const fit = s && s.weight != null ? weightFit(sug, ex, s.weight, k, bodyweightOn(), increment(ex)) : null;
  // The plan's reason goes with the plan (it described that weight, not yours).
  let why = `Plan was ${planText(ex, sug)}${sug.reason ? ` (${sug.reason.replace(/.$/, '').replace(/^./, c => c.toLowerCase())})` : ''}.`;
  if (fit) why += ` At ${weightLabel(ex, s.weight)} today's estimate says about ${fit.pred} reps${k ? ` on set ${k + 1}` : ''}; goal ${fit.goal}${fit.goal === fit.pred + 1 ? ' (one more keeps you progressing)' : ''}.`;
  const [lo, hi] = sug.zone || zoneFor(ex);
  const growth = lo >= 6;
  const better = fit?.better != null ? ` About ${weightLabel(ex, fit.better)} keeps you in range.` : '';
  const range = fit?.fit === 'heavy'
    ? `<div class="why warn">Heavy for ${lo}–${hi} reps: about ${fit.pred} here.${growth ? ` Sets of ${lo}–${hi} build more muscle per set; heavier, lower-rep sets need more sets and joint stress for the same growth.` : ''}${better}</div>`
    : fit?.fit === 'light'
      ? `<div class="why warn">Light: you could do about ${fit.pred} reps here, so stopping at ${hi} leaves several in reserve, and growth drops the further from failure you stop.${fit.better != null ? ` About ${weightLabel(ex, fit.better)} gets you near failure by ${hi}.` : ''}</div>`
      : '';
  return { target, html: `<div class="why">${esc(why)}</div>${range}` };
}
// Refresh the 🎯 line in place (inputs keep focus while you type).
function updateSuggest(card, e, ex) {
  const sug = e.suggestion;
  const t = card.querySelector('.suggest .target');
  const p = card.querySelector('.suggest .picked');
  if (!sug || !t || !p || sug.kind === 'calibrate' || isTimed(ex)) return;
  const pk = pickedInfo(e, ex);
  t.textContent = `🎯 ${pk ? pk.target : planText(ex, sug)}`;
  p.innerHTML = pk ? pk.html : '';
  const r = card.querySelector('.suggest .reason');
  if (r) r.hidden = !!pk;
}

// Learned rest for this lift, before its first set (your own rest setting wins).
function restNoteHtml(e) {
  const lr = learnedRest(e.exId);
  if (!lr || state.exerciseSettings[e.exId]?.rest != null || e.sets.some(s => s.done)) return '';
  const from = lr.source === 'lift' ? 'your sets on this lift' : `your sets on all your ${exercise(e.exId).compound ? 'big' : 'smaller'} lifts`;
  const tip = lr.usualRest < lr.rest - 30 && lr.usualDrop >= 3
    ? ` You usually rest about ${clock(lr.usualRest)} and lose ~${lr.usualDrop} reps a set; the full rest should keep more reps.` : '';
  return `<div class="why">⏱ Rest ${clock(restFor(e.exId))}: learned from ${from}, the shortest rest that keeps reps within about 1.5 a set.${tip}</div>`;
}

// Your bodyweight trend points to a different diet phase than the one picked.
const PHASE_NAME = { bulk: 'Bulking', maintain: 'Maintaining', cut: 'Cutting' };
function phaseBannerHtml() {
  const snooze = state.settings.phaseHintSnooze;
  if (snooze && Date.now() < new Date(snooze).getTime()) return '';
  const h = phaseHint(state.bodyweight, state.settings.dietPhase || 'maintain');
  if (!h) return '';
  const dir = h.ratePerWeek > 0 ? `going up about ${h.ratePerWeek}%` : h.ratePerWeek < 0 ? `going down about ${-h.ratePerWeek}%` : 'steady';
  return `<div class="banner info"><div>Your bodyweight is ${dir} a week. Switch your diet phase to <b>${PHASE_NAME[h.suggest]}</b>?</div>
    <div class="banner-btns"><button data-act="setPhase" data-v="${h.suggest}">Switch</button><button class="muted" data-act="phaseHintLater">Not now</button></div></div>`;
}

// Template workouts that keep skipping regions get swap offers (today only).
function swapOffersHtml(w) {
  if (!w.swapOffers?.length || w.exercises.some(e => e.sets.some(s => s.done))) return '';
  const live = w.swapOffers.filter(o => w.exercises.some(e => e.uid === o.uid && e.exId === o.from));
  if (!live.length) return '';
  return `<div class="card swap-offer">
    <div class="attn-head">💡 This template keeps missing a few areas</div>
    <p class="muted small">Swap for today only. Your template stays the same.</p>
    ${live.map(o => `<div class="attn-row"><div class="attn-txt"><b>${esc(exercise(o.from).name)} → ${esc(exercise(o.to).name)}</b><small>${esc(o.reason)}</small></div>
      <button data-act="offerAccept" data-uid="${o.uid}">Swap</button></div>`).join('')}
    <div class="banner-btns">${live.length > 1 ? `<button data-act="offerAll">Swap all</button>` : ''}<button class="muted" data-act="offerDismiss">No thanks</button></div>
  </div>`;
}

// Replace an unstarted entry of the active workout with another lift.
function replaceEntry(i, toId) {
  const w = state.activeWorkout;
  const old = w.exercises[i];
  const work = old.sets.find(s => !s.warmup)?.weight ?? old.suggestion?.weight;
  const entry = buildEntry(toId, { ex: exercise(old.exId), weight: work }, fatigueFor(toId, i), old.zone);
  if (old.group) entry.group = old.group;
  const keep = old.sets.filter(s => !s.warmup).length;
  if (keep > 0) resizeSets(entry, keep);
  w.exercises[i] = entry;
}

// Setup questionnaire defaults (or the current plan's answers).
function setupDraft() {
  const p = state.plan?.profile;
  return {
    step: 0,
    days: p ? [...p.days] : [0, 1, 3, 4],
    minutes: p?.minutes || 60,
    level: p?.level || (state.workouts.length > 60 ? 'intermediate' : 'beginner'),
    goal: p?.goal || 'muscle',
    equipment: p?.equipment || 'gym',
    gearId: p?.gearId || null,
    priority: p ? [...(p.priority || [])] : [],
    avoid: p ? [...(p.avoid || [])] : [],
    activities: p ? (p.activities || []).map(a => ({ ...a })) : [],
    splitId: state.plan?.splitId || null,
    fresh: false,
  };
}
const setupProfile = d => ({
  days: [...d.days].sort((a, b) => a - b), minutes: d.minutes, level: d.level, goal: d.goal, equipment: d.equipment,
  ...(d.gearId && (state.settings.gearSetups || []).find(g => g.id === d.gearId) ? { gear: [...state.settings.gearSetups.find(g => g.id === d.gearId).gear], gearId: d.gearId } : {}),
  priority: d.priority, avoid: d.avoid, activities: d.activities,
});

function setupHtml() {
  const d = ui.setup;
  const steps = ['Schedule', 'Experience', 'Focus', 'Activities', 'Split'];
  const dots = `<div class="setup-dots">${steps.map((n, i) => `<span class="${i === d.step ? 'on' : i < d.step ? 'done' : ''}">${n}</span>`).join('')}</div>`;
  const chip = (act, v, label, on) => `<button data-act="${act}" data-v="${v}" class="${on ? 'on' : ''}">${label}</button>`;
  const choice = (act, v, [title, sub], on) => `<button class="choice ${on ? 'on' : ''}" data-act="${act}" data-v="${v}"><b>${title}</b><small>${sub}</small></button>`;
  let body = '';
  if (d.step === 0) {
    body = `<div class="field"><span>Which days do you lift?</span>
        <div class="chips">${WEEKDAYS.map((n, i) => chip('suDay', i, n, d.days.includes(i))).join('')}</div></div>
      <p class="muted small">${d.days.length} day${d.days.length === 1 ? '' : 's'} a week. You can move days for a single week any time.</p>
      <div class="field"><span>How long per workout?</span>
        <div class="chips">${[30, 45, 60, 75, 90, 120, 150, 180].map(v => chip('suMin', v, `${v} min`, d.minutes === v)).join('')}</div></div>
      <p class="muted small">More time means more sets per muscle, up to the most that still pays off for your experience level. Past that, sessions end early rather than adding junk volume.</p>`;
  } else if (d.step === 1) {
    body = `<div class="field"><span>Experience</span><div class="choices">${Object.entries(LEVEL_INFO).map(([k, v]) => choice('suLevel', k, v, d.level === k)).join('')}</div></div>
      <div class="field"><span>Main goal</span><div class="choices">${Object.entries(GOAL_INFO).map(([k, v]) => choice('suGoal', k, v, d.goal === k)).join('')}</div></div>`;
  } else if (d.step === 2) {
    const byMuscle = Object.entries(MUSCLES).map(([m, n]) => `<optgroup label="${n}">${allExercises().filter(e => e.muscle === m && !d.avoid.includes(e.id)).map(e => `<option value="${e.id}">${esc(e.name)}</option>`).join('')}</optgroup>`).join('');
    body = `<div class="field"><span>Equipment you have</span><div class="choices">${Object.entries(EQUIPMENT_PROFILES).map(([k, v]) => choice('suEquip', k, [v.name, v.desc], d.equipment === k && !d.gearId)).join('')}${(state.settings.gearSetups || []).map(g => choice('suGear', g.id, [g.name, gearSummary(g)], d.gearId === g.id)).join('')}</div></div>
      <div class="field"><span>Priority muscles (up to 2, optional) — they get extra sets and go first</span>
        <div class="chips">${Object.entries(MUSCLES).map(([m, n]) => chip('suPri', m, n, d.priority.includes(m))).join('')}</div></div>
      <div class="field"><span>Lifts to avoid (injuries, no machine, dislike)</span>
        ${d.avoid.length ? `<div class="chips">${d.avoid.map(id => `<button class="on" data-act="suAvoidDel" data-v="${id}">✕ ${esc(exercise(id).name)}</button>`).join('')}</div>` : ''}
        <div class="row"><select id="suAvoid"><option value="">Pick a lift…</option>${byMuscle}</select><button class="btn" style="flex:0 0 72px" data-act="suAvoidAdd">Add</button></div></div>`;
  } else if (d.step === 3) {
    body = `<p class="muted small">Sports, runs or classes. Hard leg days are kept away from leg-heavy ones.</p>
      ${d.activities.length ? `<div class="tpl-list">${d.activities.map((a, i) => `<div class="act-row"><b>${esc(a.name)}</b><small>${WEEKDAYS[a.day]}${a.legs ? ' · hard on legs' : ''}</small><button data-act="suActDel" data-i="${i}" aria-label="Remove">✕</button></div>`).join('')}</div>` : ''}
      <div class="field"><span>Activity</span><input id="suActName" placeholder="e.g. Soccer" autocomplete="off"></div>
      <div class="row"><label class="field"><span>Day</span><select id="suActDay">${WEEKDAYS.map((n, i) => `<option value="${i}">${n}</option>`).join('')}</select></label>
        <label class="field check-field"><span>Hard on legs</span><input type="checkbox" id="suActLegs"></label></div>
      <button class="btn" data-act="suActAdd">+ Add activity</button>`;
  } else {
    const recs = recommendSplits(setupProfile(d), { secPerSet: pace() });
    if (!d.splitId || !recs.find(r => r.id === d.splitId && r.fits)) d.splitId = recs.find(r => r.fits)?.id || null;
    body = `<p class="muted small">Ranked for ${d.days.length} days, ${d.minutes} min and your goal. Any of them works when weekly volume is equal; the top pick fits your schedule best.</p>
      <div class="choices">${recs.map((r, i) => {
        const sp = splitById(r.id);
        return `<button class="choice split-choice ${d.splitId === r.id ? 'on' : ''}" data-act="suSplit" data-v="${r.id}" ${r.fits ? '' : 'disabled'}>
          <b>${esc(sp.name)}${i === 0 && r.fits ? ' <em class="rec">Recommended</em>' : ''}</b>
          <small>${esc(sp.blurb)}</small>
          <ul>${r.reasons.map(x => `<li>${esc(x)}</li>`).join('')}</ul></button>`;
      }).join('')}</div>
      ${state.workouts.length ? `<label class="fresh-toggle"><input type="checkbox" id="suFresh" ${d.fresh ? 'checked' : ''}><span><b>Start fresh</b><small>Plan as if you're starting new: ignore past workouts for the first day, weak areas and favorite lifts. Weight suggestions still use your history.</small></span></label>` : ''}`;
  }
  const last = d.step === steps.length - 1;
  return `<h2>${state.plan ? 'Plan settings' : 'Set up your plan'}</h2>${dots}${body}
    <div class="row" style="margin-top:16px">
      ${d.step ? `<button class="btn" data-act="suBack">Back</button>` : ''}
      <button class="btn primary" data-act="${last ? 'suCreate' : 'suNext'}">${last ? (state.plan ? 'Start new plan' : 'Create my plan') : 'Next'}</button>
    </div>
    ${d.step === 0 ? `<button class="btn ghost" style="margin-top:10px" data-act="whySheet">Why this works</button>` : ''}`;
}

const WHY = [
  ['📊', 'Weekly sets per muscle drive growth', 'The number of hard sets each muscle gets per week is the strongest training predictor of muscle growth, with diminishing returns at higher volumes. Sets that train a muscle indirectly (triceps on bench press) count about half.', 'Pelland et al. 2024 (meta-regression, 67 studies); Schoenfeld, Ogborn & Krieger 2017'],
  ['⏳', 'Your time sets the volume, up to a point', 'More weekly sets build more muscle, but each extra set adds less. So the plan fills the time you give it, then stops at about 14 sets per muscle per week for beginners, 20 for intermediates and 24 for advanced lifters. Past that, extra sets mostly add fatigue.', 'Pelland et al. 2024; Baz-Valle et al. 2022'],
  ['✂️', 'Volume is spread across the week', 'Gains per session level off somewhere around 6–11 hard sets for one muscle, so the plan caps each muscle at 10 sets in a session and splits the rest over more days.', 'Remmert et al. (preprint, per-session volume); Schoenfeld et al. 2016'],
  ['🔁', 'Any split works if volume matches', 'With the same weekly sets, full body, upper/lower and push/pull/legs build muscle about equally. Training a muscle about twice a week mostly helps because it fits more good sets. That is why the plan ranks splits by your days and time, not by "best split".', 'Ramos-Campo et al. 2024; Schoenfeld, Grgic & Krieger 2019'],
  ['📌', 'Fixed main lifts, rotating accessories', 'Random exercise changes slow strength gains. Planned variation helps: main lifts stay the same for a 4–6 week block so progress is measurable, while accessories rotate between blocks to cover every part of a muscle.', 'Kassiano et al. 2022 (systematic review)'],
  ['🔀', 'Order: big lifts first, then alternate', 'Multi-joint lifts for big muscles go first, then other compounds, then isolation lifts alternating between muscles. Tired biceps or triceps would hold back the big lifts, and stacking four curls in a row piles fatigue on one small muscle.', 'Simão et al. 2012 (review); Nunes et al. 2021'],
  ['🤝', 'Helper muscles get credit', 'Rows already work the biceps and presses work the triceps, about half a set each. So when both are in a workout, the small muscle gets fewer direct sets and the time goes where it helps more.', 'Pelland et al. 2024'],
  ['⏲️', 'Longer rest on big lifts', 'Big compound lifts rest at least 2 minutes and heavy 3-6 rep sets 3 minutes. Longer rests keep your reps up on the next set, which builds more muscle and strength. Your own rest setting for a lift always wins.', 'Schoenfeld et al. 2016; Singer et al. 2024'],
  ['🥇', 'Priorities go first', 'Exercises done early in a session improve the most, so priority muscles and big compound lifts come first.', 'Nunes et al. 2021'],
  ['⏱️', 'Supersets save time, not gains', 'Pairing unrelated or opposing muscles back to back cuts session time a lot with similar results, so the plan adds them when a session would run over your time limit.', 'Iversen et al. 2021; 2024'],
  ['🎯', 'Rep ranges by goal', 'Muscle grows across a wide rep range when sets are taken close to failure; 6–12 is efficient and easy to track. Strength is specific: heavy 3–6 rep sets on the main lifts build it best, and accessories stay at 6–12 for muscle.', 'Schoenfeld et al. 2017 (load meta-analysis); Lopez et al. 2021'],
  ['🧘', 'Deloads only when needed', 'A lighter week helps when performance drops, but scheduled deloads every few weeks can cost progress. The app suggests one only when your lifts stall or drop.', 'Coleman et al. 2024'],
  ['📈', 'Volume adapts per muscle', 'People respond differently. At the end of each block, muscles that stalled while recovering well get a bit more volume, muscles that are struggling get less, and the rest hold. You approve every change.', 'Based on individual-response findings, e.g. Damas et al. 2019'],
  ['😴', 'Rough days get lighter', 'Poor sleep and low energy reduce performance. The optional readiness check trims a set from accessories when two of the three answers are rough.', 'Knowles et al. 2018 (sleep and performance review)'],
];

function whyHtml() {
  return `<h2>📚 Why this works</h2>
    <p class="muted small">What the plan is built on. Studies show averages; the plan then adapts to how you respond.</p>
    ${WHY.map(([ico, title, text, src]) => `<div class="why-item"><div class="why-ico">${ico}</div><div><b>${title}</b><p>${text}</p><small>${src}</small></div></div>`).join('')}
    <p class="muted small" style="margin-top:12px">General training information, not medical advice.</p>`;
}

function reviewHtml() {
  const r = ui.review;
  const acc = ui.reviewAcc;
  const plan = state.plan;
  const changes = Object.entries(r.volume).filter(([, v]) => v.to !== v.from);
  const holds = Object.entries(r.volume).filter(([, v]) => v.to === v.from);
  const prog = Object.entries(r.progress).sort((a, b) => b[1] - a[1]);
  const pct = v => `${v >= 0 ? '+' : ''}${(v * 100).toFixed(1)}%`;
  // Exercise changes grouped by session (Upper A, Upper B, ...).
  const groups = {};
  r.swaps.forEach((s, i) => { (groups[`${PLAN_DAYS[s.type].name} ${slotLetter(s.slot)}`] ||= []).push({ s, i }); });
  const swapGroups = Object.entries(groups);
  const toggle = (act, key, on) => `<button class="mini-btn ${on ? 'on' : ''}" data-act="${act}" data-k="${key}">${on ? '✓ Apply' : 'Skip'}</button>`;
  return `<h2>🏁 Block ${plan.blockNo || 1} review</h2>
    <p class="muted small">From your last ${plan.blockWeeks || 5} weeks. Approve what you want for block ${(plan.blockNo || 1) + 1}.</p>
    ${prog.length ? `<div class="section-title">Strength change by muscle</div><div class="rv-prog">${prog.map(([m, v]) => `<span class="${v > 0.01 ? 'up' : v < 0 ? 'down' : ''}">${MUSCLES[m]} <b>${pct(v)}</b></span>`).join('')}</div>` : ''}
    <div class="section-title">Weekly sets</div>
    ${changes.length ? changes.map(([m, v]) => `<div class="rv-row"><div><b>${MUSCLES[m]}: ${v.from} → ${v.to} sets</b><small>${esc(v.reason)}</small></div>${toggle('rvVol', m, acc.volume[m] !== false)}</div>`).join('') : '<p class="muted small">No volume changes.</p>'}
    ${holds.length ? `<p class="muted small">Holding: ${holds.map(([m, v]) => `${MUSCLES[m]} ${v.to}`).join(', ')}.</p>` : ''}
    <div class="section-title">Exercise changes</div>
    ${r.swaps.length ? swapGroups.map(([name, list]) => `<details class="rv-group" ${swapGroups.length <= 2 ? 'open' : ''}><summary>${esc(name)} <small>${list.length} change${list.length > 1 ? 's' : ''}</small></summary>
      ${list.map(({ s, i }) => `<div class="rv-row"><div><b>${esc(exercise(s.from).name)} → ${esc(exercise(s.to).name)}</b><small>${esc(s.reason)}</small></div>${toggle('rvSwap', i, acc.swaps[i] !== false)}</div>`).join('')}</details>`).join('') : '<p class="muted small">Keeping every exercise: they are all still progressing.</p>'}
    <div class="stack" style="margin-top:16px">
      <button class="btn primary" data-act="reviewApprove">Start block ${(plan.blockNo || 1) + 1}</button>
      <button class="btn" data-act="reviewLater">One more week first</button>
      <button class="btn ghost" data-act="whySheet">Why this works</button>
    </div>`;
}

function readinessHtml() {
  const a = ui.ready;
  const seg = (key, items) => `<div class="seg">${items.map(([v, l]) => `<button data-act="readySet" data-k="${key}" data-v="${v}" class="${a[key] === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const poor = readinessAdjust([], a).poor;
  return `<h2>How are you today?</h2>
    <p class="muted small">Optional. On rough days a set comes off some exercises so you recover.</p>
    <div class="field"><span>Sleep last night</span>${seg('sleep', [['poor', 'Poor'], ['ok', 'OK'], ['good', 'Good']])}</div>
    <div class="field"><span>Soreness</span>${seg('soreness', [['high', 'Very sore'], ['some', 'A bit'], ['none', 'None']])}</div>
    <div class="field"><span>Energy</span>${seg('energy', [['low', 'Low'], ['ok', 'OK'], ['high', 'High']])}</div>
    <p class="ready-hint ${poor >= 2 ? 'rough' : ''}">${poor >= 3 ? 'Rough day: one set comes off every exercise with 3 or more.' : poor >= 2 ? 'Rough day: one set comes off accessories with 3 or more. Main lifts stay.' : 'Good to go: full workout.'}</p>
    <div class="stack"><button class="btn primary" data-act="readyGo">Start workout</button>
      <div class="row"><button class="btn" data-act="readySkip">Skip</button><button class="btn ghost" data-act="readyOff">Don't ask again</button></div></div>`;
}

function safetyHtml() {
  return `<h2>👋 Before you start</h2>
    <div class="safety">
      <p>LiftLog gives general training suggestions. It isn't medical advice and doesn't know your health history.</p>
      <ul>
        <li>If you have a heart condition, injury, high blood pressure, are pregnant or are new to exercise, check with a doctor first.</li>
        <li>Learn each lift with light weight and good form before adding load.</li>
        <li>Stop a set if you feel sharp pain, dizziness, chest pain or shortness of breath.</li>
        <li>Something hurts? Tap <b>•••</b> on the exercise, then <b>This hurt</b>. It's swapped out and kept out of your plans.</li>
      </ul>
    </div>
    <div class="field"><span>Units</span>
      <div class="chips">${[['lb', 'Pounds (lb)'], ['kg', 'Kilograms (kg)']].map(([v, l]) => `<button data-act="setUnits" data-v="${v}" class="${U() === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
    <button class="btn primary" data-act="safetyOk">Got it</button>`;
}

function pauseUntil(date) {
  state.plan = pausePlan(state.plan, date.toISOString());
  save();
  closeSheet();
  render();
  toast(`Paused until ${fmtDate(date.toISOString())}`);
}

function startFromReadiness(answers) {
  const s = ui.sheet;
  const readiness = answers ? { ...answers, poor: readinessAdjust([], answers).poor } : null;
  if (s.kind === 'plan') { startPlanned(s.seq, readiness); return; }
  const t = state.templates.find(x => x.id === s.id);
  if (t) startWorkout(t.splitId, t, t, undefined, tplGear(t), readiness);
  else closeSheet();
}

// First working set of a lift with no history: estimate strength from it
// and give the remaining sets targets at that weight.
function calibrate(c) {
  if (c.e.sets.filter(s => s.done && !s.warmup).length !== 1) return false;
  const bw = bodyweightOn();
  const cal = calibrationFrom(c.ex, c.s, bw, c.e.zone);
  if (!cal) return false;
  c.e.suggestion = cal;
  let k = 0;
  for (const s of c.e.sets) {
    if (s.warmup) continue;
    if (!s.done) {
      if (s.weight == null) s.weight = c.s.weight;
      const reps = targetFor(cal, c.ex, s.weight, k, bw);
      if (reps) s.target = { weight: s.weight, reps };
    }
    k++;
  }
  return true;
}

// A lift you can't or won't do: take it out of the plan and swap it out of
// today's workout for one that trains the same area (from the versions you
// use, star or that are common). Logged sets stay; unfinished ones go.
function keepOut(i, msg) {
  const w = state.activeWorkout;
  const e = w.exercises[i];
  if (state.plan) state.plan = dropFromBlock(state.plan, e.exId, { ...planCtx(), blocked: blocked() });
  const inWorkout = w.exercises.map(x => x.exId);
  const fallbackPlan = state.plan || { profile: { equipment: 'gym', level: 'intermediate' } };
  const p = gearPool(w.gear || null);
  const repl = replacementFor(e.exId, { plan: fallbackPlan, exercises: p.exercises, lookup: exercise, blocked: blocked(), usage: p.usage, exclude: inWorkout });
  if (!e.sets.some(s => s.done)) {
    if (repl) { replaceEntry(i, repl.id); msg = `Swapped for ${repl.name}. ${msg}`; } else w.exercises.splice(i, 1);
  } else {
    e.sets = e.sets.filter(s => s.done);
  }
  refreshPlan();
  closeSheet();
  render();
  toast(msg);
}

// Short form cues for an exercise's movement.
function tipsHtml(ex) {
  const tips = tipsFor(ex);
  return tips.length ? `<div class="tips"><div class="works-head">Form tips</div><ul>${tips.map(t => `<li>${esc(t)}</li>`).join('')}</ul></div>` : '';
}

// The hold being timed right now: { ctx, ei, si, start, target, beeped }.
const holdingRow = (ctx, ei, si) => ui.hold && ui.hold.ctx === ctx && ui.hold.ei === ei && ui.hold.si === si;
const holdSecs = () => (ui.hold ? Math.floor((Date.now() - ui.hold.start) / 1000) : 0);
function holdTick() {
  if (!ui.hold) return;
  const secs = holdSecs();
  const row = document.querySelector(`.set-row[data-w="${ui.hold.ctx}"][data-e="${ui.hold.ei}"][data-s="${ui.hold.si}"] [data-field="reps"]`);
  if (row) row.value = secs;
  const big = document.querySelector('#focus .fx-hold-time');
  if (big) big.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
  // Buzz when you reach the goal.
  if (ui.hold.target && secs >= ui.hold.target && !ui.hold.beeped) { ui.hold.beeped = true; beep(); }
}

// Which parts of which muscles an exercise works, strongest first.
// "Chest · also front delts, triceps": the lift's muscle and the parts of
// other muscles it clearly helps (the full chart is on the How to page).
function musclesLine(ex) {
  const also = [];
  for (const [r, w] of Object.entries(exerciseRegions(ex)).sort((a, b) => b[1] - a[1])) {
    const reg = REGIONS[r];
    if (!reg || reg.muscle === ex.muscle || w < 0.4) continue;
    // Plain muscle names; for shoulders the head matters (front, side, rear delts).
    const name = (reg.muscle === 'shoulders' ? reg.name : MUSCLES[reg.muscle] || reg.name).toLowerCase();
    if (!also.includes(name)) also.push(name);
  }
  return `${MUSCLES[ex.muscle] || ''}${also.length ? ` · also ${also.slice(0, 3).join(', ')}` : ''}`;
}

function worksHtml(ex) {
  const regs = Object.entries(exerciseRegions(ex)).filter(([r]) => REGIONS[r]).sort((a, b) => b[1] - a[1]);
  const label = w => (w >= DIRECT ? 'Main' : w >= 0.4 ? 'Helps' : 'A little');
  return `<div class="works"><div class="works-head">What it works${ex.regions ? '' : ' <small>— a guess for custom lifts; match it to the library for exact targets</small>'}</div>
    ${regs.map(([r, w]) => `<div class="works-row ${w >= DIRECT ? 'main' : ''}"><span>${esc(REGIONS[r].name)}${REGIONS[r].name === MUSCLES[REGIONS[r].muscle] ? '' : `<small>${MUSCLES[REGIONS[r].muscle]}</small>`}</span>
      <div class="works-bar"><i style="width:${Math.round(w * 100)}%"></i></div><em>${label(w)}</em></div>`).join('')}</div>`;
}

// Swap choices: any muscle (default: the same one), searchable, best first.
function swapListHtml() {
  const s = ui.sheet;
  const e = state.activeWorkout.exercises[s.ei];
  const ex = exercise(e.exId);
  const m = s.muscle ?? ex.muscle;
  const blockedSet = new Set(blocked());
  const inWorkout = new Set(state.activeWorkout.exercises.map(x => x.exId));
  const options = searchExercises(allExercises(), s.q || '', m ? { muscle: m } : {}, { usage: usageCounts(), stars: stars() })
    .filter(x => x.id !== ex.id && !blockedSet.has(x.id) && fitsWorkout(x, s.allGear)).slice(0, 60);
  return options.map(x => `<button class="pick" data-act="doSwap" data-id="${x.id}"><span>${esc(x.name)}${inWorkout.has(x.id) ? '<em class="hit-tag">Already in this workout</em>' : ''}</span><span class="muted pick-eq">${m ? '' : `${MUSCLES[x.muscle]} · `}${EQUIP_ICON[x.equipment] || ''}${esc(EQUIPMENT[x.equipment]?.name || '')}</span></button>`).join('')
    || '<div class="empty">No match.</div>';
}

// ---------- Focus mode ----------
// One screen: the set you're on, big; after you tick it, a full-screen rest
// timer with what's next. Same data as the normal view, just less to look at.

// The set to do next: the first exercise with sets left; in a superset, the
// partner that's behind, so you alternate.
function focusTarget(w) {
  const i = w.exercises.findIndex(e => e.sets.some(x => !x.done));
  if (i < 0) return null;
  let e = w.exercises[i];
  if (e.group) {
    const doneN = x => x.sets.filter(y => y.done && !y.warmup).length;
    const mates = w.exercises.filter(x => x.group === e.group && x.sets.some(y => !y.done));
    e = mates.reduce((a, b) => (doneN(b) < doneN(a) ? b : a), mates[0]);
  }
  return { ei: w.exercises.indexOf(e), si: e.sets.findIndex(x => !x.done) };
}

const focusPhase = w => {
  const t = w.timer;
  if (t && t.end - Date.now() > 0) return 'rest';
  return focusTarget(w) ? 'set' : 'done';
};

function focusLayer() {
  let el = document.getElementById('focus');
  if (!el) { el = document.createElement('div'); el.id = 'focus'; document.body.appendChild(el); }
  return el;
}
function closeFocusLayer() {
  document.getElementById('focus')?.remove();
  if (!ui.sheet) document.body.style.overflow = '';
}

function focusRender() {
  const w = state.activeWorkout;
  const el = focusLayer();
  document.body.style.overflow = 'hidden';
  const phase = focusPhase(w);
  el.dataset.phase = phase;
  const { done, total } = setProgress(w);
  const dt = dayType(w.dayType);
  el.style.setProperty('--c', dt?.color || 'var(--accent)');
  const top = `<div class="fx-top"><div><b>${esc(w.templateName || dt.name)}</b><small>${done}/${total} sets · ${exerciseCountText(w)}</small></div>
    <button data-act="focusClose" aria-label="Back to full view">✕</button></div>
    <div class="fx-prog"><i style="width:${total ? (done / total) * 100 : 0}%"></i></div>`;
  if (phase === 'rest') {
    el.innerHTML = `${top}<div class="fx-rest">
      <div class="fx-ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="45" class="track"/><circle cx="50" cy="50" r="45" class="fill"/></svg><div class="fx-time"></div><div class="fx-lbl"></div></div>
      <div class="fx-next"></div>
      <div class="fx-btns"><button data-act="timerAdj" data-d="-15">−15s</button><button data-act="timerAdj" data-d="15">+15s</button><button class="primary" data-act="timerStop">Skip rest</button></div>
    </div>`;
    focusTick();
    return;
  }
  if (phase === 'done') {
    el.innerHTML = `${top}<div class="fx-done"><div class="big-ico">🎉</div><h2>All sets done</h2><p class="muted">Nice work. Rate how each lift felt in the full view, or finish now.</p>
      <button class="btn primary" data-act="finishSheet">Finish workout</button><button class="btn" data-act="focusClose">Back to full view</button></div>`;
    return;
  }
  const t = focusTarget(w);
  const e = w.exercises[t.ei];
  const ex = exercise(e.exId);
  const st = e.sets[t.si];
  const work = e.sets.filter(x => !x.warmup);
  const k = work.indexOf(st);
  const hist = historyFor(e.exId);
  const last = [...hist].reverse().find(h => workingSets(h).length);
  const over = w.timer && w.timer.end - Date.now() <= 0;
  const wShown = st.weight ?? st.target?.weight;
  el.innerHTML = `${top}<div class="fx-set">
    ${over ? '<div class="fx-go">Go — next set!</div>' : ''}
    <div class="fx-ex"><span class="tag">${EQUIP_ICON[ex.equipment] || ''}${MUSCLES[ex.muscle] || ''}</span><h2>${esc(ex.name)}</h2>
      <small>${st.warmup ? 'Warm-up set' : `Set ${k + 1} of ${work.length}`}${e.group ? ` · superset ${groupLetter(w, e.group)}` : ''}<span id="fGoal">${st.target?.reps ? ` · goal ${repsTxt(ex, st.target.reps)}${isTimed(ex) ? '' : ' reps'}` : ''}</span></small>
      ${last ? `<small class="fx-last">Last time: ${esc(setsSummary(ex, last.sets))}</small>` : ''}
      ${!e.suggestion && !st.warmup && k === 0 ? '<small class="fx-last">New lift: pick a weight you could do about 10 times and stop with 2 reps left.</small>' : ''}</div>
    <div class="fx-field"><span>${isAssist(ex) ? 'Assistance' : isBW(ex) ? 'Added weight' : 'Weight'} (${wu()})</span>
      <div class="fx-stepper"><button data-act="focusStep" data-f="weight" data-d="-1" aria-label="Less">−</button>
        <input id="fW" inputmode="decimal" value="${wShown == null ? '' : fmtW(shownW(ex, wShown))}" placeholder="${isBW(ex) ? '0' : wu()}">
        <button data-act="focusStep" data-f="weight" data-d="1" aria-label="More">+</button></div></div>
    ${isTimed(ex) ? (holdingRow('active', t.ei, t.si)
      ? `<div class="fx-hold"><div class="fx-hold-time">0:00</div>${st.target?.reps ? `<small>goal ${st.target.reps}s</small>` : ''}<button class="fx-hold-btn stop" data-act="focusHold">■ Stop</button></div>`
      : `<div class="fx-hold"><button class="fx-hold-btn" data-act="focusHold">▶ Start hold${st.target?.reps ? ` · goal ${st.target.reps}s` : ''}</button>
        <div class="fx-field"><span>Or type the seconds</span><div class="fx-stepper"><button data-act="focusStep" data-f="reps" data-d="-5" aria-label="Less">−</button><input id="fR" inputmode="numeric" value="${st.reps ?? st.target?.reps ?? ''}" placeholder="sec"><button data-act="focusStep" data-f="reps" data-d="5" aria-label="More">+</button></div></div></div>`)
    : `<div class="fx-field"><span>Reps</span>
      <div class="fx-stepper"><button data-act="focusStep" data-f="reps" data-d="-1" aria-label="Fewer">−</button>
        <input id="fR" inputmode="numeric" value="${st.reps ?? st.target?.reps ?? ''}" placeholder="reps">
        <button data-act="focusStep" data-f="reps" data-d="1" aria-label="More">+</button></div></div>`}
    <button class="fx-done-btn" data-act="focusDone">${ICON.check} Done</button>
    <div class="fx-more"><button data-act="howtoOpen" data-id="${ex.id}">How to?</button><button data-act="focusSkip">Skip rest of this exercise</button><button data-act="focusClose">Full view</button></div>
  </div>`;
}

// After a weight change: show the new rep goal. The reps box follows it
// unless you've entered reps yourself.
function focusShowGoal(ex, st) {
  const g = $('#fGoal');
  if (g) g.textContent = st.target?.reps ? ` · goal ${repsTxt(ex, st.target.reps)}${isTimed(ex) ? '' : ' reps'}` : '';
  const r = $('#fR');
  if (r && st.reps == null && !isTimed(ex)) r.value = st.target?.reps ?? '';
}

// Timer numbers only (called every half second while resting).
function focusTick() {
  const w = state.activeWorkout;
  const el = document.getElementById('focus');
  if (!w || !el) return;
  const phase = focusPhase(w);
  if (phase !== el.dataset.phase) { focusRender(); return; }
  if (phase !== 'rest') return;
  const t = w.timer;
  const left = Math.max(0, Math.round((t.end - Date.now()) / 1000));
  const pct = Math.max(0, Math.min(100, 100 - (left / t.total) * 100));
  const mix = Math.round(Math.max(0, Math.min(100, (pct - 40) / 60 * 100)));
  el.style.setProperty('--tc', `color-mix(in srgb, var(--accent) ${mix}%, #3ed4ff)`);
  el.classList.toggle('soon', left <= 10);
  el.querySelector('.fx-time').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  el.querySelector('.fx-lbl').textContent = left <= 10 ? 'Get ready…' : 'Rest';
  el.querySelector('.fx-next').textContent = upNextText(w);
  const C = 2 * Math.PI * 45;
  el.querySelector('.fill').style.strokeDasharray = `${(pct / 100) * C} ${C}`;
}

// ---------- Matching custom exercises ----------
const libraryOnly = () => allExercises().filter(e => !e.custom);

// Library suggestions while naming a custom exercise: it may already exist.
function customMatchesHtml(name, muscle) {
  if (!name || name.trim().length < 3) return '';
  const list = matchSuggestions({ id: 'new', name, muscle, equipment: '' }, libraryOnly(), 3).filter(x => x.score >= 0.6);
  if (!list.length) return '';
  return `<div class="lib-hint"><small>Already in the library? Tap to use it instead:</small>
    ${list.map(({ ex }) => `<button class="pick" data-act="pick" data-id="${ex.id}"><span>${esc(ex.name)}</span><span class="muted pick-eq">${EQUIP_ICON[ex.equipment] || ''}${esc(EQUIPMENT[ex.equipment]?.name || '')}</span></button>`).join('')}</div>`;
}

// Results in the match sheet: best guesses, or search results while typing.
function matchListHtml() {
  const custom = exercise(ui.sheet.fromId);
  const act = ui.sheet.move ? 'movePick' : 'matchPick';
  const q = (ui.matchQ || '').trim();
  const rows = q
    ? searchExercises(libraryOnly(), q, {}, { usage: usageCounts(), stars: stars() }).slice(0, 40)
    : matchSuggestions(custom, libraryOnly(), 6).map(x => x.ex);
  const head = q ? '' : `<div class="section-title">Best matches</div>`;
  return head + (rows.filter(ex => ex.id !== custom.id).map(ex => `<button class="pick" data-act="${act}" data-id="${ex.id}"><span>${esc(ex.name)}</span><span class="muted pick-eq">${EQUIP_ICON[ex.equipment] || ''}${esc(EQUIPMENT[ex.equipment]?.name || '')}</span></button>`).join('')
    || '<div class="empty">No match. Try other words, like "incline plate" or "pin row".</div>');
}

// ---------- Sheets ----------
function openSheet(s) { ui.sheet = s; renderSheet(); }

// Return to the sheet a sub-editor was opened from.
function reopenSheet(back) {
  if (!back) { closeSheet(); return; }
  if (back.type === 'splitEdit') {
    const sp = state.splits.find(x => x.id === back.id);
    openSheet({ type: 'splitEdit', id: back.id, draft: { name: sp.name, icon: sp.icon, color: sp.color, muscles: [...sp.muscles] } });
  } else openSheet(back);
}
function closeSheet() {
  ui.sheet = null;
  renderSheet();
  // A note typed in the lift menu shows on its card.
  if (ui.noteEdited) { ui.noteEdited = false; render(); }
}

// Filter chips above the picker list. Angle chips only appear where they apply.
function pickFiltersHtml() {
  const f = ui.pick;
  const chip = (k, v, l) => `<button data-act="pickF" data-k="${k}" data-v="${v}" class="${f[k] === v ? 'on' : ''}">${l}</button>`;
  const angled = ['chest', 'biceps', 'triceps', 'shoulders', 'abs'].includes(f.muscle) || /press|bench|fly|curl/i.test(ui.pickQuery || '');
  return `<div class="chip-row">${Object.entries(MUSCLES).map(([k, n]) => chip('muscle', k, n)).join('')}</div>
    <div class="chip-row">${Object.entries(EQUIPMENT).map(([k, e]) => chip('equipment', k, `${EQUIP_ICON[k] || ''}${e.name}`)).join('')}</div>
    ${angled ? `<div class="chip-row">${Object.entries(ANGLES).map(([k, n]) => chip('angle', k, n)).join('')}</div>` : ''}`;
}

// One exercise row: tap to pick, star for "at my gym".
function pickRowHtml(ex, act, opts = {}) {
  const starred = stars().includes(ex.id);
  return `<div class="pick-row"><button class="pick ${opts.added ? 'added' : ''}" data-act="${act}" data-id="${ex.id}">
    <span>${esc(ex.name)}${opts.tag || ''}</span><span class="muted pick-eq">${opts.added ? 'added' : `${EQUIP_ICON[ex.equipment] || ''}${esc(EQUIPMENT[ex.equipment]?.name || '')}`}</span></button>
    <button class="info" data-act="exInfo" data-id="${ex.id}" aria-label="What it works">ⓘ</button>
    <button class="star ${starred ? 'on' : ''}" data-act="star" data-id="${ex.id}" aria-label="${starred ? 'Unstar' : 'Star'}: at my gym">${starred ? '★' : '☆'}</button></div>`;
}

function pickerList(query) {
  const w = state.activeWorkout;
  const dt = dayType(w.dayType);
  const added = new Set(w.exercises.map(e => e.exId));
  const counts = usageCounts();
  const f = ui.pick;
  const q = query.trim().toLowerCase();
  const sortFn = (a, b) => (counts[b.id] || 0) - (counts[a.id] || 0) || a.name.localeCompare(b.name);
  const neglected = neglectList().slice(0, 5).map(n => n.region);
  const hits = ex => neglected.find(r => (exerciseRegions(ex)[r] || 0) >= DIRECT);
  const item = ex => {
    const r = hits(ex);
    const missing = (state.settings.notAtGym || []).includes(ex.id);
    return pickRowHtml(ex, 'pick', { added: added.has(ex.id), tag: missing ? '<em class="hit-tag off">Not at your gym</em>' : r ? `<em class="hit-tag">Hits ${esc(REGIONS[r].name.toLowerCase())}</em>` : '' });
  };
  if (q || f.muscle || f.equipment || f.angle) {
    const res = searchExercises(allExercises().filter(e => fitsWorkout(e, ui.pickAllGear)), q, f, { usage: counts, stars: stars() });
    if (!res.length) return `<div class="empty">No match. Try fewer words or filters, or create it as a custom exercise.</div>`;
    return res.slice(0, 80).map(item).join('') + (res.length > 80 ? `<p class="muted small">Showing 80 of ${res.length}. Add a filter to narrow it down.</p>` : '');
  }
  // No search: the usual versions per muscle (plus anything you've used or starred).
  const starred = new Set(stars());
  const away = new Set(state.settings.notAtGym || []);
  // A smaller gym shows every lift that fits; otherwise the usual versions.
  const gearOnly = workoutGear() && !ui.pickAllGear;
  const usual = e => !away.has(e.id) && fitsWorkout(e, ui.pickAllGear) && (gearOnly || e.common || e.custom || counts[e.id] || starred.has(e.id));
  const starFirst = (a, b) => starred.has(b.id) - starred.has(a.id) || sortFn(a, b);
  const weekSets = muscleSets(state.workouts, exercise, new Date(Date.now() - 7 * DAY).toISOString());
  const target = state.settings.weeklyTarget;
  return dt.muscles.map(m => {
    const list = allExercises().filter(e => e.muscle === m && usual(e)).sort(starFirst);
    const n = weekSets[m] || 0;
    return list.length ? `<div class="pick-group"><h4>${MUSCLES[m]}<span class="${n >= target ? 'ok' : ''}">${n}/${target} sets this week</span></h4>${list.map(item).join('')}</div>` : '';
  }).join('') + `<p class="muted small">Showing the usual versions. Search or filter to see all ${allExercises().length} exercises, including every machine type.</p>`;
}

// Builder settings live here so they survive closing and reopening the sheet.
ui.build = { mode: 'auto', unit: 'sets', sets: 18, minutes: 60, muscles: [], seed: 0, error: null, plan: null, budget: 0 };

function buildBudget() {
  const b = ui.build;
  // No measured pace yet: real rests on big lifts and warm-ups make sets take longer.
  const p = paceFromHistory(state.workouts, state.settings.defaultRest);
  return b.unit === 'sets' ? b.sets : setsForMinutes(b.minutes, hasPaceHistory(state.workouts) ? p : Math.round(p * 1.2));
}

// Muscles your plan trains tomorrow (0.5) and the day after (0.75): the
// builder goes easy on them so those days aren't hurt.
function soonMuscles() {
  if (!state.plan || isPaused(state.plan)) return {};
  const out = {};
  const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  try {
    for (const d of planUpcoming().days) {
      const f = d.date === day(1) ? 0.5 : d.date === day(2) ? 0.75 : null;
      if (f == null || d.kind !== 'train' || !d.session) continue;
      for (const it of d.session.items) out[it.muscle] = Math.min(out[it.muscle] ?? 1, f);
    }
  } catch { /* no plan week yet */ }
  return out;
}

function runBuild() {
  const b = ui.build;
  const budget = buildBudget();
  const gear = gearOf(currentSetup());
  const gp = gearPool(gear);
  const plan = buildWorkout({
    workouts: state.workouts, lookup: exercise, exercises: gp.exercises, budget, mode: b.mode, muscles: b.muscles,
    weeklyTarget: state.settings.weeklyTarget, ignored: state.settings.ignoredRegions, snoozed: state.settings.neglectSnooze,
    seed: b.seed, usage: gp.usage, exclude: blocked(), maxSets: maxSetsPref(),
    level: state.plan?.profile?.level || null,
    muscleTargets: state.plan ? weeklyTargets(state.plan.profile, state.plan.volume, pace(), state.plan.splitId) : null,
    soon: soonMuscles(),
  });
  // Picked muscles this equipment can't train (fewer than 2 lifts fit).
  const gearMissing = gear && b.mode === 'pick' ? b.muscles.filter(m => gp.exercises.filter(e => e.muscle === m).length < 2) : [];
  if (plan.error) { b.error = { ...plan, gearMissing }; b.plan = null; openSheet({ type: 'build' }); return; }
  plan.gear = gear;
  plan.gearMissing = gearMissing;
  b.error = null;
  b.plan = plan;
  b.budget = budget;
  openSheet({ type: 'buildPreview' });
}

const regionOptions = muscle => `<option value="">Whole muscle</option>${regionsOf(muscle).map(r => `<option value="${r}">${REGIONS[r].name}</option>`).join('')}`;

const SPLIT_ICONS = ['💪', '🦵', '🏋️', '🔥', '⚡', '🎯', '🦍', '🚀', '🧱', '🏃', '🤸', '⭐'];
const SPLIT_COLORS = ['#9b8cff', '#ff9447', '#3ed4ff', '#ff5f9e', '#c4f542', '#ffc24b', '#5ee0a0', '#ff5f6d'];

const lastWorkoutOf = id => [...state.workouts].sort((a, b) => b.date.localeCompare(a.date)).find(w => w.dayType === id);
function tplCount(splitId) {
  const n = state.templates.filter(t => t.splitId === splitId).length;
  return n ? `${n} template${n > 1 ? 's' : ''}` : 'No templates';
}
// Template exercises from a workout, keeping order and supersets.
const tplExercises = w => w.exercises.map(e => ({ exId: e.exId, ...(e.group ? { group: e.group } : {}) }));

function sheetHtml() {
  const s = ui.sheet;
  switch (s.type) {
    case 'build': {
      const b = ui.build;
      const pace = paceFromHistory(state.workouts, state.settings.defaultRest);
      const budget = buildBudget();
      const saved = state.templates.filter(t => t.splitId === CUSTOM_SPLIT.id);
      const seg = (act, cur, items) => `<div class="seg">${items.map(([v, l]) => `<button data-act="${act}" data-v="${v}" class="${cur === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      let err = '';
      if (b.error?.error === 'noMuscles') err = `<div class="banner info"><div>${b.error.gearMissing?.length ? `${esc(b.error.gearMissing.map(m => MUSCLES[m]).join(', '))}: not enough exercises with this equipment. Pick other muscles or edit the setup.` : 'Pick at least one muscle.'}</div></div>`;
      const setup = currentSetup();
      if (b.error?.error === 'tooSmall') {
        err = b.error.fit
          ? `<div class="banner info"><div>${b.muscles.length} muscles need at least ${b.muscles.length * 4} sets (2 exercises × 2 sets each).</div>
              <div class="banner-btns"><button data-act="bRaise">Raise to ${b.muscles.length * 4} sets</button><button data-act="bKeepTop">Keep top ${b.error.fit}</button></div></div>`
          : `<div class="banner info"><div>A workout needs at least 4 sets.</div></div>`;
      }
      return `<h2>${CUSTOM_SPLIT.icon} Build today's workout</h2>
        <div class="field"><span>Muscles</span>${seg('bMode', b.mode, [['auto', 'Auto'], ['pick', 'Pick muscles']])}</div>
        ${b.mode === 'auto'
          ? `<p class="muted small" style="margin-top:-4px">Picks what you need most today: muscles behind on weekly sets, neglected areas, and how rested you are.</p>`
          : `<div class="chips">${Object.entries(MUSCLES).map(([k, n]) => `<button data-act="bMuscle" data-v="${k}" class="${b.muscles.includes(k) ? 'on' : ''}">${n}</button>`).join('')}</div>`}
        <div class="field"><span>Equipment</span><div class="chips">${gearSetups().map(g => `<button data-act="gearPick" data-v="${g.id}" class="${g.id === setup.id ? 'on' : ''}">${esc(g.name)}</button>`).join('')}${setup.id !== 'full' ? `<button data-act="gearEdit" data-id="${setup.id}">✎ Edit</button>` : ''}<button data-act="gearEdit">+ New setup</button></div></div>
        ${setup.id !== 'full' ? `<p class="muted small" style="margin-top:-4px">${esc(gearSummary(setup))}. Only lifts you can do with this are picked.</p>` : ''}
        <div class="field"><span>Volume</span>${seg('bUnit', b.unit, [['sets', 'Sets'], ['min', 'Minutes']])}</div>
        <div class="plates-weight">
          <button data-act="bStep" data-d="-1" aria-label="Less">−</button>
          <div><b>${b.unit === 'sets' ? b.sets : b.minutes}</b><span>${b.unit === 'sets' ? 'working sets' : 'minutes'}</span></div>
          <button data-act="bStep" data-d="1" aria-label="More">+</button>
        </div>
        <p class="muted small" style="text-align:center">${b.unit === 'min' ? `≈ ${budget} sets at your pace (${pace}s per set)` : `≈ ${Math.round((budget * pace) / 60)} min at your pace`}</p>
        ${err}
        <button class="btn primary" data-act="doBuild">Build workout</button>
        ${saved.length ? `<div class="section-title">Saved builds</div><div class="tpl-list">${saved.map(t => `
          <div class="tpl" style="--c:${CUSTOM_SPLIT.color}">
            <button class="tpl-main" data-act="startTemplate" data-id="${t.id}"><b>${esc(t.name)}</b><small>${t.exercises.length} exercises · ${esc(t.exercises.map(e => exercise(e.exId).name).join(', '))}</small></button>
            <button class="tpl-edit" data-act="tplEdit" data-id="${t.id}">Edit</button>
          </div>`).join('')}</div>` : ''}`;
    }
    case 'gearEdit': {
      const d = s.draft;
      return `<h2>${s.id ? 'Edit setup' : 'New equipment setup'}</h2>
        <p class="muted small">For "Build today's workout" only. Weekly plans always use the full gym.</p>
        <label class="field"><span>Name</span><input id="gearName" value="${esc(d.name)}" placeholder="e.g. Apartment gym" autocomplete="off"></label>
        <div class="field"><span>Quick pick</span><div class="seg"><button data-act="gearQuick" data-v="free">Free weights only</button><button data-act="gearQuick" data-v="all">Everything</button></div></div>
        <div class="field"><span>What this gym has</span><div class="chips">${GEAR.map(([k, l]) => `<button data-act="gearToggle" data-v="${k}" class="${d.gear.includes(k) ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <p class="muted small">Bodyweight exercises on the floor are always included.</p>
        <label class="field"><span>Heaviest dumbbell (${wu()}, optional)</span><input id="gearMaxDb" inputmode="decimal" value="${esc(d.maxDbTxt)}" placeholder="No limit"></label>
        <p class="muted small" style="margin-top:-4px">If a lift needs more, you get that dumbbell with more reps instead.</p>
        <div class="stack"><button class="btn primary" data-act="gearSave">Save</button>${s.id ? '<button class="btn" data-act="gearDelete">Delete setup</button>' : ''}<button class="btn ghost" data-act="buildSheet">Cancel</button></div>`;
    }
    case 'buildPreview': {
      const p = ui.build.plan;
      const pace = paceFromHistory(state.workouts, state.settings.defaultRest);
      // Same numbers the workout will show: each lift's fatigue from the ones before it.
      const probe = { exercises: p.items.map(x => ({ exId: x.exId, sets: Array.from({ length: x.sets }, () => ({})) })) };
      const rows = p.items.map((it, i) => {
        const ex = exercise(it.exId);
        const sug = capFor(suggestionFor(ex, fatigueAt(probe, i, true)), ex, p.gear?.maxDb);
        const rel = !sug && relatedStart(ex);
        const guess = rel && swapWeight(rel.ex, ex, rel.weight, increment(ex));
        const load = sug ? `${weightLabel(ex, sug.weight)} × ${sug.reps[0]}` : guess ? `start around ${weightLabel(ex, guess)} (from ${rel.ex.name})` : 'new — find your weight';
        return `<div class="bp-row">
          <div class="bp-main">
            <span class="tag">${EQUIP_ICON[ex.equipment] || ''}${MUSCLES[it.muscle]}</span>
            <b>${esc(ex.name)}</b>
            <small>${it.sets} sets · ${esc(load)}</small>
            <small class="bp-why">${esc(it.reason)}${it.isNew ? ' · new for you' : ''}</small>
          </div>
          <div class="bp-tools"><button data-act="bpSwap" data-i="${i}" aria-label="Swap exercise">↻</button><button data-act="bpRemove" data-i="${i}" aria-label="Remove exercise">✕</button></div>
        </div>`;
      }).join('');
      const short = p.totalSets < ui.build.budget
        ? `<p class="muted small">${p.totalSets} of ${ui.build.budget} sets: each muscle is at about 10 sets, the most that still pays off in one workout. Add a muscle to use the rest.</p>` : '';
      return `<h2>Today's workout</h2>
        <p class="muted small" style="margin-top:-6px">${p.totalSets} sets · ≈ ${Math.round((p.totalSets * pace) / 60)} min · ${esc(p.muscles.map(m => MUSCLES[m]).join(', '))}</p>
        ${p.gear ? `<p class="muted small">Equipment: ${esc(p.gear.name)}. Swaps and added lifts stick to it during the workout.</p>` : ''}
        ${p.gearMissing?.length ? `<p class="muted small">Left out (not enough exercises with this equipment): ${esc(p.gearMissing.map(m => MUSCLES[m]).join(', '))}.</p>` : ''}
        ${short}
        <div class="bp-list">${rows || '<div class="empty">Everything was removed.</div>'}</div>
        <div class="stack" style="margin-top:14px">
          <button class="btn primary" data-act="bpStart" ${p.items.length ? '' : 'disabled style="opacity:.5"'}>Start workout</button>
          <div class="row"><button class="btn" data-act="bpRegen">↻ Regenerate</button><button class="btn" data-act="bpBack">Change settings</button></div>
          <div class="row" style="align-items:flex-end">
            <label class="field" style="margin:0"><span>Save as template</span><input id="bpName" placeholder="e.g. Arms & shoulders" autocomplete="off"></label>
            <button class="btn" style="flex:0 0 80px" data-act="bpSave">Save</button>
          </div>
        </div>`;
    }
    case 'start': {
      const sp = dayType(s.day);
      const tpls = state.templates.filter(t => t.splitId === s.day);
      const last = lastWorkoutOf(s.day);
      return `<h2>${sp.icon} ${esc(sp.name)}</h2>
        ${tpls.length
          ? `<div class="tpl-list">${tpls.map(t => `
            <div class="tpl" style="--c:${sp.color}">
              <button class="tpl-main" data-act="startTemplate" data-id="${t.id}"><b>${esc(t.name)}</b><small>${t.exercises.length} exercises · ${esc(t.exercises.map(e => exercise(e.exId).name).join(', '))}</small></button>
              <button class="tpl-edit" data-act="tplEdit" data-id="${t.id}">Edit</button>
            </div>`).join('')}</div>`
          : `<p class="muted small">Tip: save a workout as a template to start it in one tap next time.</p>`}
        <div class="stack" style="margin-top:14px">
          ${last ? `<button class="btn ${tpls.length ? '' : 'primary'}" data-act="startRepeat">Repeat last time (${relDays(last.date)})</button>` : ''}
          <button class="btn" data-act="startEmpty">Start empty</button>
          <button class="btn ghost" data-act="tplNew" data-split="${s.day}">+ New template</button>
        </div>`;
    }
    case 'splits': {
      const vis = visibleSplits();
      const hid = state.splits.filter(x => x.hidden);
      return `<h2>Your splits</h2>
        <div class="split-list">${vis.map((x, i) => `
          <div class="split-row" style="--c:${x.color}">
            <span class="day-ico sm">${x.icon}</span>
            <div class="sr-txt"><b>${esc(x.name)}</b><small>${tplCount(x.id)}</small></div>
            <button data-act="splitMove" data-id="${x.id}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
            <button data-act="splitMove" data-id="${x.id}" data-d="1" ${i === vis.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
            <button data-act="splitEdit" data-id="${x.id}">Edit</button>
          </div>`).join('')}</div>
        <button class="btn primary" style="margin-top:12px" data-act="splitEdit">+ New split</button>
        ${hid.length ? `<div class="section-title">Removed</div><div class="split-list">${hid.map(x => `
          <div class="split-row off"><span class="day-ico sm">${x.icon}</span><div class="sr-txt"><b>${esc(x.name)}</b><small>Hidden · past workouts kept</small></div>
          <button data-act="splitRestore" data-id="${x.id}">Restore</button></div>`).join('')}</div>` : ''}`;
    }
    case 'splitEdit': {
      const d = s.draft;
      return `<h2>${s.id ? 'Edit split' : 'New split'}</h2>
        <label class="field"><span>Name</span><input id="spName" value="${esc(d.name)}" placeholder="e.g. Push, Arms, Full body" autocomplete="off"></label>
        <div class="field"><span>Icon</span><div class="chips icons">${SPLIT_ICONS.map(ic => `<button data-act="spIcon" data-v="${ic}" class="${d.icon === ic ? 'on' : ''}">${ic}</button>`).join('')}</div></div>
        <div class="field"><span>Color</span><div class="swatches">${SPLIT_COLORS.map(c => `<button data-act="spColor" data-v="${c}" class="${d.color === c ? 'on' : ''}" style="--sw:${c}" aria-label="Color ${c}"></button>`).join('')}</div></div>
        <div class="field"><span>Muscles — these decide which exercises get suggested</span>
          <div class="chips">${Object.entries(MUSCLES).map(([k, n]) => `<button data-act="spMuscle" data-v="${k}" class="${d.muscles.includes(k) ? 'on' : ''}">${n}</button>`).join('')}</div></div>
        ${s.id ? `<div class="section-title">Templates</div>
          ${state.templates.filter(t => t.splitId === s.id).map(t => `<div class="split-row"><div class="sr-txt"><b>${esc(t.name)}</b><small>${t.exercises.length} exercises</small></div><button data-act="tplEdit" data-id="${t.id}">Edit</button></div>`).join('') || '<p class="muted small">No templates yet.</p>'}
          <button class="btn ghost" style="margin-top:8px" data-act="tplNew" data-split="${s.id}">+ New template</button>` : ''}
        <div class="stack" style="margin-top:16px">
          <button class="btn primary" data-act="spSave">Save split</button>
          ${s.id ? `<button class="btn danger" data-act="spRemove">Remove split</button>` : ''}
        </div>`;
    }
    case 'tplEdit': {
      const d = s.draft;
      const sp = dayType(d.splitId);
      const groupsOrder = [...sp.muscles, ...Object.keys(MUSCLES).filter(m => !sp.muscles.includes(m))];
      const opts = groupsOrder.map(m => {
        const list = allExercises().filter(x => x.muscle === m).sort((a, b) => a.name.localeCompare(b.name));
        return list.length ? `<optgroup label="${MUSCLES[m]}">${list.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</optgroup>` : '';
      }).join('');
      return `<h2>${s.id ? 'Edit template' : 'New template'}</h2>
        <p class="muted small" style="margin-top:-6px">${sp.icon} ${esc(sp.name)} · order here is the order you'll do them</p>
        <label class="field"><span>Name</span><input id="tplName" value="${esc(d.name)}" placeholder="e.g. Back first" autocomplete="off"></label>
        <div class="tpl-ex">${d.exercises.length ? d.exercises.map((e, i) => `
          <div class="tpl-row">
            <span class="n">${i + 1}</span>
            <span class="nm">${esc(exercise(e.exId).name)}${e.group ? ' <em>🔗 superset</em>' : ''}</span>
            <button data-act="tplMove" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''} aria-label="Move up">↑</button>
            <button data-act="tplMove" data-i="${i}" data-d="1" ${i === d.exercises.length - 1 ? 'disabled' : ''} aria-label="Move down">↓</button>
            <button data-act="tplRemove" data-i="${i}" aria-label="Remove">✕</button>
          </div>`).join('') : '<p class="muted small">No exercises yet — add some below.</p>'}</div>
        <div class="row" style="margin-top:10px;align-items:center">
          <select id="tplAdd" class="ex-select" style="margin:0">${opts}</select>
          <button class="btn" style="flex:0 0 76px" data-act="tplAddEx">Add</button>
        </div>
        <div class="stack" style="margin-top:16px">
          <button class="btn primary" data-act="tplSave">Save template</button>
          ${s.id ? `<button class="btn danger" data-act="tplDelete">Delete template</button>` : ''}
        </div>`;
    }
    case 'saveTpl': {
      const w = state.activeWorkout;
      const cur = w.templateId && state.templates.find(t => t.id === w.templateId);
      return `<h2>Save as template</h2>
        <p class="muted small">Saves these ${w.exercises.length} exercises in this order${w.exercises.some(e => e.group) ? ', including supersets' : ''}. Weights aren't saved — the app suggests those fresh each time.</p>
        ${cur ? `<button class="btn primary" data-act="tplUpdateFromWorkout">Update “${esc(cur.name)}”</button><div class="section-title">Or save as a new one</div>` : ''}
        <label class="field"><span>Template name</span><input id="newTplName" placeholder="e.g. Back first" autocomplete="off"></label>
        <button class="btn ${cur ? '' : 'primary'}" data-act="tplSaveFromWorkout">Save new template</button>`;
    }
    case 'picker':
      return `<h2>Add exercise</h2>
        <input class="search" id="pickerSearch" placeholder="Search, e.g. incline plate, pin row, smith squat" autocomplete="off" value="${esc(ui.pickQuery || '')}">
        <div id="pickFilters">${pickFiltersHtml()}</div>
        ${workoutGear() ? `<button class="btn ghost" style="margin:6px 0" data-act="pickAllGear">${ui.pickAllGear ? `Only ${esc(workoutGear().name)} equipment` : 'Show all equipment'}</button>` : ''}
        <div id="pickerList">${pickerList(ui.pickQuery || '')}</div>
        <button class="btn ghost" style="margin-top:14px" data-act="customSheet">+ Custom exercise</button>`;
    case 'custom': {
      const m0 = dayType(state.activeWorkout?.dayType)?.muscles[0] || 'chest';
      return `<h2>Custom exercise</h2>
        <label class="field"><span>Name</span><input id="cName" placeholder="e.g. Machine Pullover" autocomplete="off"></label>
        <div id="cMatches"></div>
        <label class="field"><span>Muscle</span><select id="cMuscle">${Object.entries(MUSCLES).map(([k, v]) => `<option value="${k}" ${m0 === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
        <label class="field"><span>Main area it works</span><select id="cRegion">${regionOptions(m0)}</select></label>
        <label class="field"><span>Equipment</span><select id="cEquip">${Object.entries(EQUIPMENT).map(([k, v]) => `<option value="${k}">${v.name}</option>`).join('')}</select></label>
        <label class="check-field"><input type="checkbox" id="cCompound"> Compound lift (multi-joint, 6–12 reps)</label>
        <button class="btn primary" data-act="saveCustom">Add exercise</button>`;
    }
    case 'rest': {
      const cur = restFor(s.exId);
      return `<h2>Rest timer</h2><p class="muted">${esc(exercise(s.exId).name)}</p>
        <div class="chips">${[45, 60, 90, 120, 150, 180, 240].map(v => `<button data-act="setRest" data-v="${v}" class="${v === cur ? 'on' : ''}">${v < 60 ? v + 's' : v / 60 + ' min'}</button>`).join('')}</div>
        <label class="field"><span>Custom (seconds)</span><input id="restCustom" inputmode="numeric" value="${cur}"></label>
        <button class="btn primary" data-act="setRestCustom">Save</button>`;
    }
    case 'finish': {
      const w = state.activeWorkout;
      const done = w.exercises.reduce((n, e) => n + e.sets.filter(x => x.done && x.reps > 0 && !x.warmup).length, 0);
      const vol = w.exercises.reduce((sum, e) => sum + sessionVolume(exercise(e.exId), e.sets.filter(x => x.done && x.reps > 0 && !x.warmup), w.startedAt), 0);
      const mins = Math.round((Date.now() - new Date(w.startedAt).getTime()) / 60000);
      const prs = workoutPRs(w);
      const undone = w.exercises.reduce((n, e) => n + e.sets.filter(x => !x.done).length, 0);
      const typed = w.exercises.reduce((n, e) => n + e.sets.filter(x => !x.done && x.reps > 0 && (x.weight != null || isBW(exercise(e.exId)))).length, 0);
      return `<h2>Finish workout?</h2>
        <div class="stats">
          <div class="stat"><b>${mins}</b><span>minutes</span></div>
          <div class="stat"><b>${done}</b><span>sets</span></div>
          <div class="stat"><b>${dispW(vol).toLocaleString()}</b><span>${wu()} volume</span></div>
        </div>
        ${prs.length ? `<div class="card pr-list"><div class="muted small">🎉 New strength PRs</div>${prs.map(p => `<div class="pr"><span>${esc(p.name)}</span><b>${Math.round(p.now)} e1RM</b></div>`).join('')}</div>` : ''}
        ${undone ? `<p class="muted small">${undone} unticked set${undone > 1 ? 's' : ''} won't be saved.</p>` : ''}
        ${typed ? `<button class="btn" data-act="finishTyped">Tick the ${typed} set${typed > 1 ? 's' : ''} you filled in, then save</button>` : ''}
        <div class="stack">
          <button class="btn primary" data-act="finish" ${done ? '' : 'disabled style="opacity:.5"'}>Save workout</button>
          <button class="btn" data-act="closeSheet">Keep going</button>
          <button class="btn danger" data-act="discard">Discard workout</button>
        </div>`;
    }
    case 'exmenu': {
      const e = state.activeWorkout.exercises[s.ei];
      const ex = exercise(e.exId);
      const last = state.activeWorkout.exercises.length - 1;
      const tile = (act, icon, label, extra = '') => `<button data-act="${act}" ${extra}><span>${icon}</span>${label}</button>`;
      return `<h2 class="exm-title">${esc(ex.name)}</h2>
        <p class="exm-sub">${esc(musclesLine(ex))}</p>
        <label class="exm-note"><span>📝</span><input id="exNote" value="${esc(exSetting(e.exId, 'note') || '')}" placeholder="Add a note (seat height, grip…)" autocomplete="off"></label>
        <div class="exm-tiles">
          ${tile('swapSheet', '🔄', 'Swap')}
          ${tile('supersetSheet', '🔗', e.group ? 'Superset ✓' : 'Superset')}
          ${tile('addWarmups', '🔥', 'Warm-ups')}
          ${tile('moveEx', '⬆️', 'Move up', `data-d="-1" ${s.ei === 0 ? 'disabled' : ''}`)}
          ${tile('moveEx', '⬇️', 'Move down', `data-d="1" ${s.ei === last ? 'disabled' : ''}`)}
          ${tile('howtoOpen', '📖', 'How to', `data-id="${e.exId}"`)}
        </div>
        <div class="exm-head">Something wrong?</div>
        <div class="menu-list">
          <button data-act="hurtSheet"><span>🤕</span>This hurt<i>›</i></button>
          ${isTimed(ex) ? '' : resetOf(e.exId) ? `<button data-act="undoFormReset" data-id="${e.exId}"><span>↩️</span>Undo form reset (${relDays(resetOf(e.exId).at)})</button>` : `<button data-act="formResetSheet"><span>🎯</span>Go lighter to fix my form<i>›</i></button>`}
          <button data-act="notAtGym"><span>🚫</span>My gym doesn't have this</button>
          ${state.plan ? ((state.plan.excluded || []).includes(e.exId) ? `<button data-act="planAgain" data-id="${e.exId}"><span>↺</span>Plan this lift again</button>` : `<button data-act="neverPlan"><span>⛔</span>Don't plan this lift again</button>`) : ''}
        </div>
        <div class="menu-list">
          <button data-act="exSettings"><span>⚙️</span>Lift settings<i>›</i></button>
          <button class="danger" data-act="removeExMenu"><span>🗑</span>Remove exercise</button>
        </div>`;
    }
    case 'exsettings': {
      const e = state.activeWorkout.exercises[s.ei];
      const ex = exercise(e.exId);
      const inc = increment(ex);
      const steps = stepChoices(U());
      const starred = stars().includes(e.exId);
      return `<h2>${esc(ex.name)}: settings</h2>
        <div class="field"><span>Weight step (your gym's real jumps)</span>
          <div class="chips">${steps.map(v => `<button data-act="setStep" data-v="${v}" class="${Math.abs(inc - v) < 1e-6 ? 'on' : ''}">${fmtW(v)} ${wu()}</button>`).join('')}${steps.some(v => Math.abs(inc - v) < 1e-6) ? '' : `<button class="on">${fmtW(inc)} ${wu()}</button>`}</div>
        </div>
        ${isBW(ex) || isAssist(ex) || isTimed(ex) ? '' : `<div class="field" style="margin-top:16px"><span>Heaviest weight this ${ex.equipment === 'dumbbell' ? 'dumbbell rack' : ex.equipment === 'barbell' ? 'lift' : 'machine'} goes to</span>
          <div class="row"><input id="exMax" inputmode="decimal" value="${exSetting(e.exId, 'maxWeight') ? fmtW(toDisplay(exSetting(e.exId, 'maxWeight'), U())) : ''}" placeholder="No limit (${wu()})"><button class="btn" style="flex:0 0 80px" data-act="saveMax">Save</button></div>
          <small class="muted">Once you reach it, the app adds reps instead of weight.</small></div>`}
        <div class="menu-list">
          <button data-act="star" data-id="${e.exId}"><span>${starred ? '★' : '☆'}</span>${starred ? 'Starred: at my gym' : 'Star: at my gym'}</button>
          ${ex.custom ? `<button data-act="matchSheet" data-id="${ex.id}"><span>🔗</span>Match to a library exercise<i>›</i></button>` : historyFor(ex.id, { all: true }).length ? `<button data-act="moveSheet" data-id="${ex.id}"><span>↔️</span>Move past history to another exercise<i>›</i></button>` : ''}
        </div>
        <button class="btn ghost" style="margin-top:12px" data-act="exMenuBack">Back</button>`;
    }
    case 'formreset': {
      const e = state.activeWorkout.exercises[s.ei];
      const ex = exercise(e.exId);
      const hist = historyFor(e.exId, { all: true }).filter(h => workingSets(h).length);
      const old = hist.length ? workWeightOf(workingSets(hist.at(-1))) : 0;
      const start = old > 0 && !isBW(ex) && !isAssist(ex) ? snapToStep(old * RESET_FRACTION, increment(ex)) : 0;
      return `<h2>Go lighter to fix your form</h2>
        <p>Cheated reps move weight, not muscle: growth comes from tension on the target muscle through a full range of motion. Going lighter to do it right is the better path.</p>
        <p class="muted small">From today, this lift starts fresh: goals, stall checks, plan reviews and PRs only count your clean-form sessions, so the lighter weight isn't treated as lost strength. Your old sessions stay in your history and show faded on the chart.</p>
        ${start ? `<p class="muted small">Start around <b>${esc(weightLabel(ex, start))}</b> (about 20% under ${esc(weightLabel(ex, old))}). Use the full range, lower under control, and stop with about 2 reps left. Your first set sets the rest.</p>` : '<p class="muted small">Pick a weight you can move through the full range under control, and stop with about 2 reps left. Your first set sets the rest.</p>'}
        <div class="stack"><button class="btn primary" data-act="formReset">Reset this lift</button><button class="btn" data-act="closeSheet">Cancel</button></div>`;
    }
    case 'swap': {
      const e = state.activeWorkout.exercises[s.ei];
      const ex = exercise(e.exId);
      const m = s.muscle ?? ex.muscle;
      const chip = (v, l) => `<button data-act="swapMuscle" data-v="${v}" class="${m === v ? 'on' : ''}">${l}</button>`;
      return `<h2>Swap ${esc(ex.name)}</h2>
        <p class="muted small">${e.sets.some(x => x.done) ? 'Your logged sets stay — the new lift is added below.' : 'Pick any muscle. Same-muscle lifts get a rough starting weight.'}</p>
        <input class="search" id="swapSearch" placeholder="Search any exercise" autocomplete="off" value="${esc(s.q || '')}">
        <div class="chip-row">${chip(ex.muscle, `${MUSCLES[ex.muscle]} (same)`)}${chip('', 'Any muscle')}${Object.entries(MUSCLES).filter(([k]) => k !== ex.muscle).map(([k, n]) => chip(k, n)).join('')}</div>
        ${workoutGear() ? `<button class="btn ghost" style="margin:6px 0" data-act="swapAllGear">${s.allGear ? `Only ${esc(workoutGear().name)} equipment` : 'Show all equipment'}</button>` : ''}
        <div id="swapList">${swapListHtml()}</div>`;
    }
    case 'superset': {
      const w = state.activeWorkout;
      const e = w.exercises[s.ei];
      const others = w.exercises.map((x, i) => ({ x, i })).filter(({ x }) => x !== e && (!e.group || x.group !== e.group));
      return `<h2>Superset with…</h2>
        <p class="muted small">Do one set of each back to back. Rest starts after the round.</p>
        ${e.group ? '<button class="btn" style="margin-bottom:10px" data-act="unSuperset">✂️ Remove from superset</button>' : ''}
        ${others.length ? others.map(({ x, i }) => `<button class="pick" data-act="doSuperset" data-i="${i}"><span>${esc(exercise(x.exId).name)}</span><span class="muted">${x.group ? 'in superset ' + groupLetter(w, x.group) : ''}</span></button>`).join('') : '<div class="empty">Add another exercise first.</div>'}`;
    }
    case 'share':
      return `<h2>Share workout</h2>
        <img class="share-preview" src="${s.url}" alt="Workout summary card">
        <button class="btn primary" data-act="doShare">Share image</button>`;
    case 'healthImport':
      return `<h2>Import from Apple Health</h2>
        <ol class="steps">
          <li>Open the <b>Health</b> app, tap your profile picture, then <b>Export All Health Data</b>.</li>
          <li>Save the file to <b>Files</b>, open it there and tap the zip to unzip it.</li>
          <li>Come back here and pick <b>export.xml</b> from the unzipped folder.</li>
        </ol>
        <p class="muted small">Brings in bodyweight, body fat and waist readings. Days you've already logged here are kept as they are. Big exports can take a minute.</p>
        <label class="btn primary">Choose export.xml<input type="file" id="healthFile" accept=".xml,text/xml,application/xml" hidden></label>
        <div id="importProg" class="muted small" style="margin-top:10px"></div>`;
    case 'photo':
      return `<h2>${fmtDate(s.date + 'T12:00:00')}</h2>
        <img class="photo-full" src="${s.url}" alt="Progress photo">
        <div class="row" style="margin-top:12px">
          <button class="btn" data-act="comparePick">Compare…</button>
          <button class="btn danger" data-act="deletePhoto">Delete</button>
        </div>`;
    case 'compare':
      return `<h2>Compare</h2>
        <div class="compare">${s.items.map(p => `<figure><img src="${p.url}" alt=""><figcaption>${fmtDate(p.date + 'T12:00:00')}</figcaption></figure>`).join('')}</div>
        <p class="muted small" style="text-align:center">${Math.round(Math.abs(new Date(s.items[1].date) - new Date(s.items[0].date)) / DAY)} days apart</p>`;
    case 'plates': {
      const pu = wu();
      const total = Math.round(toDisplay(s.weight, U()) * 100) / 100;
      const { plates, leftover } = platesFor(total, s.bar, pu);
      const under = total < s.bar;
      return `<h2>Plate calculator</h2><p class="muted">${esc(exercise(s.exId).name)}</p>
        <div class="plates-weight">
          <button data-act="platesStep" data-d="-1" aria-label="Less weight">−</button>
          <div><b>${fmtW(s.weight)}</b><span>${pu} total</span></div>
          <button data-act="platesStep" data-d="1" aria-label="More weight">+</button>
        </div>
        <div class="plates-view">${platesSvg(plates, pu)}</div>
        <p class="plates-list">${under ? `Less than the ${s.bar} ${pu} bar.` : plates.length ? `Each side: <b>${plates.join(' + ')}</b>` : 'Empty bar'}${leftover ? ` <span class="muted">(${leftover} ${pu} can't be loaded)</span>` : ''}</p>
        <div class="field"><span>Bar</span>
          <div class="chips">${[...PLATE_SETS[pu].bars, [0, 'No bar (machine)']].map(([v, l]) => `<button data-act="platesBar" data-v="${v}" class="${s.bar === v ? 'on' : ''}">${l}</button>`).join('')}</div>
        </div>`;
    }
    case 'match': {
      const c = exercise(s.fromId);
      if (s.move) {
        return `<h2>↔️ Move history of ${esc(c.name)}</h2>
        <p class="muted small">Logged it under the wrong exercise? Pick the one it really was. Next you choose which workouts to move.</p>
        <input class="search" id="matchSearch" placeholder="Search, e.g. plate chest press" autocomplete="off" value="${esc(ui.matchQ || '')}">
        <div id="matchList">${matchListHtml()}</div>`;
      }
      return `<h2>🔗 Match "${esc(c.name)}"</h2>
        <p class="muted small">Pick the library exercise it really is. Its sets, note, weight step and template spots move over, so suggestions and progress carry on.</p>
        <input class="search" id="matchSearch" placeholder="Search, e.g. incline plate press" autocomplete="off" value="${esc(ui.matchQ || '')}">
        <div id="matchList">${matchListHtml()}</div>`;
    }
    case 'moveConfirm': {
      const from = exercise(s.fromId);
      const to = exercise(s.toId);
      const list = [...state.workouts].filter(w => w.exercises.some(e => e.exId === s.fromId)).sort((a, b) => b.date.localeCompare(a.date));
      const n = list.filter(w => s.pick.includes(w.id)).length;
      return `<h2>Move to ${esc(to.name)}</h2>
        <p class="muted small">Tick the workouts that were really ${esc(to.name)}. Unticked ones stay as ${esc(from.name)}.</p>
        <div class="row" style="margin-bottom:8px"><button class="btn" data-act="moveAll" data-v="1">Select all</button><button class="btn" data-act="moveAll" data-v="0">Select none</button></div>
        <div class="move-list">${list.map(w => {
          const sets = w.exercises.filter(e => e.exId === s.fromId).flatMap(e => e.sets);
          return `<button class="move-row ${s.pick.includes(w.id) ? 'on' : ''}" data-act="moveToggle" data-id="${w.id}"><span class="tick">${s.pick.includes(w.id) ? '✓' : ''}</span>
            <span><b>${fmtDate(w.date)}</b><small>${esc(setsSummary(from, sets))}</small></span></button>`;
        }).join('')}</div>
        <div class="stack" style="margin-top:12px"><button class="btn primary" data-act="moveDo" ${n ? '' : 'disabled style="opacity:.5"'}>Move ${n} workout${n === 1 ? '' : 's'}</button>
          <button class="btn" data-act="moveBack">Pick a different exercise</button></div>
        <p class="muted small">You can undo right after.</p>`;
    }
    case 'exInfo': {
      const ex = exercise(s.exId);
      return `<h2>${esc(ex.name)}</h2>
        <p class="muted small" style="margin-top:-6px">${EQUIP_ICON[ex.equipment] || ''} ${esc(EQUIPMENT[ex.equipment]?.name || '')} · ${MUSCLES[ex.muscle]} · ${ex.compound ? 'compound' : 'isolation'}${ex.unilateral ? ' · one side at a time' : ''}</p>
        ${worksHtml(ex)}
        ${tipsHtml(ex)}
        <div class="stack" style="margin-top:14px"><button class="btn" data-act="howtoOpen" data-id="${ex.id}">📖 How to do it</button>${state.activeWorkout ? `<button class="btn primary" data-act="pick" data-id="${ex.id}">Add to workout</button>` : ''}
          <button class="btn" data-act="pickerBack">Back</button></div>`;
    }
    case 'matchConfirm': {
      const c = exercise(s.fromId);
      const to = exercise(s.toId);
      const p = mergePreview(state, s.fromId);
      const parts = [`${p.workouts} workout${p.workouts === 1 ? '' : 's'} (${p.sets} sets)`];
      if (p.templates) parts.push(`${p.templates} template${p.templates === 1 ? '' : 's'}`);
      if (p.inPlan) parts.push('your weekly plan');
      return `<h2>Match to ${esc(to.name)}?</h2>
        <div class="match-box"><div><small>Your custom exercise</small><b>${esc(c.name)}</b></div><span>→</span><div><small>Library</small><b>${esc(to.name)}</b></div></div>
        ${worksHtml(to)}
        <p class="muted small">Moves ${parts.join(', ')} to ${esc(to.name)}, then removes "${esc(c.name)}". You can undo right after.</p>
        <div class="stack"><button class="btn primary" data-act="matchDo">Match and move history</button>
          <button class="btn" data-act="matchBack">Pick a different one</button></div>`;
    }
    case 'shareLink':
      return `<h2>👥 Train together</h2>
        <p class="muted small">Send this link to your training partner. It opens the same workout on their phone, with their own weights and history. Their own weekly plan stays on track.</p>
        <input class="search" id="shareLinkBox" readonly value="${esc(s.url)}">
        <div class="stack"><button class="btn primary" data-act="copyShareLink">Copy link</button></div>`;
    case 'join': {
      const j = ui.join;
      const busy = !!state.activeWorkout;
      return `<h2>👥 Train together</h2>
        <p class="muted small" style="margin-top:-6px">${esc(j.name)} · ${j.resolved.exercises.length} exercises</p>
        <div class="join-list">${j.resolved.exercises.map(e => `<div class="join-row"><b>${esc(exercise(e.exId).name)}</b><small>${e.sets} set${e.sets === 1 ? '' : 's'}${e.group ? ' · superset' : ''}</small></div>`).join('')}</div>
        ${j.resolved.swaps.length ? `<p class="muted small">Swapped for you: ${j.resolved.swaps.map(x => `${esc(exercise(x.from).name)} → ${esc(exercise(x.to).name)}`).join(', ')} (hurt or not at your gym).</p>` : ''}
        ${j.resolved.dropped.length ? `<p class="muted small">Left out (not available here): ${j.resolved.dropped.length}.</p>` : ''}
        <p class="muted small">Uses your own weights and history. It counts toward this week's sets, and your plan adjusts the rest of the week without skipping its order.</p>
        ${busy ? '<p class="muted small"><b>Finish or discard your current workout first.</b></p>' : ''}
        <div class="stack"><button class="btn primary" data-act="joinStart" ${busy ? 'disabled style="opacity:.5"' : ''}>Start this workout</button>
          <button class="btn" data-act="closeSheet">Not now</button></div>`;
    }
    case 'recover':
      return `<h2>⚠️ Your saved data couldn't be read</h2>
        <p class="muted small">The app started empty, but the unreadable copy is kept safe on this phone. Restore your latest backup file to get your workouts back.</p>
        <div class="stack"><button class="btn primary" data-act="import">Restore a backup file</button>
          <button class="btn" data-act="closeSheet">Continue for now</button></div>`;
    case 'install': {
      const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      return `<h2>📲 Add LiftLog to your Home Screen</h2>
        <p class="muted small">In a normal Safari tab, iPhone can clear a website's data after a few weeks without visits. Added to your Home Screen, LiftLog works like an app, opens full screen and keeps your data.</p>
        <ol class="steps">
          ${ios ? `<li>Tap the <b>Share</b> button <span class="share-ico">⎋</span> (the square with an arrow) at the bottom of Safari.</li>
          <li>Scroll down and tap <b>Add to Home Screen</b>.</li>
          <li>Tap <b>Add</b>, then open LiftLog from the new icon on your Home Screen.</li>`
          : `<li>Open the browser menu (⋮ or the Share button).</li><li>Tap <b>Add to Home Screen</b> or <b>Install app</b>.</li><li>Open LiftLog from the new icon.</li>`}
        </ol>
        <div class="banner info"><div><b>Already logged workouts here?</b> The Home Screen app has its own storage. First tap <b>Export backup</b> below, then open the Home Screen app and use Settings → Data → Import backup.</div></div>
        <div class="stack"><button class="btn" data-act="export">Export backup</button>
          <button class="btn primary" data-act="installDone">Got it</button></div>`;
    }
    case 'howto': {
      const ex = exercise(s.exId);
      const h = howTo(ex);
      const tab = s.tab || 'steps';
      const tabs = `<div class="seg howto-tabs">${[['steps', 'Steps'], ['fix', 'Fix it'], ['video', 'Video']].map(([v, l]) => `<button data-act="howtoTab" data-v="${v}" class="${tab === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      const back = s.back ? '<button class="btn ghost" style="margin-top:12px" data-act="howtoBack">Back</button>' : '';
      if (!h) {
        return `<h2>${esc(ex.name)}</h2>${worksHtml(ex)}<p class="muted small">No how-to for custom exercises yet. Match it to a library exercise (Settings → My gym & exercises) to get steps and fixes, or watch a demo:</p>
          <a class="btn primary" href="${videoUrl(ex)}" target="_blank" rel="noopener">▶ Watch a demo on YouTube</a>${back}`;
      }
      let body = '';
      if (tab === 'steps') {
        const tips = tipsFor(ex);
        body = `${worksHtml(ex)}<div class="howto-block"><div class="works-head">Setup</div><ul>${h.setup.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
          <div class="howto-block"><div class="works-head">How to do it</div><ol>${h.steps.map(x => `<li>${esc(x)}</li>`).join('')}</ol></div>
          <div class="howto-block"><div class="works-head">Breathing</div><p>${esc(h.breath)}</p>${h.breathSource ? `<p class="muted small">${esc(h.breathSource)}</p>` : ''}</div>
          ${tips.length ? `<div class="howto-block"><div class="works-head">Key cues</div><ul>${tips.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
          <div class="howto-block"><div class="works-head">Common mistakes</div>${h.mistakes.map(([m, fx]) => `<div class="mistake"><span class="bad">✗ ${esc(m)}</span><span class="good">✓ ${esc(fx)}</span></div>`).join('')}</div>
          ${h.research.length ? `<div class="howto-block"><div class="works-head">What studies show</div><ul>${h.research.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
          <p class="muted small">Other cues here are standard coaching technique: widely taught, but not each tested in studies. Not medical advice.</p>`;
      } else if (tab === 'fix') {
        const sym = s.sym;
        body = `<p class="muted small">What's going on? Tap one for a fix for this lift.</p>
          <div class="sym-list">${SYMPTOMS.map(([k, l]) => `<button data-act="howtoSym" data-v="${k}" class="${sym === k ? 'on' : ''}">${esc(l)}</button>`).join('')}</div>
          ${sym ? `<div class="fix-card"><p>${esc(h.fixes[sym])}</p>
            <div class="stack"><button class="btn" data-act="howtoNote">📝 Save as a note for next time</button>
            ${PAIN_SYMPTOMS.has(sym) && state.activeWorkout?.exercises.some(e => e.exId === ex.id) ? '<button class="btn" data-act="howtoHurt">🤕 This hurt: swap it out</button>' : ''}</div>
            ${PAIN_SYMPTOMS.has(sym) ? '<p class="muted small">Sharp pain, or pain that lasts after the workout: stop and get it checked.</p>' : ''}</div>` : ''}`;
      } else {
        body = `<p class="muted small">Opens a YouTube search for a demo of this exact exercise. Needs internet and uses a little data.</p>
          <a class="btn primary" href="${videoUrl(ex)}" target="_blank" rel="noopener">▶ Watch a demo on YouTube</a>`;
      }
      return `<h2>${esc(ex.name)}</h2>${tabs}${body}${back}`;
    }
    case 'safety':
      return safetyHtml();
    case 'setup':
      return setupHtml();
    case 'why':
      return whyHtml();
    case 'review':
      return reviewHtml();
    case 'readiness':
      return readinessHtml();
    case 'planSession': {
      const day = planDayBySeq(planUpcoming(), s.seq);
      if (!day) return `<h2>Session</h2><div class="empty">This session is no longer planned.</div>`;
      const ss = day.session;
      const dt = PLAN_DAYS[ss.type];
      const letters = {};
      for (const it of ss.items) if (it.superset && !letters[it.superset]) letters[it.superset] = slotLetter(Object.keys(letters).length);
      const rows = ss.items.map((it, i) => {
        const ex = exercise(it.exId);
        const badges = [it.main ? '<em class="badge">Main lift</em>' : '', it.superset ? `<em class="badge ss">Superset ${letters[it.superset]}</em>` : '',
          it.covers ? `<em class="badge cover">This week: covers ${esc(REGIONS[it.covers].name.toLowerCase())}</em>` : ''].join('');
        return `<div class="bp-row" style="--c:${dt.color}">
          <div class="bp-main"><span class="tag">${EQUIP_ICON[ex.equipment] || ''}${MUSCLES[it.muscle]}</span>
            <b>${esc(ex.name)}</b><small>${it.sets} sets · ${itemZone(it)}${badges}</small></div>
          <div class="bp-tools"><button data-act="planSwapSheet" data-i="${i}" aria-label="Swap exercise">↻</button><button data-act="planRemove" data-i="${i}" aria-label="Remove exercise">✕</button></div>
        </div>`;
      }).join('');
      const isToday = day.weekday === todayIdx();
      return `<h2>${dt.icon} ${esc(ss.name)}</h2>
        <p class="muted small" style="margin-top:-6px">${day.week ? 'Next ' : ''}${WEEKDAYS[day.weekday]} · ${ss.items.length} exercises · ≈ ${ss.estMinutes} min${ss.notes.length ? ' · ' + esc(ss.notes.join(' · ')) : ''}</p>
        <div class="field"><span>Edits apply to</span><div class="seg">${[['week', 'This session'], ['block', 'Rest of block']].map(([v, l]) => `<button data-act="planScope" data-v="${v}" class="${s.scope === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>
        <div class="bp-list">${rows || '<div class="empty">Everything was removed.</div>'}</div>
        <p class="muted small">Swap or remove the same lift twice and the plan stops picking it.</p>
        ${day.week ? `<p class="muted small">Planned for next week. It shifts if you miss or move a day before then.</p>` : `<button class="btn primary" style="margin-top:8px" data-act="planStart" data-seq="${ss.seq}">${isToday ? 'Start workout' : 'Do it today'}</button>`}
        <button class="btn ghost" style="margin-top:8px" data-act="shareTogether" data-seq="${ss.seq}">👥 Train together: send this session</button>`;
    }
    case 'planSwap': {
      const day = planDayBySeq(planUpcoming(), s.seq);
      const it = day?.session.items[s.i];
      if (!it) return `<h2>Swap</h2><div class="empty">Nothing to swap.</div>`;
      const ex = exercise(it.exId);
      const opts = swapOptions(it.exId, { plan: state.plan, ...planCtx(), exercises: allExercises(), usage: pool().usage, type: day.session.type, exclude: day.session.items.map(x => x.exId) });
      return `<h2>Swap ${esc(ex.name)}</h2>
        <p class="muted small">${s.scope === 'block' ? 'For the rest of this block.' : 'For this session only.'} Same muscle, your equipment. Best match for the same area first.</p>
        ${opts.map(x => `<button class="pick" data-act="planDoSwap" data-id="${x.id}"><span>${esc(x.name)}</span><span class="muted pick-eq">${EQUIP_ICON[x.equipment] || ''}${esc(REGIONS[primaryRegion(x)]?.name || '')}</span></button>`).join('') || '<div class="empty">No other options with your equipment.</div>'}`;
    }
    case 'planDays': {
      return `<h2>📅 Days this week</h2>
        <p class="muted small">Only this week changes. Sessions keep their order; fewer days means the rotation simply continues next week.</p>
        <div class="chips">${WEEKDAYS.map((n, i) => `<button data-act="pdDay" data-v="${i}" class="${s.days.includes(i) ? 'on' : ''}">${n}</button>`).join('')}</div>
        <button class="btn primary" data-act="pdSave">Save for this week</button>`;
    }
    case 'planPause': {
      return `<h2>⏸️ Pause plan</h2>
        <p class="muted small">Vacation, illness, busy stretch. Nothing gets scheduled or counted as missed. Coming back after a week or more, your first week is about 30% lighter.</p>
        <div class="chips">${[[7, '1 week'], [14, '2 weeks'], [28, '4 weeks']].map(([d, l]) => `<button data-act="ppFor" data-v="${d}">${l}</button>`).join('')}</div>
        <label class="field"><span>Or until</span><input type="date" id="ppDate" min="${todayStr()}"></label>
        <button class="btn" data-act="ppDate">Pause until this date</button>`;
    }
    case 'hurt': {
      const e = state.activeWorkout.exercises[s.ei];
      const ex = exercise(e.exId);
      return `<h2>🤕 ${esc(ex.name)} hurt</h2>
        <p class="muted small">Pain is a sign to change something, not to push through. If it's sharp, lingers or swells, stop and get it checked.</p>
        <div class="stack">
          <button class="btn primary" data-act="hurtAvoid">Swap it and keep it out of my plans</button>
          <button class="btn" data-act="hurtSwap">Just swap it for today</button>
        </div>
        <p class="muted small" style="margin-top:10px">You can let it back in from Settings later.</p>`;
    }
    case 'settings': {
      // Collapsible sections; which ones are open survives re-renders.
      const sec = (id, title, body, count = '') => body.trim() ? `<details class="set-sec" data-sec="${id}" ${ui.secOpen.has(id) ? 'open' : ''}><summary>${title}${count ? ` <small>${count}</small>` : ''}</summary><div class="set-body">${body}</div></details>` : '';
      const chips = (items, act, v, on) => `<div class="chips">${items.map(([k, l]) => `<button data-act="${act}" data-v="${k}" class="${on(k) ? 'on' : ''}">${l}</button>`).join('')}</div>`;
      const pains = Object.keys(state.settings.painFlags || {});
      const away = state.settings.notAtGym || [];
      const gymCount = stars().length + away.length + pains.length + state.customExercises.length;
      const workout = `
        <div class="field"><span>Diet phase</span>${chips([['bulk', 'Bulking'], ['maintain', 'Maintaining'], ['cut', 'Cutting']], 'setPhase', null, k => (state.settings.dietPhase || 'maintain') === k)}
          <small class="muted">${{ bulk: 'Eating in a surplus: normal progression.', maintain: 'Eating at maintenance: normal progression.', cut: 'Eating in a deficit: muscle gain is limited, strength mostly holds, so keeping your weights counts as success and the plan doesn\'t add volume.' }[state.settings.dietPhase || 'maintain']}</small></div>
        <div class="field"><span>Sets per lift</span>${chips([['auto', 'Auto'], ['2', '2'], ['3', '3'], ['4', '4']], 'setMaxSets', null, k => String(state.settings.maxSets || 'auto') === k)}
          <small class="muted">${state.settings.maxSets ? `At most ${state.settings.maxSets} sets on each lift. Weekly sets per muscle stay the same: the plan adds another lift for a muscle when it needs more, which also trains more of the muscle's parts.` : 'Auto: 2-4 sets a lift, as many lifts as each muscle needs.'}</small></div>
        <div class="field"><span>Rep range (weighted lifts)</span>${chips(REP_CHOICES.map(r => [r ? r.join('-') : 'auto', r ? r.join('–') : 'Auto']), 'setRepRange', null, k => (state.settings.repRange ? state.settings.repRange.join('-') : 'auto') === k)}
          <small class="muted">${state.settings.repRange ? `Every weighted lift aims for ${state.settings.repRange.join('–')} reps, main lifts included. Muscle grows about the same from roughly 5 to 30 reps when sets end near failure; heavier ranges build a bit more top-end strength. Weight goes up once your sets reach ${state.settings.repRange[1]}; when the next weight would land under your range, a lift can go up to ${repExtTop(state.settings.repRange)} so the new weight lands in range. Bodyweight lifts and holds keep their own ranges.` : 'Auto: 6–12 on weighted compounds, 8–12 on isolation lifts (3–6 on main lifts with a strength goal). Bodyweight lifts go higher.'}</small></div>
        <div class="field"><span>Supersets in planned workouts</span>${chips([['on', 'On'], ['off', 'Off']], 'setSupersets', null, k => (state.settings.supersets !== false ? 'on' : 'off') === k)}
          <small class="muted">${state.settings.supersets !== false ? 'When a session runs over your time, the plan pairs two lifts that don\'t share muscles, back to back. That keeps your reps and saves time.' : 'No pairing: when a session runs over your time, the plan trims sets instead, and the week shows any muscle below its goal.'} You can still superset by hand from a lift's ••• menu.</small></div>
        <div class="field"><span>Units</span>${chips([['lb', 'Pounds (lb)'], ['kg', 'Kilograms (kg)']], 'setUnits', null, k => U() === k)}</div>
        <div class="field"><span>Rest timer for isolation lifts. Big compound lifts get at least 2 min, strength sets (3–6 reps) 3 min. Set any lift your own way in its ••• menu</span>
          ${chips([60, 90, 120, 180].map(v => [v, `${v}s`]), 'defaultRest', null, k => state.settings.defaultRest === k)}</div>
        <div class="field"><span>Readiness check before planned and template workouts</span>
          <div class="chips"><button data-act="readinessToggle" class="${state.settings.readinessCheck !== false ? 'on' : ''}">${state.settings.readinessCheck !== false ? 'On' : 'Off'}</button></div></div>
        <div class="field"><span>Weekly set target per muscle (used by "Build today's workout" when you have no plan)</span>
          ${chips([6, 8, 10, 12, 15, 20].map(v => [v, v]), 'weeklyTarget', null, k => state.settings.weeklyTarget === k)}</div>
        <div class="field"><span>Strength standards</span>${chips([['male', "Men's"], ['female', "Women's"]], 'setStandards', null, k => state.settings.standards === k)}</div>`;
      const plan = state.plan ? `
        <div class="stack"><button class="btn" data-act="planSetup">⚙️ Plan settings</button></div>
        ${state.plan.excluded?.length ? `<div class="field" style="margin-top:12px"><span>Lifts you took out of your plan. Tap to plan again</span>
          <div class="chips">${state.plan.excluded.map(id => `<button data-act="unexclude" data-id="${id}">↺ ${esc(exercise(id).name)}</button>`).join('')}</div></div>` : ''}
        <div class="stack" style="margin-top:12px"><button class="btn danger" data-act="deletePlan">Delete weekly plan</button></div>`
        : `<p class="muted small">No weekly plan yet.</p><button class="btn" data-act="planSetup">Set up a plan</button>`;
      const gym = `
        ${stars().length ? `<div class="field"><span>Starred: at my gym. Tap to unstar</span>
          <div class="chips">${stars().map(id => `<button data-act="star" data-id="${id}">★ ${esc(exercise(id).name)}</button>`).join('')}</div></div>` : ''}
        ${away.length ? `<div class="field"><span>Not at my gym, never suggested. Tap if your gym gets it</span>
          <div class="chips">${away.map(id => `<button data-act="atGymAgain" data-id="${id}">↺ ${esc(exercise(id).name)}</button>`).join('')}</div></div>` : ''}
        ${pains.length ? `<div class="field"><span>Lifts that hurt, kept out of plans. Tap to allow again</span>
          <div class="chips">${pains.map(id => `<button data-act="unpain" data-id="${id}">↺ ${esc(exercise(id).name)}</button>`).join('')}</div></div>` : ''}
        ${state.customExercises.length ? `<div class="field"><span>Your custom exercises. Match one to the library so its history moves over</span>
          <div class="custom-list">${state.customExercises.map(c => `<div class="custom-row"><b>${esc(c.name)}</b><small>${MUSCLES[c.muscle] || ''}</small><button data-act="matchSheet" data-id="${c.id}">Match</button></div>`).join('')}</div></div>` : ''}
        ${state.settings.ignoredRegions.length ? `<div class="field"><span>Areas you chose not to track. Tap to track again</span>
          <div class="chips">${state.settings.ignoredRegions.map(r => `<button data-act="unignoreRegion" data-r="${r}">↺ ${esc(REGIONS[r]?.name || r)}</button>`).join('')}</div></div>` : ''}
        ${gymCount ? '' : '<p class="muted small">Star machines your gym has (☆ in the exercise list), and use ••• during a workout for lifts that hurt or that your gym doesn\'t have. They show up here.</p>'}`;
      const look = `<div class="field"><span>Accent color</span>
          <div class="swatches">${Object.entries(ACCENTS).map(([k, hex]) => `<button data-act="accent" data-v="${k}" class="${(state.settings.accent || 'lime') === k ? 'on' : ''}" style="--sw:${hex}" aria-label="${k}"></button>`).join('')}</div></div>`;
      const data = `
        <p class="muted small">Your data is stored only on this phone. Save a backup file to Files or iCloud Drive about once a week. Backups include your progress photos.
          ${state.settings.lastBackup ? `Last backup: ${relDays(state.settings.lastBackup)}.` : 'No backup yet.'}</p>
        <p class="muted small">Using ${(JSON.stringify(state).length / 1e6).toFixed(1)} MB of about 5 MB for workouts and settings (photos are stored separately).</p>
        <div class="stack">
          <button class="btn primary" data-act="export">Export backup</button>
          <button class="btn" data-act="import">Import backup</button>
          <button class="btn" data-act="exportCsv">📊 Export history as a spreadsheet (CSV)</button>
        </div>
        <div class="section-title">Danger zone</div>
        <button class="btn danger" data-act="wipe">Delete all data</button>`;
      const about = `<div class="stack"><button class="btn" data-act="whySheet">📚 Why the plan works</button>
          <button class="btn" data-act="installSheet">📲 Add to Home Screen</button>
          <button class="btn" data-act="safetySheet">👋 Safety note</button></div>`;
      return `<h2>Settings</h2>
        ${isStandalone() ? '' : '<button class="banner install-banner" data-act="installSheet"><div>📲 <b>Add LiftLog to your Home Screen</b> so iPhone doesn\'t clear your data.</div><span>How?</span></button>'}
        ${sec('workout', '🏋️ Workout', workout)}
        ${sec('plan', '🗓️ Plan', plan)}
        ${sec('gym', '⭐ My gym & exercises', gym, gymCount ? String(gymCount) : '')}
        ${sec('look', '🎨 Look', look)}
        ${sec('data', '💾 Data & backup', data)}
        ${sec('about', 'ℹ️ About', about, APP_VERSION)}
        <p class="muted small version">LiftLog ${APP_VERSION}</p>`;
    }
  }
  return '';
}

function renderSheet() {
  const root = $('#sheet');
  if (!ui.sheet) { root.innerHTML = ''; delete root.dataset.type; document.body.style.overflow = ''; return; }
  // Same sheet already open: update its contents without replaying the slide-in.
  const panel = root.querySelector('.panel');
  if (panel && root.dataset.type === ui.sheet.type) {
    panel.innerHTML = `<div class="grip"></div>${sheetHtml()}`;
    return;
  }
  root.dataset.type = ui.sheet.type;
  root.innerHTML = `<div class="overlay" data-act="closeSheet"></div><div class="panel"><div class="grip"></div>${sheetHtml()}</div>`;
  document.body.style.overflow = 'hidden';
}

// Opened from the Home Screen (installed), or in a browser tab?
function isStandalone() {
  try { return !!navigator.standalone || matchMedia('(display-mode: standalone)').matches; } catch { return false; }
}
const isPhone = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Show the next first-run sheet, if any.
function nextBootSheet() {
  const next = ui.bootQueue?.shift();
  if (next === 'join' && !ui.join) return nextBootSheet();
  if (next) openSheet({ type: next });
}

async function exportCsvFile() {
  const csv = workoutsCsv(state.workouts, exercise, U(), id => dayType(id).name);
  const name = `liftlog-history-${todayStr()}.csv`;
  const file = new File([csv], name, { type: 'text/csv' });
  try {
    if (navigator.canShare?.({ files: [file] })) await navigator.share({ files: [file], title: 'LiftLog history' });
    else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    toast('Spreadsheet saved');
  } catch (e) {
    if (e.name !== 'AbortError') alert('Export failed: ' + e.message);
  }
}

// ---------- Backup ----------
const blobToDataUrl = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(b); });

async function exportBackup() {
  // Progress photos live outside the main data; put them in the file too.
  let photos = [];
  try {
    for (const p of await listPhotos()) { const b = await photoBlob(p.id); if (b) photos.push({ id: p.id, date: p.date, data: await blobToDataUrl(b) }); }
  } catch { photos = []; }
  const data = JSON.stringify({ ...state, photos, exportedAt: new Date().toISOString() }, null, 1);
  const name = `liftlog-backup-${todayStr()}.json`;
  const file = new File([data], name, { type: 'application/json' });
  try {
    if (navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file], title: 'LiftLog backup' });
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(file);
      a.download = name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    }
    state.settings.lastBackup = new Date().toISOString();
    save();
    toast('Backup saved');
    render();
  } catch (e) {
    if (e.name !== 'AbortError') alert('Backup failed: ' + e.message);
  }
}

// A backup file, checked before it replaces anything: the right shape, and
// ids that are safe to put in the page (a crafted file can't inject code).
const SAFE_ID = /^[\w.-]{1,80}$/;
function cleanBackup(data) {
  if (!data || typeof data !== 'object' || !Array.isArray(data.workouts)) throw new Error('Not a LiftLog backup file');
  const okEx = e => e && SAFE_ID.test(e.exId) && Array.isArray(e.sets);
  data.workouts = data.workouts
    .filter(w => w && typeof w.date === 'string' && !Number.isNaN(Date.parse(w.date)) && Array.isArray(w.exercises))
    .map(w => ({ ...w, id: SAFE_ID.test(w.id) ? w.id : uid(), exercises: w.exercises.filter(okEx) }));
  data.customExercises = (Array.isArray(data.customExercises) ? data.customExercises : [])
    .filter(c => c && SAFE_ID.test(c.id) && typeof c.name === 'string' && MUSCLES[c.muscle]);
  data.templates = (Array.isArray(data.templates) ? data.templates : [])
    .filter(t => t && SAFE_ID.test(t.id) && Array.isArray(t.exercises)).map(t => ({ ...t, exercises: t.exercises.filter(e => e && SAFE_ID.test(e.exId)) }));
  if (data.activeWorkout && !(Array.isArray(data.activeWorkout.exercises) && data.activeWorkout.exercises.every(okEx))) data.activeWorkout = null;
  data.photos = (Array.isArray(data.photos) ? data.photos : []).filter(p => p && SAFE_ID.test(p.id) && typeof p.data === 'string' && p.data.startsWith('data:image/'));
  return data;
}

$('#importFile').addEventListener('change', async ev => {
  const f = ev.target.files[0];
  ev.target.value = '';
  if (!f) return;
  try {
    const data = cleanBackup(JSON.parse(await f.text()));
    if (!confirm(`Replace all current data with this backup (${data.workouts.length} workouts${data.photos?.length ? `, ${data.photos.length} photos` : ''})?`)) return;
    const photos = data.photos || [];
    delete data.exportedAt;
    delete data.photos;
    // Keep what was here, so a wrong file can be undone.
    try { localStorage.setItem('liftlog.beforeRestore', JSON.stringify(state)); } catch { /* full: the undo below still works */ }
    withUndo('Backup restored', () => replaceState(data));
    for (const p of photos) {
      try { await putPhoto(p.id, p.date, await (await fetch(p.data)).blob()); } catch { /* skip a broken photo */ }
    }
    closeSheet();
    render();
  } catch (e) {
    alert('Could not import: ' + e.message);
  }
});

// ---------- Event handling ----------
function setCtx(el) {
  const row = el.closest('.set-row');
  const card = el.closest('.ex-card');
  const ctx = (row || card)?.dataset.w;
  const w = ctx && getW(ctx);
  const e = w && w.exercises[+(row || card).dataset.e];
  const s = row && e ? e.sets[+row.dataset.s] : null;
  return { ctx, w, e, s, row, card, ex: e && exercise(e.exId) };
}

// When the weight on an unfinished set changes: its goal follows (working
// sets only), later sets follow the first set (engine.applyWeightChange).
function retarget(c) {
  if (c.ctx !== 'active' || c.s.done) return [];
  return applyWeightChange(c.e, c.ex, c.s, bodyweightOn());
}
// After a weight change: other rows' weights and goals, and the 🎯 line.
function syncAfterWeight(c) {
  if (!c.card) return;
  c.card.querySelectorAll('.set-row').forEach(row => {
    const s = c.e.sets[+row.dataset.s];
    const input = row.querySelector('[data-field="weight"]');
    if (input && input !== document.activeElement) input.value = fmtW(shownW(c.ex, s.weight));
    syncRow(row, s);
  });
  updateSuggest(c.card, c.e, c.ex);
}

const actions = {
  tab(el) { ui.tab = el.dataset.tab; ui.historyId = null; render(true); window.scrollTo(0, 0); },
  settings() { openSheet({ type: 'settings' }); },
  closeSheet() { closeSheet(); },

  start(el) {
    const day = el.dataset.day;
    if (lastWorkoutOf(day) || state.templates.some(t => t.splitId === day)) openSheet({ type: 'start', day });
    else startWorkout(day);
  },
  startRepeat() { startWorkout(ui.sheet.day, lastWorkoutOf(ui.sheet.day)); },
  startEmpty() { startWorkout(ui.sheet.day); },
  startTemplate(el) {
    const t = state.templates.find(x => x.id === el.dataset.id);
    if (!t) return;
    if (state.settings.readinessCheck !== false) { ui.ready = { sleep: 'ok', soreness: 'some', energy: 'ok' }; openSheet({ type: 'readiness', kind: 'tpl', id: t.id }); return; }
    startWorkout(t.splitId, t, t, undefined, tplGear(t));
  },
  safetySheet() { openSheet({ type: 'safety' }); },
  installSheet() { openSheet({ type: 'install' }); },
  howtoOpen(el) {
    const card = el.closest('.ex-card');
    const exId = el.dataset.id || (card && getW(card.dataset.w)?.exercises[+card.dataset.e]?.exId) || ui.sheet?.exId;
    if (!exId) return;
    const back = ui.sheet ? { ...ui.sheet } : null;
    openSheet({ type: 'howto', exId, tab: 'steps', back });
  },
  howtoTab(el) { ui.sheet.tab = el.dataset.v; renderSheet(); },
  howtoSym(el) { ui.sheet.sym = ui.sheet.sym === el.dataset.v ? null : el.dataset.v; renderSheet(); },
  howtoNote() {
    const { exId, sym } = ui.sheet;
    const fix = howTo(exercise(exId))?.fixes[sym];
    if (!fix) return;
    const old = exSetting(exId, 'note');
    if (!(old || '').includes(fix)) setExSetting(exId, 'note', old ? `${old} · ${fix}` : fix);
    toast('Saved: it shows on this lift every workout');
    render();
  },
  howtoHurt() {
    const ei = state.activeWorkout?.exercises.findIndex(e => e.exId === ui.sheet.exId);
    if (ei == null || ei < 0) return;
    openSheet({ type: 'hurt', ei });
  },
  howtoBack() { const b = ui.sheet.back; if (b) openSheet(b); else closeSheet(); },
  installDone() { state.settings.installSeen = new Date().toISOString(); save(); closeSheet(); nextBootSheet(); },
  exportCsv() { exportCsvFile(); },

  // Splits
  splitsSheet() { openSheet({ type: 'splits' }); },
  splitEdit(el) {
    const id = el.dataset.id;
    const sp = id && state.splits.find(x => x.id === id);
    const draft = sp
      ? { name: sp.name, icon: sp.icon, color: sp.color, muscles: [...sp.muscles] }
      : { name: '', icon: SPLIT_ICONS[5], color: SPLIT_COLORS[state.splits.length % SPLIT_COLORS.length], muscles: [] };
    openSheet({ type: 'splitEdit', id, draft });
  },
  spIcon(el) { ui.sheet.draft.icon = el.dataset.v; renderSheet(); },
  spColor(el) { ui.sheet.draft.color = el.dataset.v; renderSheet(); },
  spMuscle(el) {
    const d = ui.sheet.draft;
    const m = el.dataset.v;
    d.muscles = d.muscles.includes(m) ? d.muscles.filter(x => x !== m) : Object.keys(MUSCLES).filter(k => k === m || d.muscles.includes(k));
    renderSheet();
  },
  spSave() {
    const { id, draft } = ui.sheet;
    draft.name = draft.name.trim();
    if (!draft.name) { toast('Give the split a name'); $('#spName')?.focus(); return; }
    if (!draft.muscles.length) { toast('Pick at least one muscle'); return; }
    if (id) Object.assign(state.splits.find(x => x.id === id), draft);
    else state.splits.push({ id: 's_' + uid(), ...draft });
    save();
    openSheet({ type: 'splits' });
    render();
  },
  spRemove() {
    const id = ui.sheet.id;
    const sp = state.splits.find(x => x.id === id);
    const used = state.workouts.some(w => w.dayType === id) || state.activeWorkout?.dayType === id;
    withUndo(`Removed ${sp.name}`, () => {
      // Splits with history are hidden so past workouts keep their name and color.
      if (used) sp.hidden = true;
      else {
        state.splits = state.splits.filter(x => x.id !== id);
        state.templates = state.templates.filter(t => t.splitId !== id);
      }
      save();
    });
    openSheet({ type: 'splits' });
    render();
  },
  splitRestore(el) { delete state.splits.find(x => x.id === el.dataset.id).hidden; save(); renderSheet(); render(); },
  splitMove(el) {
    const vis = visibleSplits();
    const i = vis.findIndex(x => x.id === el.dataset.id);
    const other = vis[i + +el.dataset.d];
    if (!other) return;
    const a = state.splits.indexOf(vis[i]);
    const b = state.splits.indexOf(other);
    [state.splits[a], state.splits[b]] = [state.splits[b], state.splits[a]];
    save();
    renderSheet();
    render();
  },

  // Templates
  tplNew(el) {
    const back = ui.sheet ? { type: ui.sheet.type, id: ui.sheet.id, day: ui.sheet.day } : null;
    openSheet({ type: 'tplEdit', draft: { name: '', splitId: el.dataset.split, exercises: [] }, back });
  },
  tplEdit(el) {
    const t = state.templates.find(x => x.id === el.dataset.id);
    const back = ui.sheet ? { type: ui.sheet.type, id: ui.sheet.id, day: ui.sheet.day } : null;
    openSheet({ type: 'tplEdit', id: t.id, draft: { name: t.name, splitId: t.splitId, exercises: t.exercises.map(e => ({ ...e })) }, back });
  },
  tplMove(el) {
    const ex = ui.sheet.draft.exercises;
    const i = +el.dataset.i;
    const j = i + +el.dataset.d;
    if (j < 0 || j >= ex.length) return;
    [ex[i], ex[j]] = [ex[j], ex[i]];
    renderSheet();
  },
  tplRemove(el) { ui.sheet.draft.exercises.splice(+el.dataset.i, 1); renderSheet(); },
  tplAddEx() {
    const id = $('#tplAdd').value;
    if (id) ui.sheet.draft.exercises.push({ exId: id });
    renderSheet();
  },
  tplSave() {
    const { id, draft } = ui.sheet;
    draft.name = draft.name.trim() || `${dayType(draft.splitId).name} ${state.templates.filter(t => t.splitId === draft.splitId).length + 1}`;
    if (!draft.exercises.length) { toast('Add at least one exercise'); return; }
    if (id) Object.assign(state.templates.find(t => t.id === id), draft);
    else state.templates.push({ id: 't_' + uid(), ...draft });
    save();
    toast('Template saved');
    reopenSheet(ui.sheet.back);
    render();
  },
  tplDelete() {
    const { id, back } = ui.sheet;
    const t = state.templates.find(x => x.id === id);
    withUndo(`Deleted ${t.name}`, () => { state.templates = state.templates.filter(x => x.id !== id); save(); });
    reopenSheet(back);
    render();
  },
  saveTplSheet() { openSheet({ type: 'saveTpl' }); },
  tplSaveFromWorkout() {
    const w = state.activeWorkout;
    const name = $('#newTplName').value.trim();
    if (!name) { toast('Give it a name'); $('#newTplName').focus(); return; }
    const t = { id: 't_' + uid(), splitId: w.dayType, name, exercises: tplExercises(w) };
    state.templates.push(t);
    w.templateId = t.id;
    w.templateName = t.name;
    save();
    closeSheet();
    render();
    toast(`Saved “${name}”`);
  },
  tplUpdateFromWorkout() {
    const w = state.activeWorkout;
    const t = state.templates.find(x => x.id === w.templateId);
    t.exercises = tplExercises(w);
    save();
    closeSheet();
    toast(`Updated “${t.name}”`);
  },
  moveEx(el) {
    const ex = state.activeWorkout.exercises;
    const i = ui.sheet.ei;
    const j = i + +el.dataset.d;
    if (j < 0 || j >= ex.length) return;
    [ex[i], ex[j]] = [ex[j], ex[i]];
    ui.sheet.ei = j;
    refreshPlan();
    render();
  },
  picker() { ui.pick = { muscle: '', equipment: '', angle: '' }; ui.pickQuery = ''; ui.pickAllGear = false; openSheet({ type: 'picker' }); },
  pickAllGear() { ui.pickAllGear = !ui.pickAllGear; renderSheet(); },
  pickF(el) {
    const { k, v } = el.dataset;
    ui.pick[k] = ui.pick[k] === v ? '' : v;
    if (k === 'muscle' && !['chest', 'biceps', 'triceps', 'shoulders', 'abs'].includes(ui.pick.muscle)) ui.pick.angle = '';
    $('#pickFilters').innerHTML = pickFiltersHtml();
    $('#pickerList').innerHTML = pickerList(ui.pickQuery || '');
  },
  star(el) {
    const id = el.dataset.id;
    const list = stars();
    state.settings.gymStars = list.includes(id) ? list.filter(x => x !== id) : [...list, id];
    save();
    if ($('#pickerList') && ui.sheet?.type === 'picker') $('#pickerList').innerHTML = pickerList(ui.pickQuery || '');
    else if (ui.sheet) renderSheet();
    toast(state.settings.gymStars.includes(id) ? `${exercise(id).name} starred: at your gym` : 'Star removed');
  },
  pick(el) {
    if (state.activeWorkout.exercises.some(e => e.exId === el.dataset.id) && !confirm('Already added. Add it again?')) return;
    addExercise(el.dataset.id);
  },
  customSheet() { openSheet({ type: 'custom' }); },
  saveCustom() {
    const name = $('#cName').value.trim();
    if (!name) { $('#cName').focus(); return; }
    const ex = {
      id: 'c_' + uid(), name, muscle: $('#cMuscle').value, equipment: $('#cEquip').value, compound: $('#cCompound').checked, custom: true,
      ...($('#cRegion').value ? { mainRegion: $('#cRegion').value } : {}),
    };
    state.customExercises.push(ex);
    save();
    addExercise(ex.id);
  },

  // Updates the input in place so press-and-hold can keep stepping.
  step(el) {
    const c = setCtx(el);
    const f = el.dataset.f;
    const d = +el.dataset.d;
    if (f === 'weight' && isAssist(c.ex)) {
      // + adds assistance (the number shown), which makes the set easier.
      const inc = increment(c.ex);
      const base = -(c.s.weight ?? c.s.target?.weight ?? 0);
      c.s.weight = -Math.max(0, Math.round((base + d * inc) / inc) * inc);
      retarget(c);
    } else if (f === 'weight') {
      const inc = increment(c.ex);
      const base = c.s.weight ?? c.s.target?.weight ?? 0;
      c.s.weight = Math.max(0, Math.round((base + d * inc) / inc) * inc);
      retarget(c);
    } else {
      const base = c.s.reps ?? c.s.target?.reps ?? 0;
      c.s.reps = Math.max(0, base + d);
    }
    save();
    const input = c.row.querySelector(`[data-field="${f}"]`);
    input.value = f === 'weight' ? fmtW(shownW(c.ex, c.s.weight)) : c.s.reps;
    input.classList.remove('bump');
    void input.offsetWidth;
    input.classList.add('bump');
    if (f === 'weight') syncAfterWeight(c); else syncRow(c.row, c.s);
    navigator.vibrate?.(4);
  },
  done(el) {
    const c = setCtx(el);
    let pr = false;
    if (!c.s.done) {
      if (c.s.reps == null) c.s.reps = c.s.target?.reps ?? null;
      if (c.s.weight == null) c.s.weight = c.s.target?.weight ?? (isBW(c.ex) ? 0 : null);
      if (c.s.reps == null || c.s.reps <= 0) { toast('Enter reps first'); return; }
      if (c.s.weight == null && !isBW(c.ex)) { toast('Enter weight first'); return; }
      c.s.done = true;
      c.s.doneAt = new Date().toISOString();
      if (c.ctx === 'active' && !c.s.warmup) {
        const best = bestBefore(c);
        pr = best != null && epley(loadOf(c.ex, c.s.weight), c.s.reps) > best + 0.01;
      }
      c.s.pr = pr;
      if (c.ctx === 'active') { unlockAudio(); afterSet(c); }
      if (c.ctx === 'active' && !c.s.warmup && (!c.e.suggestion || c.e.suggestion.kind === 'guess') && calibrate(c)) { save(); refreshCard(c.card); return; }
      if (c.ctx === 'active' && !c.s.warmup) c.retargeted = retargetRest(c);
    } else {
      c.s.done = false;
      c.s.pr = false;
    }
    save();
    refreshRow(c.row);
    for (const i of c.retargeted || []) { const r = c.card.querySelector(`.set-row[data-s="${i}"]`); if (r) refreshRow(r); }
    const row = c.card.querySelector(`.set-row[data-s="${c.row.dataset.s}"]`);
    if (c.s.done) row?.classList.add('just-done');
    if (pr) {
      prToast(`${c.ex.name}: ${weightLabel(c.ex, c.s.weight)} × ${c.s.reps}`);
      navigator.vibrate?.([30, 40, 30]);
    }
    c.card.classList.toggle('complete', cardComplete(c.e));
    updateProgress();
    if (c.ctx === 'active' && c.s.done && cardComplete(c.e)) {
      ui.openCards?.delete(c.e.uid);
      setTimeout(() => { render(); scrollToCurrent(); }, 550);
    }
  },
  toggleCard(el) {
    ui.openCards ||= new Set();
    const id = el.dataset.uid;
    if (ui.openCards.has(id)) ui.openCards.delete(id); else ui.openCards.add(id);
    render();
  },
  platesSheet(el) {
    const c = setCtx(el);
    const s = c.e.sets.find(x => !x.done) || c.e.sets.at(-1);
    const kg = isKg(U());
    // Plate-loaded machines log plates only, so there's no bar to subtract.
    const noBar = c.ex.equipment === 'plate_loaded';
    openSheet({ type: 'plates', exId: c.e.exId, weight: s?.weight ?? s?.target?.weight ?? (kg ? 60 * LB_PER_KG : 135), bar: noBar ? 0 : kg ? 20 : 45 });
  },
  platesStep(el) {
    const step = isKg(U()) ? 2.5 * LB_PER_KG : 5;
    ui.sheet.weight = Math.max(0, Math.round((ui.sheet.weight + +el.dataset.d * step) / step) * step);
    renderSheet();
  },
  platesBar(el) { ui.sheet.bar = +el.dataset.v; renderSheet(); },
  closeCelebrate() { document.querySelector('.celebrate')?.remove(); },
  chartPt(el) {
    const info = $('#chartInfo');
    const p = ui.chartPoints?.[+el.dataset.i];
    if (!info || !p) return;
    document.querySelectorAll('.chart .pt').forEach(n => n.classList.toggle('sel', n.dataset.i === el.dataset.i));
    info.innerHTML = `<b>${fmtDate(new Date(p.x).toISOString())}</b> · ${Math.round(p.y).toLocaleString()} ${ui.chartUnit || wu()}<br><span class="muted">${esc(p.info || '')}</span>`;
    info.classList.add('on');
  },
  accent(el) { state.settings.accent = el.dataset.v; save(); applyTheme(); renderSheet(); },
  // Display-only switch: stored weights stay in lb, so nothing is rewritten.
  setUnits(el) { state.settings.units = el.dataset.v; save(); renderSheet(); render(); },
  weeklyTarget(el) { state.settings.weeklyTarget = +el.dataset.v; save(); render(); },
  setStandards(el) { state.settings.standards = el.dataset.v; save(); render(); },
  undo() {
    if (!undoSnap) return;
    if (JSON.stringify(state) !== undoAfter && !confirm('Undo will also undo what you changed since. Undo anyway?')) return;
    replaceState(JSON.parse(undoSnap));
    undoSnap = null;
    document.querySelector('.undo-toast')?.remove();
    applyTheme();
    render();
  },

  // Exercise menu
  exMenu(el) { openSheet({ type: 'exmenu', ei: +el.closest('.ex-card').dataset.e }); },
  exSettings() { openSheet({ type: 'exsettings', ei: ui.sheet.ei }); },
  exMenuBack() { openSheet({ type: 'exmenu', ei: ui.sheet.ei }); },
  saveNote() {
    const e = state.activeWorkout.exercises[ui.sheet.ei];
    setExSetting(e.exId, 'note', $('#exNote').value.trim() || undefined);
    closeSheet();
    render();
    toast('Note saved');
  },
  setStep(el) {
    const e = state.activeWorkout.exercises[ui.sheet.ei];
    setExSetting(e.exId, 'increment', +el.dataset.v);
    // Nothing logged yet: rebuild the suggestion with the new step.
    if (!e.sets.some(s => s.done)) {
      rebuildEntry(e, fatigueAt(state.activeWorkout, ui.sheet.ei, true));
      save();
    }
    renderSheet();
    render();
  },
  formResetSheet() { openSheet({ type: 'formreset', ei: ui.sheet.ei }); },
  formReset() {
    const w = state.activeWorkout;
    const ei = ui.sheet.ei;
    const e = w.exercises[ei];
    const ex = exercise(e.exId);
    const hist = historyFor(e.exId, { all: true }).filter(h => workingSets(h).length);
    const lastS = hist.at(-1);
    setExSetting(e.exId, 'formReset', {
      // Today's session is the first clean one.
      at: w.startedAt || new Date().toISOString(),
      oldWeight: lastS ? workWeightOf(workingSets(lastS)) : 0,
      oldBest: Math.max(0, ...hist.map(h => sessionE1RM(h, ex, bodyweightOn(h.date)))),
      sets: lastS ? workingSets(lastS).length : 3,
    });
    // Nothing logged yet: start this lift lighter now.
    if (!e.sets.some(s => s.done)) rebuildEntry(e, fatigueAt(w, ei, true));
    save();
    closeSheet();
    toast(`${ex.name}: starting fresh with clean form`);
    render();
  },
  undoFormReset(el) {
    const id = el.dataset.id;
    setExSetting(id, 'formReset', undefined);
    const w = state.activeWorkout;
    const ei = w ? w.exercises.findIndex(x => x.exId === id && !x.sets.some(s => s.done)) : -1;
    if (ei >= 0) rebuildEntry(w.exercises[ei], fatigueAt(w, ei, true));
    save();
    toast('Form reset undone: all your sessions count again');
    if (ui.sheet) renderSheet();
    render();
  },
  saveMax() {
    const e = state.activeWorkout.exercises[ui.sheet.ei];
    const v = parseFloat($('#exMax').value);
    setExSetting(e.exId, 'maxWeight', v > 0 ? fromDisplay(v, U()) : undefined);
    // Nothing logged yet: rebuild the suggestion under the new limit.
    if (!e.sets.some(s => s.done)) rebuildEntry(e, fatigueAt(state.activeWorkout, ui.sheet.ei, true));
    save();
    toast(v > 0 ? `Heaviest weight saved: ${fmtW(v)} ${wu()}` : 'Limit removed');
    renderSheet();
    render();
  },
  addWarmups() {
    const e = state.activeWorkout.exercises[ui.sheet.ei];
    const ex = exercise(e.exId);
    const first = e.sets.find(s => !s.warmup);
    const work = first?.weight ?? first?.target?.weight;
    const ws = warmupSets(ex, work, increment(ex), isKg(U()) ? 20 * LB_PER_KG : 45);
    if (!ws.length) { toast(work ? 'Too light for warm-ups' : 'Set a working weight first'); return; }
    e.sets = [...ws.map(x => ({ weight: x.weight, reps: x.reps, target: null, done: false, warmup: true })), ...e.sets.filter(s => !s.warmup || s.done)];
    save();
    closeSheet();
    render();
  },
  swapSheet() { openSheet({ type: 'swap', ei: ui.sheet.ei }); },
  swapMuscle(el) { ui.sheet.muscle = el.dataset.v; renderSheet(); },
  doSwap(el) {
    const w = state.activeWorkout;
    const i = ui.sheet.ei;
    const old = w.exercises[i];
    const oldEx = exercise(old.exId);
    const work = old.sets.find(s => !s.warmup)?.weight ?? old.suggestion?.weight;
    const keepOld = old.sets.some(s => s.done);
    const at = keepOld ? i + 1 : i; // a replaced lift doesn't count as earlier work
    // A rough starting weight only makes sense between lifts for the same muscle.
    const same = exercise(el.dataset.id).muscle === oldEx.muscle;
    const entry = buildEntry(el.dataset.id, same ? { ex: oldEx, weight: work } : null, fatigueFor(el.dataset.id, at), same ? old.zone : null);
    entry.group = old.group;
    learnFromWorkoutEdit(old.exId, el.dataset.id);
    // A new lift starts with one set; keep the planned number of sets.
    const plannedSets = old.sets.filter(x => !x.warmup).length;
    if (!keepOld && plannedSets > entry.sets.filter(x => !x.warmup).length) resizeSets(entry, plannedSets);
    if (keepOld) w.exercises.splice(at, 0, entry);
    else w.exercises[i] = entry;
    refreshPlan();
    closeSheet();
    render();
  },
  supersetSheet() { openSheet({ type: 'superset', ei: ui.sheet.ei }); },
  doSuperset(el) {
    const w = state.activeWorkout;
    const e = w.exercises[ui.sheet.ei];
    const partner = w.exercises[+el.dataset.i];
    const g = e.group || partner.group || uid();
    // Merge partner's whole group into this one, then keep the group together.
    const moving = partner.group ? w.exercises.filter(x => x.group === partner.group) : [partner];
    moving.forEach(x => { x.group = g; });
    e.group = g;
    w.exercises = w.exercises.filter(x => !moving.includes(x));
    const lastIdx = w.exercises.map(x => x.group).lastIndexOf(g);
    w.exercises.splice(lastIdx + 1, 0, ...moving);
    refreshPlan();
    closeSheet();
    render();
  },
  unSuperset() {
    const w = state.activeWorkout;
    const e = w.exercises[ui.sheet.ei];
    const g = e.group;
    delete e.group;
    const rest = w.exercises.filter(x => x.group === g);
    if (rest.length === 1) delete rest[0].group;
    save();
    closeSheet();
    render();
  },
  removeExMenu() {
    const w = state.activeWorkout;
    const name = exercise(w.exercises[ui.sheet.ei].exId).name;
    const gone = w.exercises[ui.sheet.ei].exId;
    withUndo(`Removed ${name}`, () => { learnFromWorkoutEdit(gone, null); w.exercises.splice(ui.sheet.ei, 1); refreshPlan(); });
    closeSheet();
    render();
  },

  // Matching custom exercises to the library
  exInfo(el) { openSheet({ type: 'exInfo', exId: el.dataset.id }); },
  // Back to the exercise list, keeping the search and filters.
  pickerBack() { if (state.activeWorkout) openSheet({ type: 'picker' }); else closeSheet(); },
  matchSheet(el) { ui.matchQ = ''; openSheet({ type: 'match', fromId: el.dataset.id }); },
  moveSheet(el) { ui.matchQ = ''; openSheet({ type: 'match', move: true, fromId: el.dataset.id || ui.sheet?.exId }); },
  movePick(el) {
    const fromId = ui.sheet.fromId;
    const pick = state.workouts.filter(w => w.exercises.some(e => e.exId === fromId)).map(w => w.id);
    openSheet({ type: 'moveConfirm', fromId, toId: el.dataset.id, pick });
  },
  moveToggle(el) { const s = ui.sheet; const id = el.dataset.id; s.pick = s.pick.includes(id) ? s.pick.filter(x => x !== id) : [...s.pick, id]; renderSheet(); },
  moveAll(el) { const s = ui.sheet; s.pick = el.dataset.v === '1' ? state.workouts.filter(w => w.exercises.some(e => e.exId === s.fromId)).map(w => w.id) : []; renderSheet(); },
  moveBack() { openSheet({ type: 'match', move: true, fromId: ui.sheet.fromId }); },
  moveDo() {
    const { fromId, toId, pick } = ui.sheet;
    if (!pick.length) return;
    const name = exercise(toId).name;
    let result;
    try { result = moveHistory(state, fromId, toId, pick); } catch (e) { toast(e.message); return; }
    withUndo(`Moved ${result.moved.workouts} workout${result.moved.workouts === 1 ? '' : 's'} to ${name}`, () => replaceState(result.state));
    if (ui.tab === 'progress' && ui.progressEx === fromId && result.moved.all) ui.progressEx = toId;
    closeSheet();
    render();
  },
  matchPick(el) { openSheet({ type: 'matchConfirm', fromId: ui.sheet.fromId, toId: el.dataset.id }); },
  matchBack() { openSheet({ type: 'match', fromId: ui.sheet.fromId }); },
  matchDo() {
    const { fromId, toId } = ui.sheet;
    const name = exercise(toId).name;
    let result;
    try { result = mergeExercise(state, fromId, toId); } catch (e) { toast(e.message); return; }
    withUndo(`Matched to ${name}`, () => replaceState(result.state));
    closeSheet();
    render();
    toast(`History moved to ${name}`);
  },

  // Train together
  async shareTogether(el) {
    let payload;
    if (el.dataset.seq != null) {
      const day = planDayBySeq(planUpcoming(), +el.dataset.seq);
      if (!day) return;
      payload = { name: day.session.name, dayType: `plan_${day.session.type}`, exercises: sessionEntries(day.session) };
    } else {
      const w = state.activeWorkout;
      payload = {
        name: w.templateName || dayType(w.dayType).name, dayType: w.dayType,
        exercises: w.exercises.map(e => ({ exId: e.exId, sets: e.sets.filter(x => !x.warmup).length, zone: e.zone, group: e.group })),
      };
    }
    const url = `${location.origin}${location.pathname}#join=${packWorkout(payload, exercise)}`;
    try {
      if (navigator.share) { await navigator.share({ title: 'LiftLog workout', text: `Train with me: ${payload.name}`, url }); return; }
    } catch (e) { if (e.name === 'AbortError') return; }
    openSheet({ type: 'shareLink', url });
  },
  async copyShareLink() {
    const url = ui.sheet.url;
    try { await navigator.clipboard.writeText(url); toast('Link copied'); } catch { $('#shareLinkBox')?.select(); toast('Select the link and copy it'); }
  },
  joinStart() {
    const j = ui.join;
    if (!j || state.activeWorkout) return;
    for (const c of j.resolved.newCustoms) if (!state.customExercises.some(x => x.id === c.id)) state.customExercises.push(c);
    const known = id => id && (id === CUSTOM_SPLIT.id || id.startsWith('plan_') || state.splits.some(sp => sp.id === id));
    ui.join = null;
    // No plan tag: it counts as an extra workout, so the plan's order isn't skipped.
    startWorkout(known(j.dayType) ? j.dayType : CUSTOM_SPLIT.id, { exercises: j.resolved.exercises }, null, `Together: ${j.name}`, { together: true });
  },

  // Safety note and 'This hurt'
  safetyOk() {
    state.settings.safetyAck = new Date().toISOString();
    save();
    closeSheet();
    render();
    nextBootSheet();
  },
  hurtSheet() { openSheet({ type: 'hurt', ei: ui.sheet.ei }); },
  hurtSwap() { openSheet({ type: 'swap', ei: ui.sheet.ei }); },
  stallSwap(el) { openSheet({ type: 'swap', ei: +el.closest('.ex-card').dataset.e }); },
  stallReset(el) {
    const c = setCtx(el);
    if (!c.e) return;
    const inc = increment(c.ex);
    const hi = (c.e.suggestion?.zone || c.e.zone || zoneFor(c.ex))[1];
    for (const s of c.e.sets) {
      if (s.warmup || s.done) continue;
      const w0 = s.weight ?? s.target?.weight;
      if (!(w0 > 0)) continue;
      s.weight = Math.max(inc, Math.round((w0 * 0.9) / inc) * inc);
      s.target = { weight: s.weight, reps: Math.min(hi, (s.target?.reps || 8) + 2) };
    }
    c.e.suggestion = { ...c.e.suggestion, stalled: false, reason: 'Reset: about 10% lighter. Build the reps back up and you\'ll pass your old best within a few weeks.' };
    save();
    render();
    toast('10% lighter today: build back up from here');
  },
  swapAllGear() { ui.sheet.allGear = !ui.sheet.allGear; renderSheet(); },
  hurtAvoid() {
    const e = state.activeWorkout.exercises[ui.sheet.ei];
    state.settings.painFlags = { ...(state.settings.painFlags || {}), [e.exId]: new Date().toISOString() };
    keepOut(ui.sheet.ei, `${exercise(e.exId).name} is kept out of your plans`);
  },
  // Keep a lift out of future plans (today's workout stays as it is).
  neverPlan() {
    const id = state.activeWorkout.exercises[ui.sheet.ei].exId;
    state.plan = excludeLift(state.plan, id, { ...planCtx(), blocked: blocked() });
    save();
    toast(`${exercise(id).name} won't be planned again. Today's workout is unchanged.`);
    renderSheet();
  },
  planAgain(el) {
    state.plan = unexclude(state.plan, el.dataset.id);
    save();
    toast(`${exercise(el.dataset.id).name} can be planned again`);
    renderSheet();
  },
  notAtGym() {
    const e = state.activeWorkout.exercises[ui.sheet.ei];
    const id = e.exId;
    state.settings.notAtGym = [...new Set([...(state.settings.notAtGym || []), id])];
    state.settings.gymStars = stars().filter(x => x !== id);
    keepOut(ui.sheet.ei, `Got it — ${exercise(id).name} won't be suggested again`);
  },
  atGymAgain(el) {
    state.settings.notAtGym = (state.settings.notAtGym || []).filter(x => x !== el.dataset.id);
    save();
    renderSheet();
    toast(`${exercise(el.dataset.id).name} can be suggested again`);
  },
  unpain(el) {
    const flags = { ...(state.settings.painFlags || {}) };
    delete flags[el.dataset.id];
    state.settings.painFlags = flags;
    save();
    renderSheet();
  },
  unexclude(el) { state.plan = unexclude(state.plan, el.dataset.id); save(); renderSheet(); },
  readinessToggle() { state.settings.readinessCheck = state.settings.readinessCheck === false; save(); renderSheet(); },
  deletePlan() {
    if (!confirm('Delete your weekly plan? Your workout history stays.')) return;
    withUndo('Plan deleted', () => { state.plan = null; save(); });
    closeSheet();
    render();
  },

  // Weekly plan
  whySheet() { openSheet({ type: 'why' }); },
  planSetup() {
    if (!ui.setup || ui.sheet?.type !== 'setup') ui.setup = setupDraft();
    openSheet({ type: 'setup' });
  },
  suDay(el) {
    const d = ui.setup;
    const v = +el.dataset.v;
    if (d.days.includes(v)) d.days = d.days.filter(x => x !== v);
    else if (d.days.length >= 6) { toast('Keep at least one rest day'); return; }
    else d.days = [...d.days, v].sort((a, b) => a - b);
    renderSheet();
  },
  suMin(el) { ui.setup.minutes = +el.dataset.v; renderSheet(); },
  suLevel(el) { ui.setup.level = el.dataset.v; renderSheet(); },
  suGoal(el) { ui.setup.goal = el.dataset.v; renderSheet(); },
  suEquip(el) { ui.setup.equipment = el.dataset.v; ui.setup.gearId = null; renderSheet(); },
  // One of your saved equipment setups (Build today's workout) for the plan.
  suGear(el) { ui.setup.equipment = 'gym'; ui.setup.gearId = el.dataset.v; renderSheet(); },
  suPri(el) {
    const d = ui.setup;
    const m = el.dataset.v;
    if (d.priority.includes(m)) d.priority = d.priority.filter(x => x !== m);
    else if (d.priority.length >= 2) { toast('Pick up to 2 — more priorities means none stand out'); return; }
    else d.priority = [...d.priority, m];
    renderSheet();
  },
  suAvoidAdd() {
    const id = $('#suAvoid')?.value;
    if (id && !ui.setup.avoid.includes(id)) ui.setup.avoid.push(id);
    renderSheet();
  },
  suAvoidDel(el) { ui.setup.avoid = ui.setup.avoid.filter(x => x !== el.dataset.v); renderSheet(); },
  suActAdd() {
    const name = $('#suActName').value.trim();
    if (!name) { toast('Name the activity'); $('#suActName').focus(); return; }
    ui.setup.activities.push({ name, day: +$('#suActDay').value, legs: $('#suActLegs').checked });
    renderSheet();
  },
  suActDel(el) { ui.setup.activities.splice(+el.dataset.i, 1); renderSheet(); },
  suSplit(el) { ui.setup.splitId = el.dataset.v; renderSheet(); },
  suBack() { ui.setup.step = Math.max(0, ui.setup.step - 1); renderSheet(); },
  suNext() {
    const d = ui.setup;
    if (d.step === 0 && d.days.length < 2) { toast('Pick at least 2 days'); return; }
    d.step += 1;
    renderSheet();
    $('#sheet .panel')?.scrollTo(0, 0);
  },
  suCreate() {
    const d = ui.setup;
    if (!d.splitId) { toast('Pick a split'); return; }
    if (state.plan && !confirm('Start a new plan? Your history stays; the new plan starts block 1 this week.')) return;
    const profile = setupProfile(d);
    const plan = createPlan({
      // Start fresh: only common versions and starred machines, not what you happened to use.
      ...(() => { const p = d.fresh ? planPool(usable(), { stars: stars() }) : pool(); return { exercises: p.exercises, usage: p.usage }; })(),
      profile, splitId: d.splitId, workouts: state.workouts, lookup: exercise, fresh: !!d.fresh,
      blocked: blockedLifts(state.settings, { profile, excluded: state.plan?.excluded || [] }),
    });
    // Learned exclusions carry over to a new plan.
    plan.excluded = [...(state.plan?.excluded || [])];
    state.plan = plan;
    save();
    ui.setup = null;
    ui.tab = 'plan';
    closeSheet();
    render(true);
    window.scrollTo(0, 0);
    toast('Your plan is ready 🗓️');
  },
  planSession(el) { openSheet({ type: 'planSession', seq: +el.dataset.seq, scope: ui.planScope || 'week' }); },
  planScope(el) { ui.planScope = ui.sheet.scope = el.dataset.v; renderSheet(); },
  planSwapSheet(el) { openSheet({ type: 'planSwap', seq: ui.sheet.seq, i: +el.dataset.i, scope: ui.sheet.scope }); },
  planDoSwap(el) { applyPlanEdit(ui.sheet.seq, ui.sheet.i, 'swap', el.dataset.id); },
  planRemove(el) { applyPlanEdit(ui.sheet.seq, +el.dataset.i, 'remove'); },
  planStart(el) {
    const seq = +el.dataset.seq;
    if (state.activeWorkout) { toast('Finish or discard your current workout first'); ui.tab = 'workout'; closeSheet(); render(); return; }
    if (state.settings.readinessCheck !== false) { ui.ready = { sleep: 'ok', soreness: 'some', energy: 'ok' }; openSheet({ type: 'readiness', kind: 'plan', seq }); return; }
    startPlanned(seq, null);
  },
  openWorkoutFromPlan(el) { ui.tab = 'history'; ui.historyId = el.dataset.id; render(true); window.scrollTo(0, 0); },
  planDaysSheet() {
    const wk = String(planWeekKey(Date.now()));
    openSheet({ type: 'planDays', days: [...(state.plan.weekDays?.[wk] || state.plan.profile.days)] });
  },
  pdDay(el) {
    const v = +el.dataset.v;
    const s = ui.sheet;
    s.days = s.days.includes(v) ? s.days.filter(x => x !== v) : [...s.days, v].sort((a, b) => a - b);
    renderSheet();
  },
  pdSave() {
    if (!ui.sheet.days.length) { toast('Pick at least one day, or pause the plan'); return; }
    state.plan = setWeekDays(state.plan, ui.sheet.days);
    save();
    closeSheet();
    render();
    toast('Days updated for this week');
  },
  planPauseSheet() { openSheet({ type: 'planPause' }); },
  planRegen() {
    if (!state.plan) return;
    if (!confirm('Pick new lifts for every workout you haven\'t done yet? Done workouts stay as they are, and lifts you use are kept where they fit.')) return;
    withUndo('Upcoming workouts regenerated', () => {
      state.plan = regeneratePlan(state.plan, { exercises: usable(), workouts: state.workouts, lookup: exercise, stars: stars(), blocked: blocked() });
      refreshPlan();
      save();
    });
    render();
  },
  ppFor(el) { pauseUntil(new Date(startOfDay(Date.now()) + +el.dataset.v * DAY)); },
  ppDate() {
    const v = $('#ppDate').value;
    if (!v || v < todayStr()) { toast('Pick a date from today on'); return; }
    pauseUntil(new Date(v + 'T00:00:00'));
  },
  planResume() { state.plan = resumePlan(state.plan); save(); render(); toast('Plan resumed'); },

  // Readiness check
  readySet(el) { ui.ready[el.dataset.k] = el.dataset.v; renderSheet(); },
  readyGo() { startFromReadiness({ ...ui.ready }); },
  readySkip() { startFromReadiness(null); },
  readyOff() { state.settings.readinessCheck = false; save(); toast('Turn it back on in Settings'); startFromReadiness(null); },

  // Block review
  reviewSheet() {
    ui.review = runReview(state.plan, { workouts: state.workouts, lookup: exercise, bwOn: bodyweightOn, exercises: pool().exercises, usage: pool().usage, blocked: blocked(), secPerSet: pace(), phase: state.settings.dietPhase || 'maintain', resets: formResets() });
    ui.reviewAcc = { volume: {}, swaps: [] };
    openSheet({ type: 'review' });
  },
  rvVol(el) { const a = ui.reviewAcc.volume; a[el.dataset.k] = a[el.dataset.k] === false; renderSheet(); },
  rvSwap(el) { const a = ui.reviewAcc.swaps; a[+el.dataset.k] = a[+el.dataset.k] === false; renderSheet(); },
  reviewApprove() {
    const no = (state.plan.blockNo || 1) + 1;
    state.plan = approveReview(state.plan, ui.review, ui.reviewAcc);
    save();
    ui.review = null;
    closeSheet();
    render(true);
    toast(`Block ${no} starts now 💪`);
  },
  reviewLater() { state.plan = postponeReview(state.plan); save(); closeSheet(); render(); },

  // Template swap offers (today only)
  offerAccept(el) {
    const w = state.activeWorkout;
    const o = w.swapOffers.find(x => x.uid === el.dataset.uid);
    const i = w.exercises.findIndex(e => e.uid === o?.uid && e.exId === o.from);
    if (i < 0) return;
    replaceEntry(i, o.to);
    w.swapOffers = w.swapOffers.filter(x => x !== o);
    refreshPlan();
    render();
  },
  offerAll() {
    const w = state.activeWorkout;
    for (const o of [...w.swapOffers]) {
      const i = w.exercises.findIndex(e => e.uid === o.uid && e.exId === o.from);
      if (i >= 0) replaceEntry(i, o.to);
    }
    w.swapOffers = [];
    refreshPlan();
    render();
  },
  offerDismiss() { state.activeWorkout.swapOffers = []; save(); render(); },

  // Home
  startDeload() {
    state.settings.deloadUntil = new Date(Date.now() + 7 * DAY).toISOString();
    save();
    toast('Deload week started 🧘');
    render();
  },
  endDeload() { state.settings.deloadUntil = null; save(); render(); },
  dismissDeload() { state.settings.deloadDismissed = new Date().toISOString(); save(); render(); },

  // Progress
  progressView(el) { ui.progressView = el.dataset.v; render(true); },

  // Builder
  buildSheet() { ui.build.error = null; openSheet({ type: 'build' }); },
  gearPick(el) { state.settings.gearLast = el.dataset.v; save(); ui.build.error = null; renderSheet(); },
  gearEdit(el) {
    const g = el.dataset.id && (state.settings.gearSetups || []).find(x => x.id === el.dataset.id);
    openSheet({ type: 'gearEdit', id: g?.id || null, draft: { name: g?.name || '', gear: [...(g?.gear || FREE_WEIGHTS)], maxDbTxt: g?.maxDb ? fmtW(toDisplay(g.maxDb, U())) : '' } });
  },
  gearToggle(el) { const d = ui.sheet.draft; const k = el.dataset.v; d.gear = d.gear.includes(k) ? d.gear.filter(x => x !== k) : [...d.gear, k]; renderSheet(); },
  gearQuick(el) { ui.sheet.draft.gear = el.dataset.v === 'free' ? [...FREE_WEIGHTS] : [...GEAR_KEYS]; renderSheet(); },
  gearSave() {
    const s = ui.sheet;
    const d = s.draft;
    const name = d.name.trim();
    if (!name) { toast('Give it a name'); $('#gearName')?.focus(); return; }
    const v = parseFloat(d.maxDbTxt);
    const item = { id: s.id || 'g_' + uid(), name, gear: GEAR_KEYS.filter(k => d.gear.includes(k)), maxDb: v > 0 ? fromDisplay(v, U()) : null };
    const list = [...(state.settings.gearSetups || [])];
    const i = list.findIndex(x => x.id === item.id);
    if (i >= 0) list[i] = item; else list.push(item);
    state.settings.gearSetups = list;
    state.settings.gearLast = item.id;
    save();
    toast(`Saved “${name}”`);
    ui.build.error = null;
    openSheet({ type: 'build' });
  },
  gearDelete() {
    const id = ui.sheet.id;
    state.settings.gearSetups = (state.settings.gearSetups || []).filter(x => x.id !== id);
    if (state.settings.gearLast === id) state.settings.gearLast = 'full';
    save();
    toast('Setup deleted');
    openSheet({ type: 'build' });
  },
  bMode(el) { ui.build.mode = el.dataset.v; ui.build.error = null; renderSheet(); },
  bUnit(el) { ui.build.unit = el.dataset.v; ui.build.error = null; renderSheet(); },
  bStep(el) {
    const b = ui.build;
    const d = +el.dataset.d;
    if (b.unit === 'sets') b.sets = Math.max(4, Math.min(60, b.sets + d * 2));
    else b.minutes = Math.max(15, Math.min(180, b.minutes + d * 5));
    b.error = null;
    renderSheet();
  },
  bMuscle(el) {
    const b = ui.build;
    const m = el.dataset.v;
    b.muscles = b.muscles.includes(m) ? b.muscles.filter(x => x !== m) : [...b.muscles, m];
    b.error = null;
    renderSheet();
  },
  doBuild() { ui.build.seed = 0; runBuild(); },
  bRaise() { const b = ui.build; b.unit = 'sets'; b.sets = b.muscles.length * 4; runBuild(); },
  bKeepTop() { const b = ui.build; b.muscles = b.error.ranked.slice(0, b.error.fit); runBuild(); },
  bpRegen() { ui.build.seed += 1; runBuild(); },
  bpBack() { openSheet({ type: 'build' }); },
  bpSwap(el) {
    const p = ui.build.plan;
    const it = p.items[+el.dataset.i];
    const inPlan = new Set(p.items.map(x => x.exId));
    const counts = usageCounts();
    ui.build.swapped = ui.build.swapped || {};
    const tried = (ui.build.swapped[it.muscle] ||= new Set());
    tried.add(it.exId);
    // Same muscle, not already in the workout; prefer the same region, then familiar lifts.
    const fits = x => !p.gear || fitsGear(x, p.gear.gear);
    let options = allExercises().filter(x => x.muscle === it.muscle && fits(x) && !inPlan.has(x.id) && !tried.has(x.id));
    if (!options.length) { tried.clear(); tried.add(it.exId); options = allExercises().filter(x => x.muscle === it.muscle && fits(x) && !inPlan.has(x.id)); }
    if (!options.length) { toast('No other exercises for this muscle'); return; }
    options.sort((a, b) => ((exerciseRegions(b)[it.region] || 0) - (exerciseRegions(a)[it.region] || 0)) || ((counts[b.id] || 0) - (counts[a.id] || 0)));
    const next = options[0];
    Object.assign(it, { exId: next.id, region: primaryRegion(next), reason: 'Swapped in', isNew: !counts[next.id] });
    renderSheet();
  },
  bpRemove(el) {
    const p = ui.build.plan;
    p.items.splice(+el.dataset.i, 1);
    p.totalSets = p.items.reduce((s, x) => s + x.sets, 0);
    p.muscles = p.muscles.filter(m => p.items.some(x => x.muscle === m));
    renderSheet();
  },
  bpStart() {
    const p = ui.build.plan;
    if (!p?.items.length) return;
    startWorkout(CUSTOM_SPLIT.id, { exercises: p.items.map(i => ({ exId: i.exId, sets: i.sets })) }, null, 'Built workout', p.gear ? { gear: p.gear } : {});
  },
  bpSave() {
    const name = $('#bpName').value.trim();
    if (!name) { toast('Give it a name'); $('#bpName').focus(); return; }
    const p = ui.build.plan;
    state.templates.push({ id: 't_' + uid(), splitId: CUSTOM_SPLIT.id, name, exercises: p.items.map(i => ({ exId: i.exId, sets: i.sets })), ...(p.gear ? { gear: p.gear } : {}) });
    save();
    toast(`Saved “${name}”`);
  },

  // Neglected regions
  snoozeRegion(el) {
    state.settings.neglectSnooze = { ...state.settings.neglectSnooze, [el.dataset.r]: new Date(Date.now() + 7 * DAY).toISOString() };
    save();
    toast('Snoozed for a week');
    render();
  },
  ignoreRegion(el) {
    const r = el.dataset.r;
    withUndo(`Stopped tracking ${REGIONS[r].name.toLowerCase()}`, () => {
      state.settings.ignoredRegions = [...new Set([...state.settings.ignoredRegions, r])];
      save();
    });
    render();
  },
  unignoreRegion(el) {
    state.settings.ignoredRegions = state.settings.ignoredRegions.filter(r => r !== el.dataset.r);
    save();
    renderSheet();
    render();
  },
  // One tip per workout: adding the suggestion also retires the tip.
  tipAdd(el) { state.activeWorkout.tipDismissed = true; addExercise(el.dataset.id); },
  tipDismiss() { state.activeWorkout.tipDismissed = true; save(); render(); },
  range(el) {
    ui.ranges[el.dataset.k] = el.dataset.v;
    try { localStorage.setItem('liftlog.ranges', JSON.stringify(ui.ranges)); } catch { /* per-device nicety only */ }
    render();
  },
  recapNav(el) { ui.recapOffset = Math.min(0, (ui.recapOffset || 0) + +el.dataset.d); render(); },

  // Sharing
  async shareWorkout(el) {
    const w = state.workouts.find(x => x.id === el.dataset.id);
    if (!w) return;
    const dt = dayType(w.dayType);
    const sets = w.exercises.reduce((n, e) => n + workingSets(e).length, 0);
    const mins = Math.max(1, Math.round((new Date(w.finishedAt || w.date) - new Date(w.date)) / 60000));
    const lifts = w.exercises.map(e => {
      const ex = exercise(e.exId);
      const ws = workingSets(e);
      const score = s => epley(loadOf(ex, s.weight, w.date), s.reps);
      const top = ws.reduce((b, s) => (!b || score(s) > score(b) ? s : b), null);
      return [ex.name, top ? `${weightLabel(ex, top.weight)} × ${top.reps}${ws.length > 1 ? ` · ${ws.length} sets` : ''}` : '', ws.some(s => s.pr)];
    }).sort((a, b) => b[2] - a[2]); // PRs first, so they make the card
    const blob = await workoutCard({
      color: dt.color, icon: dt.icon, title: dt.name, date: fmtDate(w.date),
      stats: [[String(mins), 'minutes'], [String(sets), 'sets'], [fmtK(toDisplay(workoutVolume(w), U())), `${wu()} moved`]],
      lifts, footer: 'Logged with LiftLog',
    });
    document.querySelector('.celebrate')?.remove();
    openSheet({ type: 'share', blob, url: URL.createObjectURL(blob), name: `liftlog-${w.date.slice(0, 10)}.png` });
  },
  async doShare() {
    const s = ui.sheet;
    try { await shareOrDownload(s.blob, s.name, 'My workout'); } catch (e) { if (e.name !== 'AbortError') toast('Could not share'); }
  },

  // Health
  healthView(el) { ui.healthView = el.dataset.v; render(true); },
  measureKind(el) { ui.measureKind = el.dataset.v; render(); },
  saveMeasure() {
    const kind = $('#mKind').value;
    const raw = parseFloat($('#mValue').value);
    const value = kind === 'bodyfat' ? raw : fromLength(raw, U());
    const date = $('#mDate').value || todayStr();
    if (!(value > 0 && value < 200)) { toast('Enter a value'); return; }
    const existing = state.measurements.find(m => m.kind === kind && m.date === date);
    if (existing) existing.value = value;
    else state.measurements.push({ id: uid(), date, kind, value });
    ui.measureKind = kind;
    save();
    toast('Saved');
    render();
  },
  delMeasure(el) {
    withUndo('Entry deleted', () => { state.measurements = state.measurements.filter(m => m.id !== el.dataset.id); save(); });
    render();
  },
  healthImportSheet() { openSheet({ type: 'healthImport' }); },
  async openPhoto(el) {
    const id = el.dataset.id;
    const blob = await photoBlob(id);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    if (ui.compareFrom && ui.compareFrom.id !== id) {
      const a = ui.compareFrom;
      ui.compareFrom = null;
      const items = [a, { id, date: el.dataset.date, url }].sort((x, y) => x.date.localeCompare(y.date));
      openSheet({ type: 'compare', items });
      return;
    }
    openSheet({ type: 'photo', id, date: el.dataset.date, url });
  },
  cancelCompare() { ui.compareFrom = null; render(); },
  comparePick() {
    ui.compareFrom = { id: ui.sheet.id, date: ui.sheet.date, url: ui.sheet.url };
    closeSheet();
    toast('Now tap another photo to compare');
  },
  async deletePhoto() {
    if (!confirm('Delete this photo? This can’t be undone.')) return;
    await deletePhoto(ui.sheet.id);
    closeSheet();
    render();
  },
  warmup(el) {
    const c = setCtx(el);
    c.s.warmup = !c.s.warmup;
    save();
    refreshCard(c.card);
  },
  addSet(el) {
    const c = setCtx(el);
    const prev = c.e.sets.at(-1);
    const si = c.e.sets.filter(x => !x.warmup).length; // working-set position (warm-ups don't count)
    const ns = { weight: prev?.weight ?? null, reps: null, target: null, done: false };
    if (c.ctx === 'active' && c.e.suggestion && ns.weight != null) {
      const reps = targetFor(c.e.suggestion, c.ex, ns.weight, si, bodyweightOn());
      if (reps) ns.target = { weight: ns.weight, reps };
    } else if (prev?.target) {
      ns.target = { ...prev.target };
    }
    c.e.sets.push(ns);
    save();
    // More sets here means more fatigue for the lifts after it.
    if (c.ctx === 'active') { refreshPlan(); render(); } else refreshCard(c.card);
  },
  removeSet(el) {
    const c = setCtx(el);
    if (c.e.sets.length <= 1) { toast('Remove the exercise from its menu instead'); return; }
    withUndo('Set removed', () => { c.e.sets.pop(); save(); });
    if (c.ctx === 'active') { refreshPlan(); render(); } else refreshCard(c.card);
  },
  removeEx(el) {
    const c = setCtx(el);
    withUndo(`Removed ${c.ex.name}`, () => {
      c.w.exercises.splice(+c.card.dataset.e, 1);
      if (c.ctx !== 'active' && !c.w.exercises.length) {
        state.workouts = state.workouts.filter(w => w !== c.w);
        ui.historyId = null;
      }
      if (c.ctx === 'active') refreshPlan();
      save();
    });
    render();
  },
  feel(el) {
    const c = setCtx(el);
    c.e.difficulty = el.dataset.v;
    save();
    c.card.querySelectorAll('.seg button').forEach(b => b.classList.toggle('on', b === el));
  },
  restSheet(el) { openSheet({ type: 'rest', exId: setCtx(el).e.exId }); },
  setRest(el) { applyRest(+el.dataset.v); },
  setRestCustom() { applyRest(parseInt($('#restCustom').value, 10)); },
  timerAdj(el) { adjustTimer(+el.dataset.d); },
  timerStop() { stopTimer(); if (ui.focus) focusRender(); },
  holdToggle(el) {
    const c = setCtx(el);
    const ei = +c.row.dataset.e, si = +c.row.dataset.s;
    if (holdingRow(c.ctx, ei, si)) {
      // Stop: the time becomes this set's seconds and the set is done.
      c.s.reps = Math.max(1, holdSecs());
      ui.hold = null;
      save();
      actions.done(c.row.querySelector('[data-act="done"]'));
      return;
    }
    stopTimer();
    unlockAudio();
    ui.hold = { ctx: c.ctx, ei, si, start: Date.now(), target: c.s.target?.reps || 0 };
    refreshRow(c.row);
  },
  focusHold() {
    const w = state.activeWorkout;
    const t = focusTarget(w);
    if (!t) return;
    const st = w.exercises[t.ei].sets[t.si];
    if (holdingRow('active', t.ei, t.si)) {
      st.reps = Math.max(1, holdSecs());
      ui.hold = null;
      save();
      actions.focusDone();
      return;
    }
    stopTimer();
    unlockAudio();
    ui.hold = { ctx: 'active', ei: t.ei, si: t.si, start: Date.now(), target: st.target?.reps || 0 };
    focusRender();
  },
  focusOpen() { if (!state.activeWorkout) return; ui.focus = true; closeSheet(); focusRender(); },
  focusClose() { ui.focus = false; closeFocusLayer(); render(); },
  focusStep(el) {
    const w = state.activeWorkout;
    const t = focusTarget(w);
    if (!t) return;
    const e = w.exercises[t.ei];
    const ex = exercise(e.exId);
    const st = e.sets[t.si];
    const d = +el.dataset.d;
    if (el.dataset.f === 'weight') {
      const inc = increment(ex);
      if (isAssist(ex)) st.weight = -Math.max(0, Math.round((-(st.weight ?? st.target?.weight ?? 0) + d * inc) / inc) * inc);
      else st.weight = Math.max(0, Math.round(((st.weight ?? st.target?.weight ?? 0) + d * inc) / inc) * inc);
      applyWeightChange(e, ex, st, bodyweightOn());
      $('#fW').value = fmtW(shownW(ex, st.weight));
      focusShowGoal(ex, st);
    } else {
      st.reps = Math.max(0, (st.reps ?? st.target?.reps ?? 0) + d);
      $('#fR').value = st.reps;
    }
    save();
    navigator.vibrate?.(4);
  },
  focusDone() {
    const w = state.activeWorkout;
    const t = focusTarget(w);
    if (!t) return;
    const e = w.exercises[t.ei];
    const ex = exercise(e.exId);
    const st = e.sets[t.si];
    if (st.reps == null) st.reps = st.target?.reps ?? null;
    if (st.weight == null) st.weight = st.target?.weight ?? (isBW(ex) ? 0 : null);
    if (st.reps == null || st.reps <= 0) { toast('Enter reps first'); return; }
    if (st.weight == null && !isBW(ex)) { toast(isAssist(ex) ? 'Enter assistance first' : 'Enter weight first'); return; }
    st.done = true;
    st.doneAt = new Date().toISOString();
    const c = { ctx: 'active', w, e, s: st, ex };
    let pr = false;
    if (!st.warmup) { const best = bestBefore(c); pr = best != null && epley(loadOf(ex, st.weight), st.reps) > best + 0.01; }
    st.pr = pr;
    unlockAudio();
    afterSet(c);
    if (!st.warmup && (!e.suggestion || e.suggestion.kind === 'guess')) calibrate(c);
    else if (!st.warmup) retargetRest(c);
    save();
    if (pr) { prToast(`${ex.name}: ${weightLabel(ex, st.weight)} × ${st.reps}`); navigator.vibrate?.([30, 40, 30]); }
    render();
  },
  focusSkip() {
    const w = state.activeWorkout;
    const t = focusTarget(w);
    if (!t) return;
    const e = w.exercises[t.ei];
    withUndo(`Skipped the rest of ${exercise(e.exId).name}`, () => { e.sets = e.sets.filter(x => x.done); if (!e.sets.length) w.exercises.splice(t.ei, 1); save(); });
    render();
  },
  timerMini() {
    ui.timerMini = !ui.timerMini;
    try { localStorage.setItem('liftlog.timerMini', ui.timerMini ? '1' : ''); } catch { /* private mode */ }
    tick();
  },

  finishSheet() { openSheet({ type: 'finish' }); },
  finish() { finishWorkout(); },
  setPhase(el) { state.settings.dietPhase = el.dataset.v; state.settings.phaseSince = new Date().toISOString(); state.settings.phaseHintSnooze = null; save(); toast(`Diet phase: ${PHASE_NAME[el.dataset.v]}`); if (ui.sheet) renderSheet(); render(); },
  setMaxSets(el) {
    state.settings.maxSets = el.dataset.v === 'auto' ? null : +el.dataset.v;
    save();
    toast(state.settings.maxSets ? `At most ${state.settings.maxSets} sets a lift, from your next workout` : 'Sets per lift: auto');
    if (ui.sheet) renderSheet();
    render();
  },
  setRepRange(el) {
    state.settings.repRange = el.dataset.v === 'auto' ? null : el.dataset.v.split('-').map(Number);
    save();
    toast(state.settings.repRange ? `Weighted lifts aim for ${state.settings.repRange.join('–')} reps, from your next workout` : 'Rep range: auto');
    if (ui.sheet) renderSheet();
    render();
  },
  setSupersets(el) { state.settings.supersets = el.dataset.v !== 'off'; save(); toast(state.settings.supersets ? 'Supersets on' : 'Supersets off: plans trim sets to fit your time instead'); if (ui.sheet) renderSheet(); render(); },
  phaseHintLater() { state.settings.phaseHintSnooze = new Date(Date.now() + 14 * DAY).toISOString(); save(); render(); },
  finishStale() { finishWorkout(new Date(lastActive(state.activeWorkout)).toISOString()); },
  // Sets with reps typed in but not ticked: tick them, then save.
  finishTyped() {
    for (const e of state.activeWorkout.exercises) {
      const ex = exercise(e.exId);
      for (const s of e.sets) if (!s.done && s.reps > 0 && (s.weight != null || isBW(ex))) { s.done = true; s.doneAt = new Date().toISOString(); }
    }
    finishWorkout();
  },
  discard() {
    ui.focus = false;
    if (!confirm('Discard this workout? Nothing from it will be saved.')) return;
    withUndo('Workout discarded', () => { state.activeWorkout = null; save(); });
    stopTimer();
    releaseWakeLock();
    closeSheet();
    render();
  },

  openWorkout(el) { ui.historyId = el.dataset.id; render(); window.scrollTo(0, 0); },
  histBack() { ui.historyId = null; render(); },
  deleteWorkout() {
    withUndo('Workout deleted', () => { state.workouts = state.workouts.filter(w => w.id !== ui.historyId); save(); });
    ui.historyId = null;
    render();
  },

  metric(el) { ui.progressMetric = el.dataset.v; render(); },

  saveBW() {
    const lb = fromDisplay(parseFloat($('#bwInput').value), U());
    const date = $('#bwDate').value || todayStr();
    if (!(lb > 50 && lb < 700)) { toast(`Enter a weight in ${wu()}`); return; }
    const existing = state.bodyweight.find(b => b.date === date);
    if (existing) existing.lb = lb;
    else state.bodyweight.push({ id: uid(), date, lb });
    save();
    toast('Weight saved');
    render();
  },
  delBW(el) {
    withUndo('Entry deleted', () => { state.bodyweight = state.bodyweight.filter(b => b.id !== el.dataset.id); save(); });
    render();
  },

  defaultRest(el) { state.settings.defaultRest = +el.dataset.v; save(); renderSheet(); },
  export() { exportBackup(); },
  import() { $('#importFile').click(); },
  reloadApp() { flushSave(); location.reload(); },
  wipe() {
    if (!confirm('Delete ALL workouts, bodyweight and settings from this phone?')) return;
    if (!confirm('Are you sure? This cannot be undone unless you have a backup.')) return;
    replaceState({});
    closeSheet();
    render();
  },
};

function applyRest(secs) {
  if (!(secs >= 10 && secs <= 900)) { toast('Pick 10–900 seconds'); return; }
  state.exerciseSettings[ui.sheet.exId] = { ...(state.exerciseSettings[ui.sheet.exId] || {}), rest: secs };
  save();
  closeSheet();
  render();
}

// Hold a lift's card, then drag it to reorder the workout (supersets move together).
const WORKOUT_CARDS = '.active > .ex-card[data-w="active"]';
cardDrag({
  selector: WORKOUT_CARDS,
  // Set rows have their own press-and-hold (+/- repeat); typing never drags.
  ignore: 'input, textarea, select, .set-row',
  blockOf: card => {
    const w = state.activeWorkout;
    const e = w?.exercises[+card.dataset.e];
    if (!e?.group) return [card];
    return [...document.querySelectorAll(WORKOUT_CARDS)].filter(c => w.exercises[+c.dataset.e]?.group === e.group);
  },
  onDrop: order => {
    const w = state.activeWorkout;
    if (!w || order.length !== w.exercises.length || new Set(order).size !== order.length) { render(); return; }
    w.exercises = order.map(i => w.exercises[i]);
    // A lift's place in the workout changes how tired it is: goals for lifts
    // not started yet follow (refreshPlan keeps weights you've changed).
    refreshPlan();
    save();
    render();
  },
});

document.addEventListener('click', ev => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  // A press-and-hold already stepped; skip the click that follows it.
  if (el.dataset.act === 'step' && hold.repeated) { hold.repeated = false; return; }
  const fn = actions[el.dataset.act];
  if (fn) { ev.preventDefault(); fn(el); }
});

// Press and hold a +/− button to keep stepping.
const hold = { timer: null, interval: null, repeated: false };
function endHold() {
  clearTimeout(hold.timer);
  clearInterval(hold.interval);
  hold.timer = hold.interval = null;
}
document.addEventListener('pointerdown', ev => {
  const el = ev.target.closest('[data-act="step"]');
  if (!el) return;
  hold.repeated = false;
  endHold();
  hold.timer = setTimeout(() => {
    hold.interval = setInterval(() => { hold.repeated = true; actions.step(el); }, 110);
  }, 420);
});
['pointerup', 'pointercancel', 'pointerleave'].forEach(t => document.addEventListener(t, endHold, true));

document.addEventListener('input', ev => {
  const el = ev.target;
  if (el.id === 'pickerSearch') {
    ui.pickQuery = el.value;
    $('#pickerList').innerHTML = pickerList(el.value);
    const fl = $('#pickFilters'); if (fl) fl.innerHTML = pickFiltersHtml();
    return;
  }
  if (el.id === 'fW' || el.id === 'fR') {
    const w = state.activeWorkout;
    const t = w && focusTarget(w);
    if (!t) return;
    const e = w.exercises[t.ei];
    const ex = exercise(e.exId);
    const st = e.sets[t.si];
    let v = el.value.trim() === '' ? null : parseFloat(el.value);
    if (v != null && Number.isNaN(v)) return;
    if (el.id === 'fW') {
      st.weight = v == null ? null : fromDisplay(v, U()) * (isAssist(ex) ? -1 : 1);
      if (st.weight != null) applyWeightChange(e, ex, st, bodyweightOn());
      focusShowGoal(ex, st);
    } else st.reps = v == null ? null : Math.round(v);
    saveSoon();
    return;
  }
  if (el.id === 'swapSearch') { ui.sheet.q = el.value; $('#swapList').innerHTML = swapListHtml(); return; }
  // The lift's note saves as you type; the card shows it once the menu closes.
  if (el.id === 'exNote' && ui.sheet?.type === 'exmenu') {
    const e = state.activeWorkout?.exercises[ui.sheet.ei];
    if (e) { state.exerciseSettings[e.exId] = { ...(state.exerciseSettings[e.exId] || {}), note: el.value.trim() || undefined }; saveSoon(); ui.noteEdited = true; }
    return;
  }
  if (el.id === 'matchSearch') { ui.matchQ = el.value; $('#matchList').innerHTML = matchListHtml(); return; }
  if (el.id === 'cName') { $('#cMatches').innerHTML = customMatchesHtml(el.value, $('#cMuscle')?.value); return; }
  // Keep typed names in the draft so re-rendering the sheet doesn't lose them.
  if (el.id === 'spName' || el.id === 'tplName' || el.id === 'gearName') { ui.sheet.draft.name = el.value; return; }
  if (el.id === 'gearMaxDb') { ui.sheet.draft.maxDbTxt = el.value; return; }
  const f = el.dataset.field;
  if (f === 'weight' || f === 'reps') {
    const c = setCtx(el);
    let v = el.value.trim() === '' ? null : parseFloat(el.value);
    if (f === 'weight' && v != null && !Number.isNaN(v)) v = fromDisplay(v, U()) * (isAssist(c.ex) ? -1 : 1);
    if (v != null && Number.isNaN(v)) return;
    c.s[f] = v;
    if (f === 'weight') retarget(c);
    saveSoon();
    if (f === 'weight' && c.ctx === 'active') syncAfterWeight(c); else syncRow(c.row, c.s);
  }
});

// Update a row's goal/miss state in place. Replacing the row here would
// steal focus from the input the user is moving to.
function syncRow(row, s) {
  const status = setStatus(s);
  row.classList.toggle('miss', status === 'miss');
  row.classList.toggle('near', status === 'near');
  const reps = row.querySelector('[data-field="reps"]');
  reps.placeholder = s.target ? s.target.reps : 'reps';
  let goal = row.querySelector('.goal');
  if (s.target && !goal) {
    goal = document.createElement('div');
    goal.className = 'goal';
    row.appendChild(goal);
  }
  if (goal) goal.textContent = goalText(s, exercise(getW(row.dataset.w).exercises[+row.dataset.e].exId));
}

document.addEventListener('change', async ev => {
  const el = ev.target;
  if (el.dataset.field === 'progressEx') { ui.progressEx = el.value; render(); return; }
  if (el.id === 'cMuscle') { $('#cRegion').innerHTML = regionOptions(el.value); return; }
  if (el.id === 'suFresh') { ui.setup.fresh = el.checked; return; }
  if (el.id === 'photoInput' && el.files[0]) {
    const file = el.files[0];
    el.value = '';
    toast('Saving photo…');
    try {
      await addPhoto(file, $('#photoDate')?.value || todayStr(), uid());
      render();
    } catch (e) {
      alert('Could not save photo: ' + e.message);
    }
    return;
  }
  if (el.id === 'healthFile' && el.files[0]) {
    const file = el.files[0];
    el.value = '';
    const prog = $('#importProg');
    try {
      const data = await readHealthExport(file, f => { if (prog) prog.textContent = `Reading… ${Math.round(f * 100)}%`; });
      let added = 0;
      const haveBW = new Set(state.bodyweight.map(b => b.date));
      for (const [date, lb] of Object.entries(data.weight || {})) {
        if (!haveBW.has(date) && lb > 50 && lb < 700) { state.bodyweight.push({ id: uid(), date, lb }); added++; }
      }
      for (const kind of ['bodyfat', 'waist']) {
        const have = new Set(state.measurements.filter(m => m.kind === kind).map(m => m.date));
        for (const [date, value] of Object.entries(data[kind] || {})) {
          if (!have.has(date)) { state.measurements.push({ id: uid(), date, kind, value }); added++; }
        }
      }
      save();
      closeSheet();
      render();
      toast(added ? `Imported ${added} readings` : 'Nothing new to import');
    } catch (e) {
      if (prog) prog.textContent = 'Could not read that file: ' + e.message;
    }
  }
});

// Select the whole number on focus so typing replaces it.
document.addEventListener('focusin', ev => {
  if (ev.target.matches('.stepper input')) setTimeout(() => ev.target.select(), 0);
});

// ---------- Boot ----------
// Ask the browser to keep this app's data (helps on Android; iPhone keeps it
// for Home Screen apps).
navigator.storage?.persist?.().catch(() => {});
// Save anything typed when the app goes to the background.
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
window.addEventListener('pagehide', flushSave);
// Another LiftLog window saved: show its data instead of saving over it.
onOutsideChange(() => { render(); toast('Updated from your other LiftLog window'); });
// Saved data couldn't be read: say so, and offer a backup restore.
if (loadProblem) setTimeout(() => openSheet({ type: 'recover' }), 300);

if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
  // A new version took over while the app was open: offer to reload into it.
  const hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || document.querySelector('.update-banner')) return;
    const el = document.createElement('div');
    el.className = 'undo-toast update-banner';
    el.innerHTML = '<span>A new version of LiftLog is ready</span><button data-act="reloadApp">Reload</button>';
    document.body.appendChild(el);
  });
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
navigator.storage?.persist?.().catch(() => {});
if (state.activeWorkout) { ui.tab = 'workout'; requestWakeLock(); }
applyTheme();
syncAchievements(); // silently record anything already earned
render(true);
// First-run sheets, one after another: safety note, install help, a shared workout.
ui.bootQueue = [];
if (!state.settings.safetyAck) ui.bootQueue.push('safety');
if (!isStandalone() && !state.settings.installSeen && isPhone()) ui.bootQueue.push('install');
// A workout shared with "Train together": #join=<code>
(function openSharedWorkout() {
  const m = location.hash.match(/^#join=([A-Za-z0-9_-]+)$/);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  const shared = unpackWorkout(m[1]);
  if (!shared) { toast("That workout link didn't work"); return; }
  const p = pool();
  const resolved = resolveShared(shared, {
    has: id => allExercises().some(e => e.id === id), customs: state.customExercises, blocked: blocked(), muscles: MUSCLES, equipment: EQUIPMENT,
    // Same muscle part first: from your usual lifts, else anywhere in the library.
    replace: id => {
      const plan = state.plan || { profile: { equipment: 'gym', level: 'intermediate' } };
      const part = primaryRegion(exercise(id));
      const usual = replacementFor(id, { plan, exercises: p.exercises, lookup: exercise, blocked: blocked(), usage: p.usage });
      if (usual && primaryRegion(usual) === part) return usual;
      return replacementFor(id, { plan, exercises: allExercises().filter(e => !e.custom), lookup: exercise, blocked: blocked(), usage: p.usage }) || usual;
    },
  });
  if (!resolved.exercises.length) { toast('None of those exercises are available here'); return; }
  ui.join = { ...shared, resolved };
  ui.bootQueue.push('join');
})();
nextBootSheet();

// Settings sections: remember which are open.
document.addEventListener('toggle', ev => {
  const d = ev.target;
  if (!d.matches?.('details.set-sec')) return;
  if (d.open) ui.secOpen.add(d.dataset.sec); else ui.secOpen.delete(d.dataset.sec);
}, true);
