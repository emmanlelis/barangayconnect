const SAMPLE_MEDIATION_ALERTS = [
  {
    day: 14,
    caseNumber: 'DEMO-2026-014',
    message: 'It is nearing endorsement to Pangkat Tagapagkasundo.'
  },
  {
    day: 15,
    caseNumber: 'DEMO-2026-015',
    message: 'It is due for endorsement to Pangkat Tagapagkasundo.'
  }
];

export const createMediationAlertPreviewNotifications = (createdAt = new Date()) => (
  SAMPLE_MEDIATION_ALERTS.map(({ day, caseNumber, message }) => ({
    _id: `demo-mediation-alert-day-${day}`,
    type: `mediation_day_${day}`,
    title: `Mediation Day ${day}`,
    message: `Blotter ${caseNumber} has reached Day ${day} since the 1st mediation. ${message}`,
    metadata: {
      caseNumber,
      alertDay: day,
      firstMediationScheduledDate: null
    },
    isRead: false,
    read: false,
    isDemoPreview: true,
    createdAt: createdAt.toISOString()
  }))
);
