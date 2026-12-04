// Your own sets-per-lift limit and rep range (v52): the week still reaches its
// goals, every lift stays within the limit, and goals stay in your range.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EXERCISES } from '../js/data.js';
import { MAJOR } from '../js/planner.js';
import { createPlan, currentWeek, weekVolume } from '../js/plancontrol.js';
import { suggest } from '../js/engine.js';
import { buildWorkout } from '../js/builder.js';

const lookup = id => EXERCISES.find(e => e.id === id);
const MON = new Date(2026, 10, 2, 7).getTime();
const ctx = { exercises: EXERCISES.filter(e => e.common), lookup, blocked: [], usage: {}, perLift: true, timeScale: 1 };
const prof = (level, d, minutes) => ({ days: [0, 1, 2, 3, 4, 5].slice(0, d), minutes, level, goal: 'muscle', priority: [], equipment: 'gym', activities: [], avoid: [] });
const week = (profile, splitId, extra) => {
  const plan = createPlan({ profile, splitId, exercises: ctx.exercises, usage: {}, workouts: [], lookup, now: MON - 3600e3 });
  return currentWeek(plan, [], lookup, MON, 160, { ...ctx, ...extra });
};

test('3 sets per lift: no lift goes over, and 6 x 120 advanced still reaches 30 a muscle', () => {
  const wk = week(prof('advanced', 6, 120), 'upper_lower', { maxSets: 3, repRange: [8, 10] });
  const items = wk.days.filter(d => d.kind === 'train').flatMap(d => d.session.items);
  assert.ok(items.every(it => it.sets <= 3), items.filter(it => it.sets > 3).map(it => `${it.exId} ${it.sets}`).join(', '));
  const v = weekVolume(wk, [], lookup);
  for (const m of MAJOR) assert.ok(v[m].planned >= v[m].goal - 1, `${m}: ${v[m].planned}/${v[m].goal}`);
  assert.equal(v.chest.goal, 30);
  // More lifts per muscle instead of more sets: some chest day uses 4 lifts.
  assert.ok(wk.days.some(d => d.kind === 'train' && d.session.items.filter(it => it.muscle === 'chest').length >= 4));
});

test('one lift per movement family a session: never back squat + front squat + hack squat in one day', async () => {
  const { familyOf } = await import('../js/planner.js');
  for (const maxSets of [3, 4]) for (const split of ['full_body', 'upper_lower', 'ppl']) for (const d of [3, 4, 6]) for (const minutes of [60, 120]) {
    if (split === 'full_body' && d > 4) continue;
    const wk = week({ ...prof('advanced', d, minutes) }, split, { maxSets });
    for (const day of wk.days.filter(x => x.kind === 'train')) {
      const by = {};
      for (const it of day.session.items) (by[it.muscle] ||= []).push(familyOf(lookup(it.exId)));
      for (const [m, fams] of Object.entries(by)) assert.equal(new Set(fams).size, fams.length, `${split} ${d}x${minutes} max ${maxSets} ${day.session.name} ${m}: ${day.session.items.filter(i => i.muscle === m).map(i => i.exId)}`);
      // Borrowed lifts never push a muscle past 2 compound lifts (its own list may already have more: e.g. flat, incline and decline presses).
    }
  }
});

