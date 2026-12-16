const ACTIVE_MEDIATION_STATUSES = [
  'ongoing',
  'ongoing-2nd',
  'ongoing-3rd',
  'lupon'
];

const ACTIVE_SCHEDULE_STATUSES = [
  ...ACTIVE_MEDIATION_STATUSES,
  'ongoing-no-mediation'
];

const MEDIATION_TIME_SLOTS = ['09:00', '13:00'];
const MEDIATION_WINDOW_DAYS = 15;

const buildScheduledEventsQuery = ({ month, year } = {}) => {
  const dateQuery = { $exists: true, $ne: null };
  if (month && year) {
    dateQuery.$gte = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
    dateQuery.$lt = new Date(Date.UTC(Number(year), Number(month), 1));
  }

  return {
    $and: [
      { $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }] },
      { status: { $in: ACTIVE_SCHEDULE_STATUSES } },
      { dateOfMeeting: dateQuery }
    ]
  };
};

const normalizeMediationDate = (value) => {
  if (!value) {
    return null;
  }

  const dateOnlyMatch = typeof value === 'string'
    ? /^(\d{4})-(\d{2})-(\d{2})(?:$|T)/.exec(value)
    : null;

  if (dateOnlyMatch) {
    const [, yearText, monthText, dayText] = dateOnlyMatch;
    const year = Number(yearText);
    const month = Number(monthText);
    const day = Number(dayText);
    const date = new Date(Date.UTC(year, month - 1, day));

    if (
      date.getUTCFullYear() !== year
      || date.getUTCMonth() !== month - 1
      || date.getUTCDate() !== day
    ) {
      return null;
    }

    return date;
  }

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) {
    return null;
  }

  return new Date(Date.UTC(
    parsedDate.getUTCFullYear(),
    parsedDate.getUTCMonth(),
    parsedDate.getUTCDate()
  ));
};

const resolveFirstMediationScheduledDate = ({
  firstMediationScheduledDate,
  currentScheduledMediationNumber,
  currentDateOfMeeting,
  nextScheduledMediationNumber,
  nextDateOfMeeting
}) => {
  const existingFirstDate = firstMediationScheduledDate
    || (currentScheduledMediationNumber === 1 ? currentDateOfMeeting : null);

  if (nextScheduledMediationNumber === 1 && nextDateOfMeeting) {
    return normalizeMediationDate(nextDateOfMeeting);
  }

  return existingFirstDate ? normalizeMediationDate(existingFirstDate) : null;
};

const resolveFirstMediationDateFromHistory = (activityHistory) => {
  if (!Array.isArray(activityHistory)) {
    return null;
  }

  for (const activity of [...activityHistory].reverse()) {
    const details = typeof activity?.details === 'string' ? activity.details : '';
    if (!/\b(?:1st|1)\s+mediation\b/i.test(details)) {
      continue;
    }

    const dateMatch = /(?:\bDate\b|\bRescheduled to\b):\s*(\d{4}-\d{2}-\d{2})/i.exec(details);
    const firstMediationDate = normalizeMediationDate(dateMatch?.[1]);
    if (firstMediationDate) {
      return firstMediationDate;
    }
  }

  return null;
};

const isWithinMediationWindow = (firstMediationDate, scheduledDate) => {
  const firstDate = normalizeMediationDate(firstMediationDate);
  const meetingDate = normalizeMediationDate(scheduledDate);
  if (!firstDate || !meetingDate) {
    return false;
  }

  const lastAllowedDate = new Date(firstDate);
  lastAllowedDate.setUTCDate(lastAllowedDate.getUTCDate() + MEDIATION_WINDOW_DAYS);

  return meetingDate >= firstDate && meetingDate <= lastAllowedDate;
};

const getMediationSlot = (time, dateOfMeeting) => {
  const timeMatch = typeof time === 'string'
    ? /^(\d{1,2}):(\d{2})/.exec(time.trim())
    : null;
  const meetingDate = dateOfMeeting ? new Date(dateOfMeeting) : null;
  const hour = timeMatch
    ? Number(timeMatch[1])
    : meetingDate && !Number.isNaN(meetingDate.getTime())
      ? meetingDate.getUTCHours()
      : Number.NaN;

  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    return null;
  }

  return hour < 12 ? '09:00' : '13:00';
};

const getMediationNumberLabel = (mediationNumber) => {
  if (!Number.isSafeInteger(mediationNumber) || mediationNumber < 1) {
    return 'Mediation';
  }

  const lastTwoDigits = mediationNumber % 100;
  const suffix = lastTwoDigits >= 11 && lastTwoDigits <= 13
    ? 'th'
    : ({ 1: 'st', 2: 'nd', 3: 'rd' }[mediationNumber % 10] || 'th');

  return `${mediationNumber}${suffix} Mediation`;
};

const getMediationScheduleActivityLabel = (isReschedule) => (
  isReschedule ? 'Rescheduled' : 'Mediation schedule updated'
);

const findBookedMediationSlot = async (Blotter, date, timeSlot, excludeId = null) => {
  const startOfDay = normalizeMediationDate(date);
  if (!startOfDay || !MEDIATION_TIME_SLOTS.includes(timeSlot)) {
    return null;
  }

  const endOfDay = new Date(startOfDay);
  endOfDay.setUTCDate(endOfDay.getUTCDate() + 1);

  const query = {
    $and: [
      { $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }] },
      { status: { $in: ACTIVE_MEDIATION_STATUSES } },
      { dateOfMeeting: { $gte: startOfDay, $lt: endOfDay } }
    ]
  };

  if (excludeId) {
    query._id = { $ne: excludeId };
  }

  const scheduledBlotters = await Blotter.find(query)
    .select('caseNumber dateOfMeeting mediationTime')
    .lean();

  return scheduledBlotters.find(
    (blotter) => getMediationSlot(blotter.mediationTime, blotter.dateOfMeeting) === timeSlot
  ) || null;
};

module.exports = {
  buildScheduledEventsQuery,
  ACTIVE_MEDIATION_STATUSES,
  ACTIVE_SCHEDULE_STATUSES,
  MEDIATION_TIME_SLOTS,
  findBookedMediationSlot,
  getMediationScheduleActivityLabel,
  getMediationNumberLabel,
  getMediationSlot,
  isWithinMediationWindow,
  normalizeMediationDate,
  resolveFirstMediationDateFromHistory,
  resolveFirstMediationScheduledDate
};
