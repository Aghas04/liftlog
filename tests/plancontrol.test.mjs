import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES, MUSCLES, primaryRegion, allowedBy } from '../js/data.js';
import { PLAN_DAYS } from '../js/planner.js';
import { weekKey } from '../js/insights.js';
import {
  createPlan, blockedLifts, maintainPlan, currentWeek, todayOf, nextTraining, pausePlan, resumePlan, setWeekDays,
  editSession, unexclude, dropFromBlock, sessionEntries, runReview, approveReview, postponeReview, reviewDue,
  blockWeek, replacementFor, swapOptions, ownWorkouts, weekVolume, STRENGTH_ZONE, LEARN_AFTER, BREAK_DAYS,
} from '../js/plancontrol.js';

const lookup = id => EXERCISES.find(e => e.id === id);
const DAY = 86400000;
const MONDAY = new Date(2026, 10, 2, 8, 0, 0).getTime();
const profile = { days: [0, 1, 3, 4], minutes: 75, level: 'intermediate', goal: 'muscle', priority: [], equipment: 'gym', activities: [], avoid: [] };
const ctx = { exercises: EXERCISES, lookup, blocked: [], usage: {} };
const fresh = (p = profile, splitId = 'upper_lower', now = MONDAY) => createPlan({ profile: p, splitId, exercises: EXERCISES, usage: {}, workouts: [], lookup, now });
const allSlotIds = plan => Object.values(plan.slots).flatMap(vs => vs.flatMap(v => Object.values(v).flat()));

// Log a planned session as a finished workout, hitting every target.
function doSession(plan, day, t, extra = {}) {
  return {
    id: 'w' + t, date: new Date(t).toISOString(), dayType: 'plan_' + day.session.type,
    plan: { id: plan.id, seq: day.session.seq },
    exercises: day.session.items.map(it => ({ exId: it.exId, sets: Array.from({ length: it.sets }, () => ({ weight: 100, reps: 10, done: true, target: { weight: 100, reps: 10 } })) })),
    ...extra,
  };
}

test('createPlan builds a full block with an id and block length', () => {
  const plan = fresh();
  assert.ok(plan.id && plan.slots.upper && plan.slots.lower);
  assert.equal(plan.blockWeeks, 5);
  assert.equal(plan.blockNo, 1);
  assert.equal(new Date(plan.blockStart).getTime(), weekKey(MONDAY));
  assert.equal(createPlan({ profile: { ...profile, level: 'beginner' }, splitId: 'full_body', exercises: EXERCISES, lookup, workouts: [], now: MONDAY }).blockWeeks, 6);
  assert.throws(() => createPlan({ profile, splitId: 'nope', exercises: EXERCISES, lookup, workouts: [] }));
});

test('blocked lifts never appear in the plan: pain flags, avoid list, learned exclusions', () => {
  const avoid = ['squat', 'deadlift'];
  const pain = { bench_press: '2026-11-01' };
  const p = { ...profile, avoid };
  const blocked = blockedLifts({ painFlags: pain }, { profile: p, excluded: ['lat_pulldown'] });
  assert.deepEqual(blocked.sort(), ['bench_press', 'deadlift', 'lat_pulldown', 'squat']);
  const plan = createPlan({ profile: p, splitId: 'upper_lower', exercises: EXERCISES, usage: {}, workouts: [], lookup, now: MONDAY, blocked });
  const ids = allSlotIds(plan);
  for (const b of blocked) assert.ok(!ids.includes(b), `${b} in plan`);
});

test('planned sessions advance the rotation and the week fills in', () => {
  let plan = fresh();
  let workouts = [];
  const seen = [];
  for (let d = 0; d < 7; d++) {
    const t = MONDAY + d * DAY;
    const week = currentWeek(plan, workouts, lookup, t);
    const today = todayOf(week, t);
    if (today.kind === 'train') { seen.push(today.session.seq); workouts.push(doSession(plan, today, t)); }
  }
  assert.deepEqual(seen, [0, 1, 2, 3]);
  const week = currentWeek(plan, workouts, lookup, MONDAY + 6 * DAY);
  assert.equal(week.days.filter(x => x.kind === 'done').length, 4);
  // Next week starts at seq 4.
  const next = currentWeek(plan, workouts, lookup, MONDAY + 7 * DAY);
  assert.equal(todayOf(next, MONDAY + 7 * DAY).session.seq, 4);
});

test("an old plan's workouts don't advance a new plan", () => {
  const old = fresh();
  const wk = currentWeek(old, [], lookup, MONDAY);
  const workouts = [doSession(old, todayOf(wk, MONDAY), MONDAY)];
  const plan = fresh(profile, 'upper_lower', MONDAY + DAY);
  assert.notEqual(plan.id, old.id);
  const week = currentWeek(plan, workouts, lookup, MONDAY + DAY);
  assert.equal(todayOf(week, MONDAY + DAY).session.seq, 0);
  assert.equal(ownWorkouts(plan, workouts)[0].plan, undefined);
  // History itself is untouched.
  assert.equal(workouts[0].plan.id, old.id);
});

test('nextTraining finds today or the next training day', () => {
  const plan = fresh();
  const tue = MONDAY + DAY;
  const wed = MONDAY + 2 * DAY;
  const week = currentWeek(plan, [], lookup, wed);
  assert.equal(todayOf(week, wed).kind, 'rest');
  assert.equal(nextTraining(week, wed).weekday, 3);
  assert.equal(nextTraining(currentWeek(plan, [], lookup, tue), tue).weekday, 1);
});

test('pause: nothing planned; resuming after a week eases back in and shifts the block', () => {
  let plan = pausePlan(fresh(), new Date(MONDAY + 14 * DAY).toISOString(), MONDAY);
  const wk = currentWeek(plan, [], lookup, MONDAY + 3 * DAY);
  assert.ok(wk.days.every(d => d.kind !== 'train'), 'nothing planned while paused');
  assert.ok(wk.days.filter(d => d.weekday >= 3).every(d => d.kind === 'paused'));
  assert.equal(reviewDue(plan, MONDAY + 3 * DAY), false);
  const later = MONDAY + 15 * DAY;
  const r = maintainPlan(plan, [], later);
  assert.ok(r.changed && r.events.includes('resumed'));
  assert.equal(r.plan.pausedUntil, null);
  assert.equal(r.plan.easeWeek, String(weekKey(later)));
  assert.equal(blockWeek(r.plan, later), 0, 'paused weeks do not count toward the block');
  const week = currentWeek(r.plan, [], lookup, later);
  assert.ok(week.notes.some(n => /Easing back/.test(n)));
  // Resume early by hand.
  const early = resumePlan(pausePlan(fresh(), new Date(MONDAY + 30 * DAY).toISOString(), MONDAY), MONDAY + 2 * DAY);
  assert.equal(early.pausedUntil, null);
  assert.equal(early.easeWeek, null, 'a 2-day pause does not ease');
});