test('the limit holds across levels, days and session lengths, and big muscles still land on goal', () => {
  for (const level of ['beginner', 'intermediate', 'advanced']) for (const d of [3, 4, 6]) for (const minutes of [60, 90, 120]) for (const maxSets of [2, 3]) {
    const wk = week(prof(level, d, minutes), d <= 3 ? 'full_body' : 'upper_lower', { maxSets });
    const label = `${level} ${d}x${minutes} max ${maxSets}`;
    const items = wk.days.filter(x => x.kind === 'train').flatMap(x => x.session.items);
    assert.ok(items.every(it => it.sets <= maxSets), `${label}: over the limit`);
    const v = weekVolume(wk, [], lookup);
    // 3 a lift always lands. At 2 a lift, a muscle can run out of different
    // lifts on a long day (hamstrings, 4 x 120 min): then the plan says so.
    const short = MAJOR.filter(m => v[m].planned < v[m].goal - 1);
    if (maxSets === 3) assert.deepEqual(short, [], `${label}: ${short.map(m => `${m} ${v[m].planned}/${v[m].goal}`)}`);
    else if (short.length) assert.ok(wk.notes.some(n => /below this week's goal/.test(n)), `${label}: short with no note`);
    assert.ok(wk.days.filter(x => x.kind === 'train').every(x => x.session.estMinutes <= minutes + 1), `${label}: over time`);
  }
});

test('no setting: plans are unchanged (up to 4 sets a lift)', () => {
  const a = week(prof('advanced', 6, 120), 'upper_lower', {});
  const b = week(prof('advanced', 6, 120), 'upper_lower', { maxSets: 4 });
  assert.deepEqual(a.days.map(d => d.session?.items.map(it => `${it.exId}:${it.sets}`)), b.days.map(d => d.session?.items.map(it => `${it.exId}:${it.sets}`)));
});

test('8-10 reps: goals stay in range, weight goes up at 10, and a big jump adds reps up to 12 first', () => {
  const NOW = Date.UTC(2026, 11, 3, 12);
  const s = (d, w, reps) => ({ date: new Date(NOW - d * 864e5).toISOString(), sets: reps.map(r => ({ weight: w, reps: r, done: true })) });
  const opts = { increment: 5, now: NOW, zone: [8, 10], extTop: 12 };
  const bench = { equipment: 'barbell', compound: true };
  // In range: one more rep, never past 10.
  const mid = suggest(bench, [s(9, 185, [8, 8, 8]), s(5, 185, [9, 8, 8]), s(2, 185, [9, 9, 8])], opts);
  assert.ok(mid.reps.every(r => r >= 8 && r <= 10), mid.reps.join(','));
  // At 10 with a small next step: weight goes up and lands in range.
  const up = suggest(bench, [s(9, 185, [9, 9, 9]), s(5, 185, [10, 9, 9]), s(2, 185, [10, 10, 10])], opts);
  assert.equal(up.kind, 'up');
  assert.ok(up.weight > 185 && up.reps[0] >= 8 && up.reps[0] <= 10, `${up.weight} x ${up.reps}`);
  // Dumbbell press at 10 where the next dumbbell is +10%: it would land under 8, so reps go past 10 first.
  const db = { equipment: 'dumbbell', compound: true };
  const jump = suggest(db, [s(9, 50, [9, 9, 9]), s(5, 50, [10, 9, 9]), s(2, 50, [10, 10, 10])], opts);
  assert.equal(jump.weight, 50);
  assert.ok(jump.bigJump && jump.reps[0] === 11 && jump.zone[1] === 12, `${jump.weight} x ${jump.reps}`);
  assert.match(jump.reason, /under 8 reps/);
  // At 12: the jump happens.
  const at12 = suggest(db, [s(9, 50, [11, 11, 10]), s(5, 50, [12, 11, 11]), s(2, 50, [12, 12, 12])], opts);
  assert.equal(at12.weight, 55);
  // Without your own range, nothing changes for compounds (no extension).
  const plain = suggest(db, [s(9, 50, [11, 11, 11]), s(5, 50, [12, 11, 11]), s(2, 50, [12, 12, 12])], { increment: 5, now: NOW });
  assert.equal(plain.weight, 55);
});

test('the single-workout builder keeps to the limit too', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const w = buildWorkout({ exercises: EXERCISES.filter(e => e.common), lookup, budget: 24, seed, mode: 'auto', maxSets: 3 });
    assert.ok(w.items.every(it => it.sets <= 3), w.items.map(it => it.sets).join(','));
  }
});
