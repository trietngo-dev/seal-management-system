const test = require('node:test');
const assert = require('node:assert/strict');
const { excelRound, summarizeTeamScores, compareStandings } = require('./scoreMath');

test('excelRound rounds half away from zero like Excel ROUND', () => {
  assert.equal(excelRound(7.25, 1), 7.3);
  assert.equal(excelRound(7.05, 1), 7.1); // 7.05 is 7.04999… in binary
  assert.equal(excelRound(7.15, 1), 7.2);
  assert.equal(excelRound(7.04, 1), 7.0);
  assert.equal(excelRound(9.95, 1), 10);
  assert.equal(excelRound(0, 1), 0);
  assert.equal(excelRound(-2.25, 1), -2.3);
  assert.equal(excelRound(1e-7, 1), 0);
  assert.ok(Number.isNaN(excelRound(NaN, 1)));
});

test('team result keeps the unrounded average and rounds only the final score', () => {
  // Judge track scores are (T1..T8)/8 with 0.5 steps, i.e. multiples of 1/16
  const result = summarizeTeamScores([7, 7, 7.4375]);
  assert.equal(result.judgeCount, 3);
  assert.ok(Math.abs(result.averageScore - 7.145833333) < 1e-6);
  assert.equal(result.finalScore, 7.1);
  // Rounding each judge first (7.44) would have given 7.15 → 7.2
});

test('team without valid sheets scores 0', () => {
  assert.deepEqual(summarizeTeamScores([]), { averageScore: 0, finalScore: 0, judgeCount: 0 });
  assert.deepEqual(summarizeTeamScores([undefined, null]), { averageScore: 0, finalScore: 0, judgeCount: 0 });
});

test('standings order by final score, then unrounded average', () => {
  const rows = [
    { id: 'a', finalScore: 7.1, averageScore: 7.06 },
    { id: 'b', finalScore: 7.2, averageScore: 7.15 },
    { id: 'c', finalScore: 7.1, averageScore: 7.12 },
  ];
  assert.deepEqual(rows.sort(compareStandings).map((r) => r.id), ['b', 'c', 'a']);
});