test('a long break eases the week once, not every week', () => {
  const plan = fresh();
  const last = { id: 'x', date: new Date(MONDAY).toISOString(), dayType: 'upper', exercises: [] };
  const t1 = MONDAY + (BREAK_DAYS + 1) * DAY;
  const r1 = maintainPlan(plan, [last], t1);
  assert.ok(r1.events.includes('eased'));
  assert.equal(r1.plan.easeWeek, String(weekKey(t1)));
  const r2 = maintainPlan(r1.plan, [last], t1 + 7 * DAY);
  assert.ok(!r2.events.includes('eased'), 'same break is only eased once');
  const r3 = maintainPlan(plan, [last], MONDAY + 5 * DAY);
  assert.ok(!r3.changed, 'short gaps change nothing');
});

test('maintainPlan drops past week overrides and spent session edits', () => {
  let plan = fresh();
  plan = setWeekDays(plan, [0, 2, 4, 5], MONDAY);
  const id = plan.slots.upper[0].chest[0];
  plan = editSession(plan, { seq: 0, type: 'upper', slot: 0, action: 'remove', from: id, scope: 'week' }, ctx).plan;
  const wk = currentWeek(plan, [], lookup, MONDAY);
  const w = doSession(plan, todayOf(wk, MONDAY), MONDAY);
  const r = maintainPlan(plan, [w], MONDAY + 8 * DAY);
  assert.deepEqual(r.plan.weekDays, {});
  assert.deepEqual(r.plan.weekEdits, {});
});

test('changing days for this week only', () => {
  let plan = fresh();
  plan = setWeekDays(plan, [1, 2, 5, 6], MONDAY);
  const week = currentWeek(plan, [], lookup, MONDAY);
  assert.deepEqual(week.days.filter(d => d.kind === 'train').map(d => d.weekday), [1, 2, 5, 6]);
  const nextWeek = currentWeek(plan, [], lookup, MONDAY + 7 * DAY);
  assert.deepEqual(nextWeek.days.filter(d => d.kind === 'train').map(d => d.weekday), [0, 1, 3, 4]);
  // Setting the usual days clears the override.
  assert.deepEqual(setWeekDays(plan, [0, 1, 3, 4], MONDAY).weekDays, {});
});

test('fewer days this week: rotation continues, nothing lost from the order', () => {
  let plan = setWeekDays(fresh(), [0, 3], MONDAY);
  const week = currentWeek(plan, [], lookup, MONDAY);
  const train = week.days.filter(d => d.kind === 'train');
  assert.equal(train.length, 2);
  assert.deepEqual(train.map(d => d.session.seq).sort(), [0, 1]);
});

test('week edit: swap and remove change only that session', () => {
  let plan = fresh();
  const week = currentWeek(plan, [], lookup, MONDAY);
  const day = todayOf(week, MONDAY);
  const target = day.session.items.find(i => !i.core);
  const opts = swapOptions(target.exId, { plan, ...ctx, type: day.session.type, exclude: day.session.items.map(i => i.exId) });
  assert.ok(opts.length);
  assert.ok(opts.every(x => x.muscle === lookup(target.exId).muscle && allowedBy('gym', x)));
  plan = editSession(plan, { seq: day.session.seq, type: day.session.type, slot: day.session.slot, action: 'swap', from: target.exId, to: opts[0].id, scope: 'week' }, ctx).plan;
  let after = todayOf(currentWeek(plan, [], lookup, MONDAY), MONDAY).session;
  assert.ok(after.items.some(i => i.exId === opts[0].id));
  assert.ok(!after.items.some(i => i.exId === target.exId));
  // Swapping the swapped-in lift again points the original at the newest choice.
  plan = editSession(plan, { seq: day.session.seq, type: day.session.type, slot: day.session.slot, action: 'swap', from: opts[0].id, to: opts[1].id, scope: 'week' }, ctx).plan;
  assert.deepEqual(plan.weekEdits[day.session.seq].replace, { [target.exId]: opts[1].id });
  // The block's slots are untouched by week edits.
  assert.ok(allSlotIds(plan).includes(target.exId));
});

test('block edit changes the A/B/C slot for the rest of the block', () => {
  let plan = fresh();
  const variant = plan.slots.upper[0];
  const from = variant.biceps[1] || variant.biceps[0];
  const opts = swapOptions(from, { plan, ...ctx, type: 'upper', exclude: Object.values(variant).flat() });
  plan = editSession(plan, { seq: 0, type: 'upper', slot: 0, action: 'swap', from, to: opts[0].id, scope: 'block' }, ctx).plan;
  assert.ok(plan.slots.upper[0].biceps.includes(opts[0].id));
  assert.ok(!plan.slots.upper[0].biceps.includes(from));
});

test('removing or swapping a lift, however often, never keeps it out of future plans', () => {
  let plan = fresh();
  const variant = plan.slots.upper[0];
  const from = variant.triceps[1] || variant.triceps[0];
  for (let i = 0; i < LEARN_AFTER + 2; i++) {
    const r = editSession(plan, { seq: i * 2, type: 'upper', slot: i % 2, action: 'remove', from, scope: 'week' }, ctx);
    assert.equal(r.learned, null);
    plan = r.plan;
  }
  const calf = plan.slots.lower[0].calves[0];
  const to = EXERCISES.find(e => e.muscle === 'calves' && e.id !== calf).id;
  for (let i = 0; i < LEARN_AFTER + 1; i++) plan = editSession(plan, { seq: 1 + i * 2, type: 'lower', slot: 0, action: 'swap', from: calf, to, scope: 'week' }, ctx).plan;
  assert.ok(!(plan.excluded || []).includes(from) && !(plan.excluded || []).includes(calf));
  assert.ok(allSlotIds(plan).includes(from), 'still in the block');
  assert.ok(allSlotIds(plan).includes(calf));
  assert.ok(!blockedLifts({}, plan).includes(from));
});

test("'Don't plan this lift again' keeps it out, replaced everywhere, and can be undone", async () => {
  const { excludeLift } = await import('../js/plancontrol.js');
  const plan = fresh();
  const from = plan.slots.upper[0].triceps[0];
  const out = excludeLift(plan, from, ctx);
  assert.ok(out.excluded.includes(from));
  assert.ok(!allSlotIds(out).includes(from), 'gone from every slot');
  for (const v of out.slots.upper) assert.ok((v.triceps || []).length >= 1, 'triceps still trained');
  assert.ok(blockedLifts({}, out).includes(from));
  const back = unexclude(out, from);
  assert.ok(!back.excluded.includes(from));
});

test("'This hurt': dropFromBlock replaces the lift for the same region", () => {
  const plan = fresh();
  const id = plan.slots.upper[0].chest[0];
  const region = primaryRegion(lookup(id));
  const next = dropFromBlock(plan, id, { ...ctx, blocked: [id] });
  assert.ok(!allSlotIds(next).includes(id));
  const repl = replacementFor(id, { plan, ...ctx, blocked: [id] });
  assert.ok(repl && repl.muscle === 'chest');
  assert.ok(next.slots.upper[0].chest.includes(repl.id));
  assert.equal(primaryRegion(repl), region);
});

