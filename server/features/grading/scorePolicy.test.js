const test = require('node:test');
const assert = require('node:assert/strict');
const { validateScoreSubmissionPolicy, buildScoreChangeSummary } = require('./scorePolicy');

test('allows first-time grading when no existing score exists', () => {
  const result = validateScoreSubmissionPolicy([], 'admin_view');
  assert.equal(result.allowed, true);
  assert.equal(result.reason, undefined);
});

test('allows a judge to resubmit while their score is not locked', () => {
  const result = validateScoreSubmissionPolicy(
    [{ status: 'submitted', judgeId: 'judge-1' }],
    'judge',
    'judge-1',
  );
  assert.equal(result.allowed, true);
  assert.equal(result.isRegrade, true);
});

test('blocks a judge from changing a locked score', () => {
  const result = validateScoreSubmissionPolicy(
    [{ status: 'locked', judgeId: 'judge-1' }],
    'judge',
    'judge-1',
  );
  assert.equal(result.allowed, false);
  assert.match(result.reason, /đã bị khóa/i);
});

test('lets system admin and CTSV adjust a locked score', () => {
  for (const role of ['system_admin', 'student_assistant']) {
    const result = validateScoreSubmissionPolicy([{ status: 'locked', judgeId: 'judge-1' }], role, 'judge-1');
    assert.equal(result.allowed, true);
  }
});

test('another judge scoring the same team is not a regrade', () => {
  const result = validateScoreSubmissionPolicy([{ status: 'submitted', judgeId: 'judge-2' }], 'judge', 'judge-1');
  assert.equal(result.allowed, true);
  assert.equal(result.isRegrade, false);
});

test('builds a detailed change summary for each criterion', () => {
  const summary = buildScoreChangeSummary(
    {
      overallComment: 'old',
      details: [{ criterionId: 'c1', scoreValue: 8 }],
    },
    {
      overallComment: 'new',
      details: [{ criterionId: 'c1', scoreValue: 9 }],
    },
    [{ _id: 'c1', name: 'Tính đúng đắn' }],
  );

  assert.equal(summary.length, 1);
  assert.equal(summary[0].criterionName, 'Tính đúng đắn');
  assert.deepEqual(summary[0].change, { from: 8, to: 9 });
});

const { isOnScoreStep, SCORE_STEP } = require('./scorePolicy');

test('score step is 0.5', () => {
  assert.equal(SCORE_STEP, 0.5);
});

test('accepts every 0.5 step from 0 to 10', () => {
  for (let i = 0; i <= 20; i++) {
    assert.equal(isOnScoreStep(i * 0.5), true, `score ${i * 0.5}`);
  }
});

test('rejects scores off the 0.5 step', () => {
  for (const value of [0.1, 7.3, 7.25, 9.99, 0.49]) {
    assert.equal(isOnScoreStep(value), false, `score ${value}`);
  }
});

test('tolerates float noise and rejects non-numbers', () => {
  assert.equal(isOnScoreStep(0.1 + 0.2 + 7.2), true); // 7.5 with float error
  assert.equal(isOnScoreStep(7.499999999999), true);
  assert.equal(isOnScoreStep(NaN), false);
  assert.equal(isOnScoreStep('7.5'), false);
  assert.equal(isOnScoreStep(undefined), false);
});
