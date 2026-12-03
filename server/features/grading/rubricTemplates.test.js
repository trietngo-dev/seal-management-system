const test = require('node:test');
const assert = require('node:assert/strict');
const XLSX = require('xlsx-js-style');
const {
  SCORE_BANDS,
  TRACK_RUBRICS,
  buildTrackTemplateRows,
  isDescriptionHeader,
} = require('./rubricTemplates');

// Same header pattern the import-criteria parser uses for score-band columns
const gradingLevelRegex = /^(.+?)\s*\(\s*([\d.]+)\s*-\s*([\d.]+)\s*\)$/;

test('every track has T1–T8 with equal weights summing to 100%', () => {
  for (const trackNo of [1, 2, 3]) {
    const rows = buildTrackTemplateRows(trackNo);
    const data = rows.slice(1);
    assert.deepEqual(data.map((r) => r[0]), ['T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'T8']);
    const total = data.reduce((sum, r) => sum + parseFloat(r[2]), 0);
    assert.equal(total, 100);
    for (const r of data) {
      assert.ok(r[1], `track ${trackNo} ${r[0]} has a name`);
      assert.ok(r[3], `track ${trackNo} ${r[0]} has a description`);
      r.slice(4).forEach((cell) => assert.ok(cell, `track ${trackNo} ${r[0]} has every level description`));
    }
  }
  assert.equal(buildTrackTemplateRows(4), null);
});

test('each 0.5 step from 0 to 10 falls in exactly one score band', () => {
  for (let score = 0; score <= 10; score += 0.5) {
    const matching = SCORE_BANDS.filter((b) => score >= b.minScore && score <= b.maxScore);
    assert.equal(matching.length, 1, `score ${score}`);
  }
  assert.equal(Math.max(...SCORE_BANDS.map((b) => b.maxScore)), 10);
});

test('template written to xlsx parses back into the same levels and description column', () => {
  const ws = XLSX.utils.aoa_to_sheet(buildTrackTemplateRows(2));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Track2_Rubric');
  const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });

  const read = XLSX.read(buffer, { type: 'buffer' });
  const raw = XLSX.utils.sheet_to_json(read.Sheets[read.SheetNames[0]], { header: 1, defval: '' });
  const header = raw[0];

  assert.equal(String(raw[0][0]).trim().toLowerCase(), 'mã');
  const descColIdx = header.findIndex((h, idx) => idx >= 3 && isDescriptionHeader(h));
  assert.equal(descColIdx, 3);

  const levels = header
    .map((h, col) => ({ h: String(h).trim(), col }))
    .filter(({ col }) => col >= 3 && col !== descColIdx)
    .map(({ h }) => {
      const m = h.match(gradingLevelRegex);
      assert.ok(m, `header "${h}" matches the parser`);
      return { label: m[1].trim(), minScore: parseFloat(m[2]), maxScore: parseFloat(m[3]) };
    });
  assert.deepEqual(levels, SCORE_BANDS.map(({ label, minScore, maxScore }) => ({ label, minScore, maxScore })));
  assert.equal(raw[1][1], TRACK_RUBRICS[2].criteria[0][1]);
  assert.equal(raw[1][2], '12.5%');
});