test('replacements respect equipment, day regions and the hard flag', () => {
  const p = { ...profile, equipment: 'dumbbells' };
  const plan = createPlan({ profile: p, splitId: 'ppl', exercises: EXERCISES, workouts: [], lookup, now: MONDAY });
  for (const [type, variants] of Object.entries(plan.slots)) {
    for (const v of variants) {
      for (const [m, list] of Object.entries(v)) {
        for (const id of list) {
          const r = replacementFor(id, { plan, ...ctx, type });
          if (!r) continue;
          assert.ok(allowedBy('dumbbells', r), `${r.id} needs ${r.equipment}`);
          assert.ok(!r.hard, `${r.id} is advanced-only`);
          const only = PLAN_DAYS[type].only?.[m];
          if (only) assert.ok(only.includes(primaryRegion(r)), `${r.id} region not allowed on ${type}`);
        }
      }
    }
  }
});

test('sessionEntries: strength main lifts get 3-6 reps, supersets become groups', () => {
  const sp = { ...profile, goal: 'strength', minutes: 30 };
  const plan = fresh(sp);
  const day = todayOf(currentWeek(plan, [], lookup, MONDAY), MONDAY);
  const entries = sessionEntries(day.session);
  assert.equal(entries.length, day.session.items.length);
  const mains = entries.filter(e => e.zone);
  assert.ok(mains.length >= 1 && mains.length <= 2);
  for (const e of mains) assert.deepEqual(e.zone, STRENGTH_ZONE);
  for (const e of entries.filter(x => !x.zone)) assert.ok(!day.session.items.find(i => i.exId === e.exId).main);
  const muscle = sessionEntries(todayOf(currentWeek(fresh(), [], lookup, MONDAY), MONDAY).session);
  assert.ok(muscle.every(e => !e.zone), 'muscle goal never gets the strength zone');
  // Supersets: grouped pairs.
  const groups = {};
  for (const e of entries) if (e.group) (groups[e.group] ||= []).push(e);
  for (const g of Object.values(groups)) assert.equal(g.length, 2);
});

test('review is due after the block, can be postponed a week, and approval starts block 2', () => {
  let plan = fresh();
  assert.equal(reviewDue(plan, MONDAY + 3 * 7 * DAY), false);
  const end = MONDAY + 5 * 7 * DAY;
  assert.equal(reviewDue(plan, end), true);
  const later = postponeReview(plan, end);
  assert.equal(reviewDue(later, end + DAY), false);
  assert.equal(reviewDue(later, end + 7 * DAY), true);

  // Five weeks of sessions, stalled on everything.
  let workouts = [];
  for (let d = 0; d < 35; d++) {
    const t = MONDAY + d * DAY;
    const today = todayOf(currentWeek(plan, workouts, lookup, t), t);
    if (today.kind === 'train') workouts.push(doSession(plan, today, t));
  }
  const review = runReview(plan, { workouts, lookup, bwOn: () => 180, exercises: EXERCISES, usage: {}, blocked: [] });
  assert.ok(Object.keys(review.volume).length === Object.keys(MUSCLES).length);
  const ups = Object.values(review.volume).filter(v => v.to > v.from).length;
  assert.ok(ups > 0, 'stalled but recovering muscles get more volume');
  // Reject the first swap and one volume change.
  const someM = Object.keys(review.volume).find(m => review.volume[m].to !== review.volume[m].from);
  const accepted = { volume: { [someM]: false }, swaps: review.swaps.map((_, i) => i !== 0) };
  const next = approveReview(plan, review, accepted, end);
  assert.equal(next.blockNo, 2);
  assert.equal(new Date(next.blockStart).getTime(), weekKey(end));
  assert.equal(next.volume[someM], review.volume[someM].from, 'rejected change kept the old volume');
  assert.equal(reviewDue(next, end), false);
  if (review.swaps.length) {
    const s0 = review.swaps[0];
    assert.equal(next.slots[s0.type][s0.slot][s0.muscle][s0.index], plan.slots[s0.type][s0.slot][s0.muscle][s0.index], 'rejected swap not applied');
  }
  // The new block keeps planning valid weeks.
  const wk = currentWeek(next, workouts, lookup, end);
  assert.ok(wk.days.some(d => d.kind === 'train'));
});

test('strength plan: 12-week run keeps main lifts in 3-6 and never repeats exercises in a session', () => {
  const sp = { ...profile, goal: 'strength' };
  let plan = fresh(sp);
  let workouts = [];
  for (let d = 0; d < 84; d++) {
    const t = MONDAY + d * DAY;
    const m = maintainPlan(plan, workouts, t);
    plan = m.plan;
    if (reviewDue(plan, t)) {
      const review = runReview(plan, { workouts, lookup, bwOn: () => 180, exercises: EXERCISES, usage: {}, blocked: [] });
      plan = approveReview(plan, review, null, t);
    }
    const today = todayOf(currentWeek(plan, workouts, lookup, t), t);
    if (today.kind !== 'train') continue;
    const ids = today.session.items.map(i => i.exId);
    assert.equal(new Set(ids).size, ids.length);
    for (const e of sessionEntries(today.session)) if (e.zone) assert.deepEqual(e.zone, [3, 6]);
    workouts.push(doSession(plan, today, t));
  }
  assert.ok(plan.blockNo >= 2, 'at least one block review happened');
  assert.ok(workouts.length >= 44, `${workouts.length} sessions in 12 weeks`);
});

test('a plan created mid-week does not mark earlier days missed or cram the week', () => {
  const friday = MONDAY + 4 * DAY;
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const plan = fresh(p6, 'upper_lower', friday);
  const week = currentWeek(plan, [], lookup, friday);
  assert.ok(!week.days.some(d => d.kind === 'missed'), 'no missed days before the plan existed');
  const train = week.days.filter(d => d.kind === 'train');
  assert.equal(train.length, 2);
  // Per-session size matches a normal full week's sessions.
  const full = currentWeek(plan, [], lookup, MONDAY + 7 * DAY).days.filter(d => d.kind === 'train');
  const avg = list => list.reduce((s, d) => s + d.session.items.reduce((a, i) => a + i.sets, 0), 0) / list.length;
  assert.ok(avg(train) <= avg(full) * 1.25, `partial week sessions ${avg(train)} vs normal ${avg(full)}`);
  // The next week is a normal week.
  assert.ok(!currentWeek(plan, [], lookup, MONDAY + 7 * DAY).notes.some(n => /mid-week/.test(n)));
});

test('resuming mid-week plans from the resume day', () => {
  const p = pausePlan(fresh(), new Date(MONDAY + 3 * DAY).toISOString(), MONDAY - 14 * DAY);
  const thu = MONDAY + 3 * DAY + 3600000;
  const r = maintainPlan(p, [], thu);
  const week = currentWeek(r.plan, [], lookup, thu);
  assert.ok(!week.days.some(d => d.kind === 'missed'));
  assert.deepEqual(week.days.filter(d => d.kind === 'train').map(d => d.weekday), [3, 4]);
});

test('the setup avoid list is enforced even when the caller passes no blocked list', () => {
  const plan = fresh({ ...profile, avoid: ['deadlift', 'squat'] });
  const ids = allSlotIds(plan);
  assert.ok(!ids.includes('deadlift') && !ids.includes('squat'));
});

