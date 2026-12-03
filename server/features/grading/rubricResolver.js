const mongoose = require('mongoose');

/**
 * Filter for exactly one rubric scope: a specific track of the round, or the
 * round-wide rubric when trackId is empty ({ trackId: null } also matches docs without the field).
 */
function rubricScopeFilter(roundId, trackId) {
  return { roundId, trackId: trackId || null };
}

/**
 * Active rubric that applies to a team on a track: the track's own rubric if one
 * exists, otherwise the round-wide rubric.
 */
async function findActiveRubric(roundId, trackId) {
  const Rubric = mongoose.model('Rubric');
  if (trackId) {
    const trackRubric = await Rubric.findOne({ ...rubricScopeFilter(roundId, trackId), isActive: true });
    if (trackRubric) return trackRubric;
  }
  return Rubric.findOne({ ...rubricScopeFilter(roundId, null), isActive: true });
}

function idOf(value) {
  if (!value) return null;
  return value._id || value;
}

/**
 * The track whose rubric a team is graded with in every round: the track it played in
 * the qualifying round. Teams promoted to the final keep it in originalTrackId.
 */
function homeTrackIdOf(team) {
  return idOf(team?.originalTrackId) || idOf(team?.trackId);
}

/**
 * Rubric a team is graded with in a round. The rubric follows the team from its home
 * track into later rounds (copied there by carryRubricsToRound), so this looks for the
 * home track's rubric first, then the team's current track, then the round-wide rubric.
 */
async function findRubricForTeam(roundId, team) {
  const Rubric = mongoose.model('Rubric');
  const homeTrackId = homeTrackIdOf(team);
  const currentTrackId = idOf(team?.trackId);

  if (homeTrackId) {
    const homeRubric = await Rubric.findOne({ ...rubricScopeFilter(roundId, homeTrackId), isActive: true });
    if (homeRubric) return homeRubric;
  }
  return findActiveRubric(roundId, currentTrackId);
}

/**
 * Splits teams into groups that share the same rubric in a round, so sheets and
 * imports covering a mixed track (e.g. the final) use the right criteria per team.
 * Teams without any rubric are left out. Returns [{ rubric, teams }].
 */
async function groupTeamsByRubric(roundId, teams) {
  const groups = new Map();
  for (const team of teams) {
    const rubric = await findRubricForTeam(roundId, team);
    if (!rubric) continue;
    const key = rubric._id.toString();
    if (!groups.has(key)) groups.set(key, { rubric, teams: [] });
    groups.get(key).teams.push(team);
  }
  return Array.from(groups.values());
}

/**
 * Copies each home track's rubric from one round into the next so promoted teams keep
 * being graded with the rubric of their qualifying track. A copy is scoped to
 * { roundId: toRound, trackId: homeTrack } and is edited independently afterwards, so a
 * rubric that already exists in that scope (copied earlier or set up by an admin) is
 * never overwritten.
 */
async function carryRubricsToRound({ fromRoundId, toRoundId, homeTrackIds, actorId }) {
  const Rubric = mongoose.model('Rubric');
  const Criterion = mongoose.model('Criterion');

  const uniqueIds = [...new Set(homeTrackIds.filter(Boolean).map((id) => id.toString()))];
  const carried = [];
  const kept = [];
  const missing = [];

  for (const homeTrackId of uniqueIds) {
    const existing = await Rubric.findOne({ ...rubricScopeFilter(toRoundId, homeTrackId), isActive: true });
    if (existing) {
      kept.push(existing);
      continue;
    }

    const source = await findActiveRubric(fromRoundId, homeTrackId);
    if (!source) {
      missing.push(homeTrackId);
      continue;
    }

    const copy = await Rubric.create({
      eventId: source.eventId,
      trackId: homeTrackId,
      roundId: toRoundId,
      name: source.name,
      description: source.description,
      totalWeight: source.totalWeight,
      maxCriterionScore: source.maxCriterionScore,
      version: source.version,
      isActive: true,
      isLocked: source.isLocked,
      createdBy: actorId,
      lockedBy: source.isLocked ? source.lockedBy : undefined,
      lockedAt: source.isLocked ? source.lockedAt : undefined,
      carriedFromRubricId: source._id,
    });

    const criteria = await Criterion.find({ rubricId: source._id }).lean();
    if (criteria.length > 0) {
      await Criterion.insertMany(criteria.map((c) => ({
        rubricId: copy._id,
        code: c.code,
        name: c.name,
        description: c.description,
        weight: c.weight,
        maxScore: c.maxScore,
        order: c.order,
        gradingLevels: (c.gradingLevels || []).map(({ _id, ...level }) => level),
        excellentDescription: c.excellentDescription,
        goodDescription: c.goodDescription,
        passedDescription: c.passedDescription,
        failedDescription: c.failedDescription,
      })));
    }
    carried.push(copy);
  }

  return { carried, kept, missing };
}

module.exports = {
  rubricScopeFilter,
  findActiveRubric,
  homeTrackIdOf,
  findRubricForTeam,
  groupTeamsByRubric,
  carryRubricsToRound,
};
