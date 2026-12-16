const {
  getStatusNotification,
  normalizeNotificationForDisplay
} = require('../services/notificationService');

describe('blotter schedule notifications', () => {
  const blotter = {
    caseNumber: 'BL-2026-012',
    status: 'ongoing-2nd',
    scheduledMediationNumber: 2,
    dateOfMeeting: new Date('2026-12-18T00:00:00.000Z'),
    mediationTime: '13:00'
  };

  test('includes the scheduled date and time for a mediation notification', () => {
    expect(getStatusNotification(blotter)).toMatchObject({
      title: '2nd Mediation Scheduled',
      message: 'The 2nd mediation for blotter BL-2026-012 has been scheduled for December 18, 2026 at 1:00 PM.'
    });
  });

  test('labels a reschedule and includes the new date and time', () => {
    expect(getStatusNotification(blotter, { rescheduled: true })).toMatchObject({
      title: '2nd Mediation Rescheduled',
      message: 'The 2nd mediation for blotter BL-2026-012 has been rescheduled to December 18, 2026 at 1:00 PM.'
    });
  });

  test('uses the selected number for mediation notifications after the 3rd session', () => {
    expect(getStatusNotification({
      ...blotter,
      status: 'ongoing-3rd',
      scheduledMediationNumber: 14
    })).toMatchObject({
      type: 'blotter_mediation_scheduled',
      title: '14th Mediation Scheduled',
      message: 'The 14th mediation for blotter BL-2026-012 has been scheduled for December 18, 2026 at 1:00 PM.'
    });
  });

  test('uses the updated name for Pangkat endorsement notifications', () => {
    expect(getStatusNotification({
      caseNumber: 'BL-2026-012',
      status: 'lupon'
    })).toMatchObject({
      type: 'blotter_lupon',
      title: 'Endorsed to Pangkat Tagapagkasundo',
      message: 'Your blotter has been endorsed to Pangkat Tagapagkasundo. Blotter ID: BL-2026-012.'
    });
  });

  test('normalizes legacy terminology in saved notification text for display', () => {
    expect(normalizeNotificationForDisplay({
      title: 'Endorsed to Lupon ng Tagapamayapa',
      message: 'Endorsed to Pangkat Tagapamayapa.'
    })).toMatchObject({
      title: 'Endorsed to Pangkat Tagapagkasundo',
      message: 'Endorsed to Pangkat Tagapagkasundo.'
    });
  });
});