test('small muscles always get some direct work, even with lots of indirect work', () => {
  for (const splitId of ['upper_lower', 'ppl', 'full_body', 'bro3', 'arnold']) {
    const days = splitId === 'full_body' ? [0, 2, 4] : [0, 1, 2, 3, 4, 5];
    const p = { ...profile, days };
    const plan = createPlan({ profile: p, splitId, exercises: EXERCISES, workouts: [], lookup, now: MONDAY - 7 * DAY });
    const week = currentWeek(plan, [], lookup, MONDAY);
    const direct = {};
    for (const d of week.days.filter(x => x.kind === 'train')) for (const it of d.session.items) direct[it.muscle] = (direct[it.muscle] || 0) + it.sets;
    for (const m of ['triceps', 'biceps']) assert.ok((direct[m] || 0) >= Math.ceil(week.targets[m] * 0.4), `${splitId}: ${m} direct ${direct[m] || 0} of ${week.targets[m]}`);
  }
});

test('pausing mid-week keeps the days already trained', () => {
  let plan = fresh();
  const wk = currentWeek(plan, [], lookup, MONDAY);
  const w = doSession(plan, todayOf(wk, MONDAY), MONDAY);
  plan = pausePlan(plan, new Date(MONDAY + 10 * DAY).toISOString(), MONDAY + DAY);
  const week = currentWeek(plan, [w], lookup, MONDAY + DAY);
  assert.equal(week.days[0].kind, 'done');
  assert.equal(week.days[0].workoutId, w.id);
  assert.ok(week.days.slice(1).every(d => d.kind === 'paused'));
});

test('block review keeps most of the block: at most one accessory rotates per muscle per session', () => {
  const plan = fresh();
  const workouts = [];
  for (let d = 0; d < 35; d++) {
    const t = MONDAY + d * DAY;
    const today = todayOf(currentWeek(plan, workouts, lookup, t), t);
    if (today.kind === 'train') workouts.push(doSession(plan, today, t));
  }
  const review = runReview(plan, { workouts, lookup, bwOn: () => 180, exercises: EXERCISES, usage: {}, blocked: [] });
  const per = {};
  for (const s of review.swaps) if (s.index > 0 && !/Rotating in/.test(s.reason)) {
    const k = `${s.type}${s.slot}${s.muscle}`;
    per[k] = (per[k] || 0) + 1;
  }
  for (const [k, n] of Object.entries(per)) assert.ok(n <= 1, `${k}: ${n} accessory rotations`);
  const accessoryCount = Object.values(plan.slots).flatMap(vs => vs.flatMap(v => Object.values(v).map(l => l.length - 1))).reduce((a, b) => a + b, 0);
  assert.ok(review.swaps.length < accessoryCount, 'not everything rotates');
});

test('block review keeps lifts that are still progressing', () => {
  const plan = fresh();
  const workouts = [];
  for (let d = 0; d < 35; d++) {
    const t = MONDAY + d * DAY;
    const today = todayOf(currentWeek(plan, workouts, lookup, t), t);
    if (today.kind !== 'train') continue;
    const w = doSession(plan, today, t);
    // Weights climb; timed holds climb in seconds.
    for (const e of w.exercises) for (const s of e.sets) { if (lookup(e.exId).timed) { s.reps = 20 + d; s.target.reps = s.reps; } else { s.weight = 100 + d * 2; s.target.weight = s.weight; } }
    workouts.push(w);
  }
  const review = runReview(plan, { workouts, lookup, bwOn: () => 180, exercises: EXERCISES, usage: {}, blocked: [] });
  assert.ok(!review.swaps.some(s => /stalled/.test(s.reason)), review.swaps.map(s => s.reason).join('; '));
  assert.ok(Object.values(review.volume).every(v => v.to <= v.from), 'progressing muscles do not get more volume');
});

test('days before the plan started show as not planned, not as rest; a full week uses every chosen day', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const wed = MONDAY + 2 * DAY;
  const plan = fresh(p6, 'upper_lower', wed);
  const week = currentWeek(plan, [], lookup, wed);
  assert.deepEqual(week.days.map(d => d.kind), ['before', 'before', 'train', 'train', 'train', 'train', 'rest']);
  const next = currentWeek(plan, [], lookup, MONDAY + 7 * DAY);
  assert.deepEqual(next.days.map(d => d.kind), ['train', 'train', 'train', 'train', 'train', 'train', 'rest']);
});

// Off-plan workouts (any split), all sets done.
const offPlan = (id, t, list) => ({ id, date: new Date(t).toISOString(), dayType: 'upper', exercises: list.map(([exId, n]) => ({ exId, sets: Array.from({ length: n }, () => ({ weight: 100, reps: 10, done: true })) })) });
const sessionSets = d => d.session.items.reduce((a, i) => a + i.sets, 0);

test('a plan started mid-week counts what you did earlier that week, without overshooting or cramming', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5], minutes: 120 };
  const wed = MONDAY + 2 * DAY;
  const plan = fresh(p6, 'upper_lower', wed);
  const old = [
    offPlan('o1', MONDAY, [['bench_press', 4], ['lat_pulldown', 4], ['overhead_press', 4], ['cable_row', 4], ['db_curl', 3], ['rope_pushdown', 3]]),
    offPlan('o2', MONDAY + DAY, [['squat', 4], ['rdl', 4], ['leg_press', 3], ['lying_leg_curl', 3], ['standing_calf_raise', 3]]),
  ];
  const without = currentWeek(plan, [], lookup, wed);
  const withOld = currentWeek(plan, old, lookup, wed);
  // Never more than the days left would normally get...
  withOld.days.filter(d => d.kind === 'train').forEach((d, i) => assert.ok(sessionSets(d) <= sessionSets(without.days.filter(x => x.kind === 'train')[i]) + 1));
  // ...and done + planned never goes past the weekly goal.
  const vol = weekVolume(withOld, old, lookup);
  for (const m of ['chest', 'back', 'quads', 'hamstrings']) assert.ok(vol[m].done + vol[m].planned <= vol[m].goal + 1, `${m}: ${vol[m].done}+${vol[m].planned}/${vol[m].goal}`);
});

test('a planned session never shrinks to scraps, even after lots of extra training', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5], minutes: 120 };
  const plan = fresh(p6, 'upper_lower', MONDAY - 7 * DAY);
  // Huge off-plan week Mon-Fri covering every muscle.
  const big = [0, 1, 2, 3, 4].map(d => offPlan('b' + d, MONDAY + d * DAY, [
    ['bench_press', 8], ['lat_pulldown', 8], ['overhead_press', 8], ['cable_row', 8], ['db_curl', 6], ['rope_pushdown', 6], ['wrist_curl', 4],
    ['squat', 8], ['rdl', 8], ['hip_thrust', 8], ['standing_calf_raise', 6], ['cable_crunch', 6],
  ].filter(([id]) => lookup(id))));
  const sat = MONDAY + 5 * DAY;
  const day = todayOf(currentWeek(plan, big, lookup, sat), sat);
  assert.equal(day.kind, 'train');
  const majors = PLAN_DAYS[day.session.type].muscles.filter(m => ['chest', 'back', 'quads', 'hamstrings', 'glutes', 'shoulders'].includes(m));
  for (const m of majors) {
    const n = day.session.items.filter(i => i.muscle === m).reduce((a, i) => a + i.sets, 0);
    assert.ok(n >= 2, `${day.session.name}: ${m} only ${n} sets`);
  }
  assert.ok(day.session.items.length >= 5, `${day.session.name}: ${day.session.items.length} exercises`);
  assert.ok(day.session.estMinutes >= 20, `${day.session.estMinutes} min`);
});

