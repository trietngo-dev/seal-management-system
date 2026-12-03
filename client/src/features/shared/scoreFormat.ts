// Display rules of the official scoring (đề V5):
//   - a judge's track score (T1..T8)/8 is kept unrounded
//   - a team's final score is ROUND(average of the judges' track scores, 1), Excel style

/** Excel ROUND: half away from zero, safe for values such as 7.05 stored as 7.04999… */
export function excelRound(value: number, digits = 1): number {
  if (!Number.isFinite(value)) return value;
  const abs = Math.abs(value);
  const text = String(abs);
  const rounded = text.includes("e")
    ? Math.round(abs * 10 ** digits) / 10 ** digits
    : Number(`${Math.round(Number(`${text}e${digits}`))}e-${digits}`);
  return value < 0 ? -rounded : rounded;
}

type ScoreRow = { finalScore?: number | null; averageScore?: number | null } | null | undefined;

/** A team's official final score: the stored finalScore, else ROUND(averageScore, 1). */
export function finalScoreOf(row: ScoreRow): number | null {
  if (!row) return null;
  if (typeof row.finalScore === "number" && Number.isFinite(row.finalScore)) return excelRound(row.finalScore, 1);
  if (typeof row.averageScore === "number" && Number.isFinite(row.averageScore)) return excelRound(row.averageScore, 1);
  return null;
}

/** Final score as text with one decimal, e.g. "7.1", or the fallback when missing. */
export function formatFinalScore(row: ScoreRow, fallback = "—"): string {
  const value = finalScoreOf(row);
  return value === null ? fallback : value.toFixed(1);
}

/** A judge's unrounded track score as text (up to 4 decimals, no trailing zeros). */
export function formatTrackScore(value: number | null | undefined, fallback = "—"): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return fallback;
  return String(Number(value.toFixed(4)));
}

/** Standings order: final score (ROUND 1) first, then the unrounded average. */
export function compareStandings(a: ScoreRow, b: ScoreRow): number {
  const byFinal = (finalScoreOf(b) ?? 0) - (finalScoreOf(a) ?? 0);
  if (byFinal !== 0) return byFinal;
  return (b?.averageScore ?? 0) - (a?.averageScore ?? 0);
}
