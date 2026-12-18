import { createMediationAlertPreviewNotifications } from './mediationAlertPreview';

describe('mediation alert preview notifications', () => {
  test('builds clearly identified Day 14 and Day 15 sample alerts without real case references', () => {
    const createdAt = new Date('2026-12-19T00:00:00.000Z');
    const notifications = createMediationAlertPreviewNotifications(createdAt);

    expect(notifications).toHaveLength(2);
    expect(notifications).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: 'mediation_day_14',
        title: 'Mediation Day 14',
        isDemoPreview: true,
        read: false,
        createdAt: createdAt.toISOString(),
        metadata: { caseNumber: 'DEMO-2026-014', alertDay: 14, firstMediationScheduledDate: null }
      }),
      expect.objectContaining({
        type: 'mediation_day_15',
        title: 'Mediation Day 15',
        isDemoPreview: true,
        read: false,
        createdAt: createdAt.toISOString(),
        metadata: { caseNumber: 'DEMO-2026-015', alertDay: 15, firstMediationScheduledDate: null }
      })
    ]));
  });
});