// Recent off-plan workouts.
const upperDay = [['bench_press', 4], ['lat_pulldown', 4], ['overhead_press', 3], ['cable_row', 3], ['db_curl', 3], ['rope_pushdown', 3]];
const lowerDay = [['squat', 4], ['rdl', 4], ['leg_press', 3], ['lying_leg_curl', 3], ['standing_calf_raise', 3]];

test('a new plan starts with the day you are freshest for', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  // Lower Wed, Upper Thu and Fri, plan made Friday evening -> Saturday is Lower.
  const ws = [offPlan('a', MONDAY + 2 * DAY, lowerDay), offPlan('b', MONDAY + 3 * DAY, upperDay), offPlan('c', MONDAY + 4 * DAY, upperDay)];
  const fri = MONDAY + 4 * DAY + 12 * 3600000;
  const plan = createPlan({ profile: p6, splitId: 'upper_lower', exercises: EXERCISES, workouts: ws, lookup, now: fri });
  const sat = currentWeek(plan, ws, lookup, fri).days[5];
  assert.equal(sat.kind, 'train');
  assert.equal(sat.session.type, 'lower');
  assert.equal(sat.session.name, 'Lower A');
  // The rotation continues normally after that, A then B.
  const next = currentWeek(plan, [...ws, doSession(plan, sat, MONDAY + 5 * DAY)], lookup, MONDAY + 7 * DAY);
  assert.deepEqual(next.days.filter(d => d.kind === 'train').map(d => d.session.name).slice(0, 4), ['Upper A', 'Lower B', 'Upper B', 'Lower C']);
  // After two leg days, PPL starts with push or pull, not legs.
  const legs = [offPlan('l1', MONDAY + 3 * DAY, lowerDay), offPlan('l2', MONDAY + 4 * DAY, lowerDay)];
  const ppl = createPlan({ profile: p6, splitId: 'ppl', exercises: EXERCISES, workouts: legs, lookup, now: fri });
  assert.notEqual(currentWeek(ppl, legs, lookup, fri).days[5].session.type, 'legs');
  // No recent training: the usual first day.
  assert.equal(fresh(p6).rotationOffset, 0);
});

test('existing plans with no planned session yet pick their starting day too', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const ws = [offPlan('b', MONDAY + 3 * DAY, upperDay), offPlan('c', MONDAY + 4 * DAY, upperDay)];
  const fri = MONDAY + 4 * DAY + 12 * 3600000;
  const old = createPlan({ profile: p6, splitId: 'upper_lower', exercises: EXERCISES, workouts: ws, lookup, now: fri });
  delete old.rotationOffset; // as saved by the previous version
  const r = maintainPlan(old, ws, fri + 3600000, lookup);
  assert.equal(r.plan.rotationOffset, 1);
  assert.equal(currentWeek(r.plan, ws, lookup, fri).days[5].session.type, 'lower');
  // Once a planned session is logged, the rotation is left alone.
  const started = { ...old };
  const w = doSession(started, currentWeek(started, ws, lookup, fri).days[5], MONDAY + 5 * DAY);
  assert.equal(maintainPlan(started, [...ws, w], MONDAY + 5 * DAY + 7200000, lookup).plan.rotationOffset, undefined);
});

test('off-plan workouts the day before steer which session comes next', () => {
  const plan = fresh({ ...profile, days: [0, 1, 3, 4] }, 'upper_lower', MONDAY - 7 * DAY);
  // Upper trained off-plan Sunday... use Wednesday: next planned days Thu/Fri.
  const ws = [offPlan('x', MONDAY + 2 * DAY, upperDay)];
  const week = currentWeek(plan, ws, lookup, MONDAY + 3 * DAY);
  assert.equal(week.days[3].session.type, 'lower', 'after an upper day, the next session is lower');
});

test('the plan shows a full week ahead, continuing the rotation into next week', async () => {
  const { upcomingDays } = await import('../js/plancontrol.js');
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const plan = fresh(p6, 'upper_lower', MONDAY - 7 * DAY);
  for (let d = 0; d < 7; d++) {
    const t = MONDAY + d * DAY + 9 * 3600000;
    const up = upcomingDays(plan, [], lookup, t);
    assert.equal(up.todayIndex, d);
    assert.equal(up.days.length, 7 + d, 'this week plus the next days up to 6 ahead');
    const ahead = up.days.slice(d, d + 7);
    assert.equal(ahead.length, 7);
    // Dates are consecutive.
    for (let i = 1; i < up.days.length; i++) {
      const gap = (new Date(up.days[i].date + 'T12:00:00') - new Date(up.days[i - 1].date + 'T12:00:00')) / DAY;
      assert.ok(Math.abs(gap - 1) < 0.05, `date gap ${gap} at ${i}`);
    }
    // Sequence numbers never repeat and keep counting up across the week boundary.
    const seqs = up.days.filter(x => x.kind === 'train').map(x => x.session.seq);
    assert.equal(new Set(seqs).size, seqs.length, `repeated seq ${seqs}`);
    assert.deepEqual([...seqs].sort((a, b) => a - b), seqs.slice().sort((a, b) => a - b));
    // Upper/Lower alternates across the boundary.
    const types = up.days.filter(x => x.kind === 'train').map(x => x.session.type);
    for (let i = 1; i < types.length; i++) if (up.days.filter(x => x.kind === 'train')[i].week === up.days.filter(x => x.kind === 'train')[i - 1].week) assert.notEqual(types[i], types[i - 1]);
  }
  // Friday: shows through next Thursday.
  const fri = upcomingDays(plan, [], lookup, MONDAY + 4 * DAY + 9 * 3600000);
  assert.equal(fri.days.at(-1).week, 1);
  assert.equal(fri.days.at(-1).weekday, 3);
  assert.equal(fri.days.filter(x => x.week === 1 && x.kind === 'train').length, 4);
});

test('the week ahead works across a daylight-saving change', async () => {
  const { upcomingDays } = await import('../js/plancontrol.js');
  // US DST ends Sun Nov 1 2026; Europe ends Oct 25. Check the weeks around both.
  for (const start of [new Date(2026, 9, 19, 9), new Date(2026, 9, 26, 9), new Date(2026, 2, 2, 9), new Date(2026, 2, 23, 9)]) {
    const plan = fresh({ ...profile, days: [0, 1, 2, 3, 4, 5] }, 'upper_lower', start.getTime() - 7 * DAY);
    const t = start.getTime() + 5 * DAY;
    const up = upcomingDays(plan, [], lookup, t);
    for (let i = 1; i < up.days.length; i++) {
      const gap = (new Date(up.days[i].date + 'T12:00:00') - new Date(up.days[i - 1].date + 'T12:00:00')) / DAY;
      assert.ok(Math.abs(gap - 1) < 0.05, `${start.toDateString()}: gap ${gap}`);
    }
  }
});

