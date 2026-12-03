// Official scoring arithmetic (đề V5, "Nguyên tắc tính điểm"):
//   Điểm Track mỗi giám khảo = (T1 + … + T8) / 8      → kept unrounded
//   Điểm cuối của đội = ROUND(trung bình điểm Track của các giám khảo hợp lệ, 1)
// ROUND follows Excel: half away from zero (7.25 → 7.3, 7.05 → 7.1).

/**
 * Excel ROUND. Shifts through the decimal string form so values such as 7.05 (stored as
 * 7.04999…) still round up as they do in Excel.
 */
function excelRound(value, digits = 1) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return value;
  const abs = Math.abs(value);
  const text = String(abs);
  let rounded;
  if (text.includes('e')) {
    const factor = 10 ** digits;
    rounded = Math.round(abs * factor) / factor;
  } else {
    rounded = Number(`${Math.round(Number(`${text}e${digits}`))}e-${digits}`);
  }
  return value < 0 ? -rounded : rounded;
}

/**
 * A team's result from the track scores of its valid judge sheets.
 * averageScore stays unrounded; finalScore is the official ROUND(…, 1).
 */
function summarizeTeamScores(trackScores) {
  const values = (trackScores || []).filter((v) => typeof v === 'number' && Number.isFinite(v));
  const judgeCount = values.length;
  if (judgeCount === 0) return { averageScore: 0, finalScore: 0, judgeCount: 0 };
  const averageScore = values.reduce((sum, v) => sum + v, 0) / judgeCount;
  return { averageScore, finalScore: excelRound(averageScore, 1), judgeCount };
}

/**
 * Standings order: official final score first; teams tied on it are ordered by the
 * unrounded average (a tie-break the contest rules leave to the organisers).
 */
function compareStandings(a, b) {
  const byFinal = (b.finalScore ?? 0) - (a.finalScore ?? 0);
  if (byFinal !== 0) return byFinal;
  return (b.averageScore ?? 0) - (a.averageScore ?? 0);
}

module.exports = {
  excelRound,
  summarizeTeamScores,
  compareStandings,
};
