const test = require('node:test');
const assert = require('node:assert/strict');
const { _internal } = require('./aiService');

const { qualitativeGradeForScore, normalizeAggregateReviewV2, DEFAULT_CRITERION_MAX_SCORE } = _internal;

test('default criterion max score is the official 10-point scale', () => {
  assert.equal(DEFAULT_CRITERION_MAX_SCORE, 10);
});

test('grade label uses the criterion max when given (unchanged behaviour)', () => {
  assert.equal(qualitativeGradeForScore(9, 10), 'Xuất sắc');
  assert.equal(qualitativeGradeForScore(7, 10), 'Tốt');
  assert.equal(qualitativeGradeForScore(5, 10), 'Khá');
  assert.equal(qualitativeGradeForScore(3, 10), 'Trung bình');
  assert.equal(qualitativeGradeForScore(2.5, 10), 'Yếu');
  assert.equal(qualitativeGradeForScore(4.5, 5), 'Xuất sắc');
});

test('grade label falls back to the 10-point scale when the max is missing', () => {
  assert.equal(qualitativeGradeForScore(7), 'Tốt');
  assert.equal(qualitativeGradeForScore(7, undefined), 'Tốt');
  assert.equal(qualitativeGradeForScore(7, null), 'Tốt');
  assert.equal(qualitativeGradeForScore(9.5, 0), 'Xuất sắc');
});

test('suggested score within 0–10 is kept for a criterion without maxScore', () => {
  const result = normalizeAggregateReviewV2(
    { criteria_comments: { T1: { grade: 'Khá', suggested_score: 7, comment: 'ok' } } },
    [{ _id: 'c1', code: 'T1' }],
  );
  assert.equal(result.criteria_comments.T1.suggested_score, 7);
  assert.equal(result.criteria_comments.T1.grade, 'Tốt');
});

test('criterion with its own maxScore is normalized as before', () => {
  const result = normalizeAggregateReviewV2(
    {
      criteria_comments: {
        T1: { grade: 'Tốt', suggested_score: 4, comment: 'a' },
        T2: { grade: 'Tốt', suggested_score: 12, comment: 'b' }, // out of range → grade ratio
      },
    },
    [{ _id: 'c1', code: 'T1', maxScore: 5 }, { _id: 'c2', code: 'T2', maxScore: 10 }],
  );
  assert.equal(result.criteria_comments.T1.suggested_score, 4);
  assert.equal(result.criteria_comments.T1.grade, 'Tốt');
  assert.equal(result.criteria_comments.T2.suggested_score, 8);
});