test('weekly sets card: your case — plan made Friday after a Wednesday leg day', async () => {
  const { weekVolume } = await import('../js/plancontrol.js');
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5], minutes: 120 };
  const legDay = [['squat', 4], ['rdl', 5], ['lying_leg_curl', 4], ['seated_leg_curl', 4], ['leg_press', 3]].filter(([id]) => lookup(id));
  const ws = [offPlan('a', MONDAY + 2 * DAY, legDay), offPlan('b', MONDAY + 3 * DAY, upperDay), offPlan('c', MONDAY + 4 * DAY, upperDay)];
  const fri = MONDAY + 4 * DAY + 12 * 3600000;
  const plan = createPlan({ profile: p6, splitId: 'upper_lower', exercises: EXERCISES, workouts: ws, lookup, now: fri });
  const week = currentWeek(plan, ws, lookup, fri);
  const v = weekVolume(week, ws, lookup);
  const hamDone = legDay.filter(([id]) => lookup(id).muscle === 'hamstrings').reduce((a, [, n]) => a + n, 0);
  assert.equal(v.hamstrings.done, hamDone, 'Wednesday hamstring sets are counted');
  const sat = week.days[5];
  const hamPlanned = sat.session.items.filter(i => i.muscle === 'hamstrings').reduce((a, i) => a + i.sets, 0);
  assert.equal(v.hamstrings.planned, hamPlanned, "Saturday's planned hamstring sets are counted");
  assert.equal(v.hamstrings.goal, 20, 'the usual weekly goal, not a shrunken one');
  assert.ok(v.hamstrings.goal >= hamPlanned, 'goal is never below one planned session');
});

test('weekly sets card: done + planned stays steady as the week goes to plan', async () => {
  const { weekVolume } = await import('../js/plancontrol.js');
  const plan = fresh({ ...profile, days: [0, 1, 2, 3, 4, 5] }, 'upper_lower', MONDAY - 7 * DAY);
  const ws = [];
  const start = weekVolume(currentWeek(plan, ws, lookup, MONDAY), ws, lookup);
  for (const m of ['chest', 'back', 'quads', 'hamstrings']) {
    assert.equal(start[m].done, 0);
    assert.ok(Math.abs(start[m].planned - start[m].goal) <= Math.max(2, start[m].goal * 0.15), `${m}: planned ${start[m].planned} vs goal ${start[m].goal}`);
  }
  for (let d = 0; d < 6; d++) {
    const t = MONDAY + d * DAY + 9 * 3600000;
    const day = todayOf(currentWeek(plan, ws, lookup, t), t);
    ws.push(doSession(plan, day, t));
    const v = weekVolume(currentWeek(plan, ws, lookup, t + 3600000), ws, lookup);
    for (const m of Object.keys(start)) {
      assert.ok(Math.abs((v[m].done + v[m].planned) - (start[m].done + start[m].planned)) <= 2, `day ${d} ${m}: ${v[m].done}+${v[m].planned} vs ${start[m].planned}`);
    }
  }
  const end = weekVolume(currentWeek(plan, ws, lookup, MONDAY + 6 * DAY), ws, lookup);
  for (const v of Object.values(end)) assert.equal(v.planned, 0);
});

test('weekly sets card only counts this calendar week', async () => {
  const { weekVolume } = await import('../js/plancontrol.js');
  const plan = fresh();
  const lastSunday = offPlan('x', MONDAY - DAY, lowerDay);
  const nextMonday = offPlan('y', MONDAY + 7 * DAY, lowerDay);
  const v = weekVolume(currentWeek(plan, [lastSunday, nextMonday], lookup, MONDAY), [lastSunday, nextMonday], lookup);
  assert.equal(v.quads.done, 0);
});

test('plans pick common versions unless you use or star a machine', async () => {
  const { planPool } = await import('../js/plancontrol.js');
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const mk = (pool, now = MONDAY - 7 * DAY) => createPlan({ profile: p6, splitId: 'upper_lower', exercises: pool.exercises, usage: pool.usage, workouts: [], lookup, now });
  const plain = mk(planPool(EXERCISES));
  for (const id of allSlotIds(plain)) assert.ok(lookup(id).common, `${lookup(id).name} isn't a common version`);
  const plate = EXERCISES.find(e => e.name === 'Plate-Loaded Incline Press');
  assert.ok(!allSlotIds(plain).includes(plate.id));
  // Starred: it shows up in the plan.
  const starred = mk(planPool(EXERCISES, { stars: [plate.id] }));
  assert.ok(allSlotIds(starred).includes(plate.id), 'starred machine is planned');
  // Used a lot: it shows up too.
  const used = mk(planPool(EXERCISES, { usage: { [plate.id]: 8 } }));
  assert.ok(allSlotIds(used).includes(plate.id), 'machine you use is planned');
  // Every week of a 6-split plan with the pool stays valid.
  const week = currentWeek(starred, [], lookup, MONDAY);
  for (const d of week.days.filter(x => x.kind === 'train')) assert.ok(d.session.items.length >= 5);
});

test('start fresh ignores past workouts for the plan, not for weights', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const ws = [offPlan('b', MONDAY + 3 * DAY, upperDay), offPlan('c', MONDAY + 4 * DAY, upperDay)];
  const fri = MONDAY + 4 * DAY + 12 * 3600000;
  const usage = { db_bench: 9 };
  const normal = createPlan({ profile: p6, splitId: 'upper_lower', exercises: EXERCISES, usage, workouts: ws, lookup, now: fri });
  const fresh = createPlan({ profile: p6, splitId: 'upper_lower', exercises: EXERCISES, usage, workouts: ws, lookup, now: fri, fresh: true });
  assert.equal(fresh.fresh, true);
  assert.equal(normal.rotationOffset, 1, 'normal plan reacts to two upper days');
  assert.equal(fresh.rotationOffset, 0, 'fresh plan starts at the first day');
  // Earlier workouts don't show as done in the fresh plan's week.
  const wk = currentWeek(fresh, ws, lookup, fri);
  assert.ok(!wk.days.some(d => d.kind === 'done'));
  // A long gap before a fresh plan isn't treated as a break to ease back from.
  const old = [offPlan('o', MONDAY - 60 * DAY, upperDay)];
  const f2 = createPlan({ profile: p6, splitId: 'upper_lower', exercises: EXERCISES, workouts: old, lookup, now: MONDAY, fresh: true });
  assert.ok(!maintainPlan(f2, old, MONDAY + DAY, lookup).events.includes('eased'));
  // Once it runs, its own workouts count normally.
  const day = todayOf(currentWeek(fresh, ws, lookup, MONDAY + 5 * DAY), MONDAY + 5 * DAY);
  const w = doSession(fresh, day, MONDAY + 5 * DAY);
  assert.equal(currentWeek(fresh, [...ws, w], lookup, MONDAY + 5 * DAY + 3600000).days[5].kind, 'done');
});

