const Complaint = require('../models/Complaint');
const Notification = require('../models/Notification');
const { getMediationNumberLabel } = require('../utils/mediationSchedule');

const normalizeId = (value) => (value ? value.toString() : null);

const uniqueIds = (values = []) => [...new Set(values.map(normalizeId).filter(Boolean))];

const normalizeNotificationTerminology = (text) => (
  typeof text === 'string'
    ? text.replace(
        /\b(?:Lupon\s+ng\s+Tagapamayapa|Pangkat\s+Tagapamayapa)\b/gi,
        'Pangkat Tagapagkasundo'
      )
    : text
);

const normalizeNotificationForDisplay = (notification) => {
  const data = typeof notification.toObject === 'function'
    ? notification.toObject()
    : notification;

  return {
    ...data,
    title: normalizeNotificationTerminology(data.title),
    message: normalizeNotificationTerminology(data.message)
  };
};

const createNotification = async ({ recipient, type, title, message, metadata = {} }) => {
  if (!recipient) {
    return null;
  }

  return Notification.create({
    recipient,
    type,
    title,
    message,
    metadata
  });
};

const createNotifications = async (recipients = [], payload) => {
  const recipientIds = uniqueIds(recipients);

  if (recipientIds.length === 0) {
    return [];
  }

  return Promise.all(recipientIds.map((recipient) => createNotification({ recipient, ...payload })));
};

const resolveBlotterRecipients = async (blotter) => {
  const recipients = [];

  if (blotter?.sourceComplaint) {
    const complaint = await Complaint.findById(blotter.sourceComplaint).select('user');
    if (complaint?.user) {
      recipients.push(complaint.user);
    }
  }

  if (blotter?.complainantUser) {
    recipients.push(blotter.complainantUser);
  }

  if (blotter?.defendantUser) {
    recipients.push(blotter.defendantUser);
  }

  return uniqueIds(recipients);
};

const getBlotterReference = (blotter) => blotter?.caseNumber || blotter?._id?.toString() || 'your blotter';

const getScheduledDateTime = (blotter) => {
  const date = blotter?.dateOfMeeting ? new Date(blotter.dateOfMeeting) : null;
  const dateLabel = date && !Number.isNaN(date.getTime())
    ? date.toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
        timeZone: 'UTC'
      })
    : '';
  const timeMatch = typeof blotter?.mediationTime === 'string'
    ? /^(\d{1,2}):(\d{2})/.exec(blotter.mediationTime.trim())
    : null;
  const hour = timeMatch ? Number(timeMatch[1]) : null;
  const minute = timeMatch ? Number(timeMatch[2]) : null;
  const timeLabel = Number.isInteger(hour) && hour >= 0 && hour <= 23
    && Number.isInteger(minute) && minute >= 0 && minute <= 59
    ? `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${hour >= 12 ? 'PM' : 'AM'}`
    : '';

  return [dateLabel, timeLabel ? `at ${timeLabel}` : ''].filter(Boolean).join(' ');
};

const getSubmissionNotification = (blotter) => ({
  type: 'blotter_submitted',
  title: 'Blotter Submitted',
  message: `Your blotter has been submitted successfully. Blotter ID: ${getBlotterReference(blotter)}.`,
  metadata: {
    blotterId: normalizeId(blotter?._id),
    caseNumber: blotter?.caseNumber || null,
    complaintId: normalizeId(blotter?.sourceComplaint)
  }
});

const getReceivedNotification = (blotter) => ({
  type: 'blotter_received',
  title: 'New Blotter Received',
  message: `A blotter case has been filed against your account. Blotter ID: ${getBlotterReference(blotter)}.`,
  metadata: {
    blotterId: normalizeId(blotter?._id),
    caseNumber: blotter?.caseNumber || null,
    complaintId: normalizeId(blotter?.sourceComplaint)
  }
});

const getStatusNotification = (blotter, { rescheduled = false } = {}) => {
  const reference = getBlotterReference(blotter);
  const scheduledDateTime = getScheduledDateTime(blotter);
  const scheduleNotification = (type, subject) => ({
    type,
    title: `${subject} ${rescheduled ? 'Rescheduled' : 'Scheduled'}`,
    message: `The ${subject.toLowerCase()} for blotter ${reference} has been ${rescheduled ? 'rescheduled' : 'scheduled'}${scheduledDateTime ? ` ${rescheduled ? 'to' : 'for'} ${scheduledDateTime}` : ''}.`
  });
  const scheduleNotifications = {
    'ongoing-no-mediation': ['blotter_visit_scheduled', 'Visit'],
    ongoing: ['blotter_mediation_1_scheduled', '1st Mediation'],
    'ongoing-2nd': ['blotter_mediation_2_scheduled', '2nd Mediation'],
    'ongoing-3rd': ['blotter_mediation_3_scheduled', '3rd Mediation']
  };
  const getMediationScheduleNotification = () => {
    const mediationNumber = Number(blotter?.scheduledMediationNumber);
    if (Number.isSafeInteger(mediationNumber) && mediationNumber > 0) {
      return [
        mediationNumber <= 3
          ? `blotter_mediation_${mediationNumber}_scheduled`
          : 'blotter_mediation_scheduled',
        getMediationNumberLabel(mediationNumber)
      ];
    }

    return scheduleNotifications[blotter?.status]
      || ['blotter_mediation_rescheduled', 'Mediation'];
  };

  if (rescheduled) {
    const [type, subject] = blotter?.status === 'ongoing-no-mediation'
      ? scheduleNotifications['ongoing-no-mediation']
      : getMediationScheduleNotification();
    return scheduleNotification(type, subject);
  }

  switch (blotter?.status) {
    case 'ongoing-no-mediation':
      return scheduleNotification(...scheduleNotifications['ongoing-no-mediation']);
    case 'ongoing':
    case 'ongoing-2nd':
    case 'ongoing-3rd':
      return scheduleNotification(...getMediationScheduleNotification());
    case 'lupon':
      return {
        type: 'blotter_lupon',
        title: 'Endorsed to Pangkat Tagapagkasundo',
        message: `Your blotter has been endorsed to Pangkat Tagapagkasundo. Blotter ID: ${reference}.`
      };
    case 'resolved':
      return {
        type: 'blotter_resolved',
        title: 'Blotter Closed - Resolved',
        message: `Your blotter has been closed as resolved. Blotter ID: ${reference}.`
      };
    case 'no-show':
      return {
        type: 'blotter_no_show',
        title: 'Blotter Closed - No Show',
        message: `Your blotter has been closed as no show. Blotter ID: ${reference}.`
      };
    default:
      return {
        type: 'blotter_update',
        title: 'Blotter Updated',
        message: `There is an update on blotter ${reference}.`
      };
  }
};

const getAccountUpdateNotification = (kind) => {
  if (kind === 'password_changed') {
    return {
      type: 'password_changed',
      title: 'Password Changed',
      message: 'Your password was changed successfully.'
    };
  }

  return {
    type: 'profile_updated',
    title: 'Account Updated',
    message: 'Your account details were updated successfully.'
  };
};

module.exports = {
  createNotification,
  createNotifications,
  normalizeNotificationForDisplay,
  resolveBlotterRecipients,
  getSubmissionNotification,
  getReceivedNotification,
  getStatusNotification,
  getAccountUpdateNotification
};