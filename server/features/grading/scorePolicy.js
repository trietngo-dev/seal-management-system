const LOCKED_SCORE_EDITORS = ['system_admin', 'student_assistant'];

// Official rule: every criterion is scored in 0.5 steps (0, 0.5, 1, …, 10).
const SCORE_STEP = 0.5;

/** True when value is a multiple of the score step (tolerates float noise such as 7.499999999). */
function isOnScoreStep(value, step = SCORE_STEP) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return false;
  const units = value / step;
  return Math.abs(units - Math.round(units)) < 1e-9;
}

function scoreStepMessage(criterionName) {
  return `Điểm tiêu chí "${criterionName}" phải theo nấc 0,5 (ví dụ 7 hoặc 7,5).`;
}

function validateScoreSubmissionPolicy(existingScores, actorRole, targetJudgeId) {
  if (!Array.isArray(existingScores) || existingScores.length === 0) {
    return { allowed: true };
  }

  if (!targetJudgeId) {
    return {
      allowed: false,
      reason: 'Thiếu judgeId để xác định quyền chấm điểm.',
    };
  }

  const targetJudgeScore = existingScores.find((score) => {
    const judgeId = score.judgeId || score.judge?._id || score.judge?._id?.toString();
    return judgeId && judgeId.toString() === targetJudgeId.toString();
  });

  // A judge may revise their own sheet until the round's scores are locked; the submit
  // route records every revision as a regrade_score audit with before/after values.
  if (targetJudgeScore && targetJudgeScore.status === 'locked' && !LOCKED_SCORE_EDITORS.includes(actorRole)) {
    return {
      allowed: false,
      reason: 'Điểm của giám khảo cho đội này đã bị khóa. Liên hệ Ban tổ chức nếu cần điều chỉnh.',
      existingScoreStatus: targetJudgeScore.status,
    };
  }

  return { allowed: true, isRegrade: !!targetJudgeScore };
}

function buildScoreChangeSummary(previousScore, nextScore, criteriaList = []) {
  const criteriaById = new Map(criteriaList.map((criterion) => [criterion._id.toString(), criterion]));
  const previousDetails = Array.isArray(previousScore?.details) ? previousScore.details : [];
  const nextDetails = Array.isArray(nextScore?.details) ? nextScore.details : [];
  const detailsById = new Map(nextDetails.map((detail) => [detail.criterionId?.toString() || detail.criterionId, detail]));

  const changes = [];
  const previousById = new Map(previousDetails.map((detail) => [detail.criterionId?.toString() || detail.criterionId, detail]));

  for (const [criterionId, detail] of detailsById.entries()) {
    const prev = previousById.get(criterionId);
    if (!prev) {
      continue;
    }

    if (prev.scoreValue !== detail.scoreValue) {
      const criterion = criteriaById.get(criterionId);
      changes.push({
        criterionId,
        criterionName: criterion?.name || 'Không xác định',
        change: { from: prev.scoreValue, to: detail.scoreValue },
      });
    }
  }

  return changes;
}

module.exports = {
  SCORE_STEP,
  isOnScoreStep,
  scoreStepMessage,
  validateScoreSubmissionPolicy,
  buildScoreChangeSummary,
};
