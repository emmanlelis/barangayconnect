import moment from 'moment';

export const isPangkatReferralDue = (days) => Number.isInteger(days) && days > 15;

export const getFirstMediationScheduledDate = (record) => {
  if (!record) {
    return null;
  }

  const savedFirstDate = record.firstMediationScheduledDate;
  if (savedFirstDate) {
    return savedFirstDate;
  }

  if (Number(record.scheduledMediationNumber) === 1) {
    return record.dateOfMeeting || record.earliestMediationDate || null;
  }

  const activities = Array.isArray(record.activityHistory) ? [...record.activityHistory].reverse() : [];
  for (const activity of activities) {
    const details = typeof activity?.details === 'string' ? activity.details : '';
    if (!/\b(?:1st|1)\s+mediation\b/i.test(details)) {
      continue;
    }

    const dateMatch = /(?:\bDate\b|\bRescheduled to\b):\s*(\d{4}-\d{2}-\d{2})/i.exec(details);
    if (dateMatch) {
      return dateMatch[1];
    }
  }

  return null;
};

export const getDaysSinceFirstMediation = (record, today = moment.utc()) => {
  const firstMediationDate = getFirstMediationScheduledDate(record);
  const firstDate = firstMediationDate ? moment.utc(firstMediationDate).startOf('day') : null;
  const currentDate = moment.utc(today).startOf('day');

  if (!firstDate?.isValid() || !currentDate.isValid()) {
    return null;
  }

  return currentDate.diff(firstDate, 'days');
};

export const formatDaysSinceFirstMediation = (days) => {
  if (days === null || days === undefined) {
    return 'N/A';
  }

  if (days < 0) {
    const daysUntilMediation = Math.abs(days);
    return `Scheduled in ${daysUntilMediation} ${daysUntilMediation === 1 ? 'day' : 'days'}`;
  }

  return `${days} ${days === 1 ? 'day' : 'days'}`;
};
