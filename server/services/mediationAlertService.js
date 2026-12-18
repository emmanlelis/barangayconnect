const Admin = require('../models/Admin');
const Blotter = require('../models/Blotter');
const Notification = require('../models/Notification');
const {
  normalizeMediationDate,
  resolveFirstMediationDateFromHistory
} = require('../utils/mediationSchedule');

const ACTIVE_ALERT_STATUSES = ['ongoing', 'ongoing-2nd', 'ongoing-3rd'];
const ALERT_DAYS = [14, 15];

const getFirstMediationDate = (blotter) => (
  normalizeMediationDate(blotter?.firstMediationScheduledDate)
  || (
    Number(blotter?.scheduledMediationNumber) === 1
      ? normalizeMediationDate(blotter?.dateOfMeeting)
      : null
  )
  || resolveFirstMediationDateFromHistory(blotter?.activityHistory)
);

const getMediationAlertDay = (blotter, today = new Date()) => {
  const firstMediationDate = getFirstMediationDate(blotter);
  const currentDate = normalizeMediationDate(today);

  if (!firstMediationDate || !currentDate) {
    return null;
  }

  const elapsedDays = Math.round((currentDate - firstMediationDate) / 86400000);
  return ALERT_DAYS.includes(elapsedDays) ? elapsedDays : null;
};

const getMediationAlertPayload = (blotter, alertDay) => {
  const reference = blotter?.caseNumber || blotter?._id?.toString() || 'your blotter';
  const firstMediationDate = getFirstMediationDate(blotter);
  const isFinalDay = alertDay === 15;

  return {
    type: `mediation_day_${alertDay}`,
    title: `Mediation Day ${alertDay}`,
    message: isFinalDay
      ? `Blotter ${reference} has reached Day 15 since the 1st mediation. It is due for endorsement to Pangkat Tagapagkasundo.`
      : `Blotter ${reference} has reached Day 14 since the 1st mediation. It is nearing endorsement to Pangkat Tagapagkasundo.`,
    metadata: {
      blotterId: blotter?._id?.toString() || null,
      caseNumber: blotter?.caseNumber || null,
      alertDay,
      firstMediationScheduledDate: firstMediationDate
        ? firstMediationDate.toISOString()
        : null
    }
  };
};

const syncMediationAlerts = async ({ today = new Date() } = {}) => {
  const secretaries = await Admin.find({
    isActive: true,
    position: 'Barangay Secretary'
  })
    .select('_id')
    .lean();

  if (secretaries.length === 0) {
    return { checkedBlotters: 0, secretaryCount: 0, createdCount: 0 };
  }

  const blotters = await Blotter.find({
    isDeleted: { $ne: true },
    status: { $in: ACTIVE_ALERT_STATUSES }
  })
    .select('_id caseNumber firstMediationScheduledDate scheduledMediationNumber dateOfMeeting activityHistory')
    .lean();

  let createdCount = 0;
  for (const blotter of blotters) {
    const alertDay = getMediationAlertDay(blotter, today);
    if (!alertDay) {
      continue;
    }

    const payload = getMediationAlertPayload(blotter, alertDay);
    for (const secretary of secretaries) {
      const dedupeKey = `mediation-alert:${secretary._id}:${blotter._id}:${alertDay}`;
      const result = await Notification.updateOne(
        { dedupeKey },
        {
          $setOnInsert: {
            dedupeKey,
            recipient: secretary._id,
            type: payload.type,
            title: payload.title,
            message: payload.message,
            metadata: payload.metadata,
            isRead: false
          }
        },
        { upsert: true }
      );
      if (result.upsertedCount > 0) {
        createdCount += 1;
      }
    }
  }

  return {
    checkedBlotters: blotters.length,
    secretaryCount: secretaries.length,
    createdCount
  };
};

module.exports = {
  getMediationAlertDay,
  getMediationAlertPayload,
  syncMediationAlerts
};