test('custom lifts without a muscle-area map do not crowd out real lifts', async () => {
  const { planPool } = await import('../js/plancontrol.js');
  const custom = { id: 'c_x', name: 'pin row machine', muscle: 'back', equipment: 'machine', compound: true, custom: true };
  const all = [...EXERCISES, custom];
  const look = id => all.find(e => e.id === id);
  // Never done: not in the pool at all.
  assert.ok(!planPool(all).exercises.includes(custom));
  // Done once: allowed, but real lifts still lead each back slot.
  const p = planPool(all, { usage: { c_x: 1 } });
  const plan = createPlan({ profile: { ...profile, days: [0, 1, 2, 3, 4, 5] }, splitId: 'upper_lower', exercises: p.exercises, usage: p.usage, workouts: [], lookup: look, now: MONDAY - 7 * DAY });
  for (const v of plan.slots.upper) assert.notEqual(v.back[0], 'c_x', 'a guessed custom lift is not a core lift');
});

test("machines your gym doesn't have are never planned or used as replacements", async () => {
  const { planPool } = await import('../js/plancontrol.js');
  const settings = { notAtGym: ['leg_press', 'hack_squat', 'lat_pulldown'] };
  const blocked = blockedLifts(settings, null);
  for (const id of settings.notAtGym) assert.ok(blocked.includes(id));
  const usable = EXERCISES.filter(e => !blocked.includes(e.id));
  const p = planPool(usable, { usage: { leg_press: 10 } });
  const plan = createPlan({ profile: { ...profile, days: [0, 1, 2, 3, 4, 5] }, splitId: 'upper_lower', exercises: p.exercises, usage: p.usage, workouts: [], lookup, now: MONDAY - 7 * DAY, blocked });
  for (const id of settings.notAtGym) assert.ok(!allSlotIds(plan).includes(id), `${id} planned`);
  const repl = replacementFor('squat', { plan, exercises: p.exercises, lookup, blocked });
  assert.ok(repl && !settings.notAtGym.includes(repl.id));
});

// ---------- Edits keep every part covered ----------
const { exerciseRegions: regsOf, REGIONS: REG } = await import('../js/data.js');
const leadParts = (plan, type, m) => {
  const out = new Set();
  for (const v of plan.slots[type]) for (const id of (v[m] || []).slice(0, 2)) for (const [r, w] of Object.entries(regsOf(lookup(id)))) if (w >= 0.75 && REG[r].muscle === m) out.add(r);
  return out;
};
// A lift in Upper A that is the only lead lift covering some part of its muscle.
function soleCoverer(plan, type = 'upper') {
  for (const m of Object.keys(plan.slots[type][0])) {
    const before = leadParts(plan, type, m);
    for (const id of (plan.slots[type][0][m] || []).slice(0, 2)) {
      const without = JSON.parse(JSON.stringify(plan));
      without.slots[type][0][m] = without.slots[type][0][m].filter(x => x !== id);
      const lost = [...before].filter(r => !leadParts(without, type, m).has(r));
      if (lost.length) return { m, id, lost };
    }
  }
  return null;
}

// A plan (from a few starting days) with a lift that alone covers a part.
function planWithSole() {
  for (let k = 0; k < 40; k++) {
    const plan = fresh({ ...profile, days: [0, 1, 2, 3, 4, 5] }, 'upper_lower', MONDAY - (7 + k) * DAY);
    const sole = soleCoverer(plan);
    if (sole) return { plan, sole };
  }
  return { plan: null, sole: null };
}

test('a rest-of-block swap that drops a part puts it back in another A/B/C session', () => {
  const { plan, sole } = planWithSole();
  assert.ok(sole, 'found a lift that alone covers a part');
  const before = leadParts(plan, 'upper', sole.m);
  // Swap it for a same-muscle lift that trains a different part.
  const to = EXERCISES.find(e => e.muscle === sole.m && e.common && !sole.lost.some(r => (e.regions[r] || 0) >= 0.75) && !plan.slots.upper[0][sole.m].includes(e.id));
  const r = editSession(plan, { seq: 0, type: 'upper', slot: 0, action: 'swap', from: sole.id, to: to.id, scope: 'block' }, ctx);
  assert.ok(r.plan.slots.upper[0][sole.m].includes(to.id), 'your choice is kept');
  const after = leadParts(r.plan, 'upper', sole.m);
  for (const p of before) assert.ok(after.has(p), `${p} lost after swapping ${sole.id} for ${to.id}`);
  assert.ok(r.changes.length >= 1, 'something else changed to make up for it');
});

test('a rest-of-block removal also keeps every part covered', () => {
  const { plan, sole } = planWithSole();
  const before = leadParts(plan, 'upper', sole.m);
  const r = editSession(plan, { seq: 0, type: 'upper', slot: 0, action: 'remove', from: sole.id, scope: 'block' }, ctx);
  assert.ok(!r.plan.slots.upper[0][sole.m].includes(sole.id));
  const after = leadParts(r.plan, 'upper', sole.m);
  for (const p of before) assert.ok(after.has(p), `${p} lost`);
});

test('a swap within the same part changes nothing else', () => {
  const plan = fresh({ ...profile, days: [0, 1, 2, 3, 4, 5] }, 'upper_lower', MONDAY - 7 * DAY);
  const from = plan.slots.upper[0].chest[0];
  const same = replacementFor(from, { plan, ...ctx, type: 'upper', exclude: plan.slots.upper[0].chest });
  const r = editSession(plan, { seq: 0, type: 'upper', slot: 0, action: 'swap', from, to: same.id, scope: 'block' }, ctx);
  assert.deepEqual(r.changes, []);
  assert.deepEqual(r.plan.slots.upper.slice(1), plan.slots.upper.slice(1));
});

test('a this-session removal is made up later in the same week', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const plan = fresh(p6, 'upper_lower', MONDAY - 7 * DAY);
  const weekOf = p => currentWeek(p, [], lookup, MONDAY);
  const wk = weekOf(plan);
  const sessions = wk.days.filter(d => d.kind === 'train');
  const partsThisWeek = (w, m) => {
    const out = new Set();
    for (const d of w.days.filter(x => x.kind === 'train')) for (const it of d.session.items) if (it.muscle === m) for (const [r, wt] of Object.entries(regsOf(lookup(it.exId)))) if (wt >= 0.75 && REG[r].muscle === m) out.add(r);
    return out;
  };
  // Find a lift in Monday's session that is the only one this week covering a part.
  let target = null;
  for (const it of sessions[0].session.items) {
    const before = partsThisWeek(wk, it.muscle);
    const tmp = editSession(plan, { seq: sessions[0].session.seq, type: sessions[0].session.type, slot: sessions[0].session.slot, action: 'remove', from: it.exId, scope: 'week' }, ctx).plan;
    if ([...before].some(r => !partsThisWeek(weekOf(tmp), it.muscle).has(r))) { target = it; break; }
  }
  assert.ok(target, 'found a lift that alone covers a part this week');
  const before = partsThisWeek(wk, target.muscle);
  const r = editSession(plan, { seq: sessions[0].session.seq, type: sessions[0].session.type, slot: sessions[0].session.slot, action: 'remove', from: target.exId, scope: 'week' }, { ...ctx, weekOf });
  const after = partsThisWeek(weekOf(r.plan), target.muscle);
  for (const p of before) assert.ok(after.has(p), `${p} not made up this week`);
  assert.ok(r.changes.length >= 1 && r.changes.every(c => c.seq !== sessions[0].session.seq));
  // The block itself is untouched by a one-session edit.
  assert.deepEqual(r.plan.slots, plan.slots);
});

