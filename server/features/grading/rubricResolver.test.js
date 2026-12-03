const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

// In-memory stand-ins for the Rubric / Criterion / Score models used by the resolver.
function matches(doc, filter) {
  return Object.entries(filter).every(([key, value]) => {
    const actual = doc[key];
    if (value === null) return actual === null || actual === undefined;
    if (value && typeof value === 'object' && '$in' in value) {
      return value.$in.map(String).includes(String(actual));
    }
    return String(actual) === String(value);
  });
}

function fakeModel(rows) {
  let nextId = 1;
  const withId = (doc) => ({ _id: `${doc._prefix || 'id'}${nextId++}`, ...doc });
  return {
    rows,
    findOne: async (filter) => rows.find((r) => matches(r, filter)) || null,
    find: (filter) => ({ lean: async () => rows.filter((r) => matches(r, filter)) }),
    exists: async (filter) => (rows.some((r) => matches(r, filter)) ? { _id: 'x' } : null),
    create: async (doc) => {
      const row = withId(doc);
      rows.push(row);
      return row;
    },
    insertMany: async (docs) => docs.forEach((d) => rows.push(withId(d))),
    deleteMany: async (filter) => {
      for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], filter)) rows.splice(i, 1);
    },
    deleteOne: async (filter) => {
      const i = rows.findIndex((r) => matches(r, filter));
      if (i >= 0) rows.splice(i, 1);
    },
  };
}

function setup() {
  const db = {
    Rubric: fakeModel([
      { _id: 'rA', eventId: 'e1', roundId: 'R1', trackId: 'tA', name: 'Rubric Track A', isActive: true, isLocked: true, totalWeight: 100, maxCriterionScore: 10 },
      { _id: 'rB', eventId: 'e1', roundId: 'R1', trackId: 'tB', name: 'Rubric Track B', isActive: true, isLocked: true, totalWeight: 100, maxCriterionScore: 10 },
      { _id: 'rFinalWide', eventId: 'e1', roundId: 'R2', trackId: null, name: 'Rubric Vòng Chung Kết', isActive: true, isLocked: false },
    ]),
    Criterion: fakeModel([
      { _id: 'cA1', rubricId: 'rA', code: 'T1', name: 'Tiền xử lý', weight: 12.5, maxScore: 10, gradingLevels: [{ _id: 'l1', label: 'Tốt', minScore: 6, maxScore: 7 }] },
      { _id: 'cB1', rubricId: 'rB', code: 'T1', name: 'Retrieval Quality', weight: 12.5, maxScore: 10, gradingLevels: [] },
    ]),
    Score: fakeModel([]),
  };
  const original = mongoose.model.bind(mongoose);
  mongoose.model = (name) => db[name] || original(name);
  return { db, restore: () => { mongoose.model = original; } };
}

const resolver = require('./rubricResolver');

test('qualifying round: a team uses its own track rubric', async () => {
  const { restore } = setup();
  try {
    const rubric = await resolver.findRubricForTeam('R1', { trackId: 'tA' });
    assert.equal(rubric._id, 'rA');
  } finally { restore(); }
});

