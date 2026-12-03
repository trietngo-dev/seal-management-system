const mongoose = require('mongoose');

const STAFF_ROLES = ['judge', 'mentor'];

/**
 * When an event completes, judges and mentors become participants of it.
 * The original role is kept in `downgradedFrom` so the event can be reopened
 * without losing its staff (see restoreDowngradedEventRoles).
 */
async function downgradeEventRolesToParticipant(eventId) {
  const EventRole = mongoose.model('EventRole');
  const targetRoles = await EventRole.find({
    eventId,
    role: { $in: STAFF_ROLES },
    status: 'active'
  });

  for (const roleRecord of targetRoles) {
    const participantExists = await EventRole.findOne({
      userId: roleRecord.userId,
      eventId: roleRecord.eventId,
      role: 'participant',
      status: 'active'
    });

    roleRecord.downgradedFrom = roleRecord.role;
    if (participantExists) {
      // Already a participant: park the staff record instead of deleting it.
      roleRecord.status = 'removed';
    } else {
      roleRecord.role = 'participant';
    }
    await roleRecord.save();
  }
}

/**
 * Reverses downgradeEventRolesToParticipant when an event is reopened.
 * Returns the number of restored roles.
 */
async function restoreDowngradedEventRoles(eventId) {
  const EventRole = mongoose.model('EventRole');
  const downgraded = await EventRole.find({
    eventId,
    downgradedFrom: { $in: STAFF_ROLES }
  });

  let restored = 0;
  for (const roleRecord of downgraded) {
    roleRecord.role = roleRecord.downgradedFrom;
    roleRecord.status = 'active';
    roleRecord.downgradedFrom = undefined;
    try {
      await roleRecord.save();
      restored++;
    } catch (err) {
      if (err.code !== 11000) throw err;
      // The admin already re-assigned the same role/track while the event was closed.
      await EventRole.deleteOne({ _id: roleRecord._id });
    }
  }
  return restored;
}

module.exports = {
  downgradeEventRolesToParticipant,
  restoreDowngradedEventRoles
};