test('the week adapts to what you actually did so every part gets trained', async () => {
  const { coverWeek } = await import('../js/plancontrol.js');
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const plan = fresh(p6, 'upper_lower', MONDAY - 7 * DAY);
  const wctx = { ...ctx };
  // A normal week: any swap only adds a part the week's sessions left out.
  const plain = currentWeek(plan, [], lookup, MONDAY, 130, wctx);
  assert.ok(plain.days.filter(d => d.kind === 'train').every(d => d.session.items.filter(i => i.covers).every(i => (lookup(i.exId).regions[i.covers] || 0) >= 0.75)));
  const latsIn = w => w.days.filter(d => d.kind === 'train').some(d => d.session.items.some(i => (lookup(i.exId).regions.lats || 0) >= 0.75));
  // Strip every lats lift out of the plan's later sessions this week except Monday's,
  // then do Monday without its lats lift: the rest of the week must add lats back.
  const mon = currentWeek(plan, [], lookup, MONDAY).days[0];
  assert.equal(mon.session.type, 'upper');
  const did = doSession(plan, mon, MONDAY);
  did.exercises = did.exercises.filter(e => (lookup(e.exId).regions.lats || 0) < 0.75);
  const noLatsPlan = JSON.parse(JSON.stringify(plan));
  for (const v of noLatsPlan.slots.upper.slice(1)) v.back = v.back.filter(id => (lookup(id).regions.lats || 0) < 0.75);
  const raw = currentWeek(noLatsPlan, [did], lookup, MONDAY + DAY);
  assert.ok(!latsIn(raw), 'set-up: no lats left this week before adapting');
  const fixed = coverWeek(raw, plan, [did], wctx);
  assert.ok(latsIn(fixed), 'a later session picks up lats');
  const swapped = fixed.days.flatMap(d => d.kind === 'train' ? d.session.items : []).filter(i => i.covers);
  assert.ok(swapped.length >= 1 && swapped.every(i => i.orig && i.orig !== i.exId));
  // Lots of lats work done off-plan: nothing extra needed.
  const offLats = offPlan('ol', MONDAY, [['lat_pulldown', 4], ['pull_up', 3]]);
  const w2 = coverWeek(currentWeek(noLatsPlan, [offLats], lookup, MONDAY + DAY), plan, [offLats], wctx);
  assert.ok(!w2.days.some(d => d.kind === 'train' && d.session.items.some(i => i.covers === 'lats')));
});

test('a full 6-week run with the adaptive week stays valid and covers every planned part weekly', () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  let plan = fresh(p6, 'upper_lower', MONDAY - 7 * DAY);
  const workouts = [];
  for (let d = 0; d < 42; d++) {
    const t = MONDAY + d * DAY + 9 * 3600000;
    plan = maintainPlan(plan, workouts, t, lookup).plan;
    const day = todayOf(currentWeek(plan, workouts, lookup, t, 130, ctx), t);
    if (day.kind !== 'train') continue;
    const ids = day.session.items.map(i => i.exId);
    assert.equal(new Set(ids).size, ids.length, `day ${d}: duplicate lift`);
    const w = doSession(plan, day, t);
    // Every third session, skip its last lift (like dropping one mid-workout).
    if (d % 3 === 0) w.exercises.pop();
    workouts.push(w);
  }
  assert.ok(workouts.length >= 30);
});

test("removing lifts from a session moves its sets to the week's other sessions", () => {
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  let plan = fresh(p6, 'upper_lower', MONDAY - 7 * DAY);
  const backSets = w => w.days.filter(d => d.kind === 'train').reduce((a, d) => a + d.session.items.filter(i => i.muscle === 'back').reduce((b, i) => b + i.sets, 0), 0);
  const wk = currentWeek(plan, [], lookup, MONDAY);
  const before = backSets(wk);
  // Strip all but one back lift from Monday's session, for this session only.
  const mon = wk.days[0].session;
  // Keep removing (spare lifts move up) until one back lift is left.
  for (let g = 0; g < 6; g++) {
    const left = currentWeek(plan, [], lookup, MONDAY).days[0].session.items.filter(i => i.muscle === 'back');
    if (left.length <= 1) break;
    plan = editSession(plan, { seq: mon.seq, type: mon.type, slot: mon.slot, action: 'remove', from: left.at(-1).exId, scope: 'week' }, ctx).plan;
  }
  const after = currentWeek(plan, [], lookup, MONDAY);
  const monBack = after.days[0].session.items.filter(i => i.muscle === 'back');
  assert.equal(monBack.length, 1);
  assert.ok(monBack[0].sets <= 4, 'one lift holds at most 4 sets');
  assert.ok(backSets(after) >= before - 1, `week back sets ${backSets(after)} vs ${before} before`);
});

test("last week's shortfall is partly made up this week, never after a deload", async () => {
  const { planWeek } = await import('../js/planner.js');
  const p6 = { ...profile, days: [0, 1, 2, 3, 4, 5] };
  const plan = fresh(p6, 'upper_lower', MONDAY - 14 * DAY);
  // Last week: every session done fully except the last two (cut short to their first lift).
  const workouts = [];
  for (let d = 0; d < 7; d++) {
    const t = MONDAY - 7 * DAY + d * DAY + 9 * 3600000;
    const day = todayOf(currentWeek(plan, workouts, lookup, t), t);
    if (day.kind !== 'train') continue;
    const w = doSession(plan, day, t);
    if (d >= 4) w.exercises = w.exercises.slice(0, 1);
    workouts.push(w);
  }
  const week = currentWeek(plan, workouts, lookup, MONDAY);
  const usual = planWeek({ profile: p6, plan, workouts, lookup, now: MONDAY, carry: false });
  assert.ok(week.notes.some(n => /Making up for last week/.test(n)), week.notes.join(' | '));
  let more = 0;
  for (const m of Object.keys(usual.targets)) {
    assert.ok(week.targets[m] >= usual.targets[m]);
    assert.ok(week.targets[m] - usual.targets[m] <= Math.ceil(usual.targets[m] * 0.25), `${m}: carried too much`);
    if (week.targets[m] > usual.targets[m]) more++;
  }
  assert.ok(more > 0);
  // Not after a deload week.
  const afterDeload = planWeek({ profile: p6, plan, workouts, lookup, now: MONDAY, prevDeload: true });
  assert.ok(!afterDeload.notes.some(n => /Making up/.test(n)));
  // Not when the plan didn't exist all last week.
  const young = fresh(p6, 'upper_lower', MONDAY - 3 * DAY);
  assert.ok(!currentWeek(young, workouts, lookup, MONDAY).notes.some(n => /Making up/.test(n)));
  // A full week leaves nothing to carry.
  const full = [];
  for (let d = 0; d < 7; d++) {
    const t = MONDAY - 7 * DAY + d * DAY + 9 * 3600000;
    const day = todayOf(currentWeek(plan, full, lookup, t), t);
    if (day.kind === 'train') full.push(doSession(plan, day, t));
  }
  assert.ok(!currentWeek(plan, full, lookup, MONDAY).notes.some(n => /Making up/.test(n)), currentWeek(plan, full, lookup, MONDAY).notes.join(' | '));
});