test('final round: each team keeps the rubric of its qualifying track', async () => {
  const { db, restore } = setup();
  try {
    const teamA = { trackId: 'tA' };
    const teamB = { trackId: 'tB' };
    const { carried, missing } = await resolver.carryRubricsToRound({
      fromRoundId: 'R1',
      toRoundId: 'R2',
      homeTrackIds: [teamA, teamB, teamA].map(resolver.homeTrackIdOf),
      actorId: 'admin',
    });
    assert.equal(carried.length, 2);
    assert.deepEqual(missing, []);

    // Promotion: both teams move into the shared final track
    const promotedA = { originalTrackId: 'tA', trackId: 'tFinal' };
    const promotedB = { originalTrackId: 'tB', trackId: 'tFinal' };

    const finalA = await resolver.findRubricForTeam('R2', promotedA);
    const finalB = await resolver.findRubricForTeam('R2', promotedB);
    assert.equal(finalA.roundId, 'R2');
    assert.equal(finalA.trackId, 'tA');
    assert.equal(finalA.name, 'Rubric Track A');
    assert.equal(finalA.isLocked, true);
    assert.equal(finalB.trackId, 'tB');
    assert.notEqual(String(finalA._id), String(finalB._id));

    const copiedCriteria = db.Criterion.rows.filter((c) => c.rubricId === finalA._id);
    assert.equal(copiedCriteria.length, 1);
    assert.equal(copiedCriteria[0].code, 'T1');
    assert.equal(copiedCriteria[0].name, 'Tiền xử lý');
    assert.equal(copiedCriteria[0].gradingLevels[0]._id, undefined);

    const groups = await resolver.groupTeamsByRubric('R2', [promotedA, promotedB, { originalTrackId: 'tA', trackId: 'tFinal' }]);
    assert.equal(groups.length, 2);
    assert.equal(groups.find((g) => g.rubric.trackId === 'tA').teams.length, 2);
  } finally { restore(); }
});

test('team without a carried rubric falls back to the round-wide rubric', async () => {
  const { restore } = setup();
  try {
    const rubric = await resolver.findRubricForTeam('R2', { originalTrackId: 'tC', trackId: 'tFinal' });
    assert.equal(rubric._id, 'rFinalWide');
  } finally { restore(); }
});

test('the copy records its source rubric', async () => {
  const { restore } = setup();
  try {
    const { carried } = await resolver.carryRubricsToRound({
      fromRoundId: 'R1', toRoundId: 'R2', homeTrackIds: ['tA'], actorId: 'admin',
    });
    assert.equal(carried[0].carriedFromRubricId, 'rA');
  } finally { restore(); }
});

test('re-advancing never overwrites a final-round rubric the admin already edited', async () => {
  const { db, restore } = setup();
  try {
    const args = { fromRoundId: 'R1', toRoundId: 'R2', homeTrackIds: ['tA'], actorId: 'admin' };
    const first = (await resolver.carryRubricsToRound(args)).carried[0];

    // Admin edits the final-round copy, and the qualifying rubric changes too
    first.name = 'Rubric Chung kết Track A';
    db.Rubric.rows.find((r) => r._id === 'rA').name = 'Rubric Track A (sửa)';

    const again = await resolver.carryRubricsToRound(args);
    assert.equal(again.carried.length, 0);
    assert.equal(again.kept.length, 1);
    assert.equal(again.kept[0]._id, first._id);
    assert.equal(again.kept[0].name, 'Rubric Chung kết Track A');
    assert.equal(db.Rubric.rows.filter((r) => r.roundId === 'R2' && r.trackId === 'tA').length, 1);
  } finally { restore(); }
});

test('a rubric the admin created for a home track before advancing is kept', async () => {
  const { db, restore } = setup();
  try {
    db.Rubric.rows.push({ _id: 'rManual', eventId: 'e1', roundId: 'R2', trackId: 'tB', name: 'Rubric riêng chung kết B', isActive: true, isLocked: false });
    const { carried, kept } = await resolver.carryRubricsToRound({
      fromRoundId: 'R1', toRoundId: 'R2', homeTrackIds: ['tA', 'tB'], actorId: 'admin',
    });
    assert.deepEqual(carried.map((r) => r.trackId), ['tA']);
    assert.deepEqual(kept.map((r) => r._id), ['rManual']);
    const finalB = await resolver.findRubricForTeam('R2', { originalTrackId: 'tB', trackId: 'tFinal' });
    assert.equal(finalB._id, 'rManual');
  } finally { restore(); }
});

test('a home track without any rubric is reported as missing', async () => {
  const { restore } = setup();
  try {
    const { carried, missing } = await resolver.carryRubricsToRound({
      fromRoundId: 'R9', toRoundId: 'R10', homeTrackIds: ['tA'], actorId: 'admin',
    });
    assert.equal(carried.length, 0);
    assert.deepEqual(missing, ['tA']);
  } finally { restore(); }
});
