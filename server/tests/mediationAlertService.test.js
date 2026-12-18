jest.mock('../models/Admin', () => ({ find: jest.fn() }));
jest.mock('../models/Blotter', () => ({ find: jest.fn() }));
jest.mock('../models/Notification', () => ({ updateOne: jest.fn() }));

const Admin = require('../models/Admin');
const Blotter = require('../models/Blotter');
const Notification = require('../models/Notification');
const {
  getMediationAlertDay,
  getMediationAlertPayload,
  syncMediationAlerts
} = require('../services/mediationAlertService');

describe('mediation alert service', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  test('alerts on days 14 and 15 only', () => {
    const blotter = {
      firstMediationScheduledDate: new Date('2026-03-10T00:00:00.000Z')
    };

    expect(getMediationAlertDay(blotter, new Date('2026-03-24T12:00:00.000Z'))).toBe(14);
    expect(getMediationAlertDay(blotter, new Date('2026-03-25T12:00:00.000Z'))).toBe(15);
    expect(getMediationAlertDay(blotter, new Date('2026-03-23T12:00:00.000Z'))).toBeNull();
  });

  test('falls back to first mediation history', () => {
    const blotter = {
      activityHistory: [{
        details: 'Mediation: 1st Mediation · Date: 2026-03-10'
      }]
    };

    expect(getMediationAlertDay(blotter, new Date('2026-03-25T00:00:00.000Z'))).toBe(15);
  });

  test('creates distinct day 14 and day 15 payloads', () => {
    const blotter = {
      _id: 'blotter-id',
      caseNumber: 'BL-2026-014'
    };

    expect(getMediationAlertPayload(blotter, 14)).toMatchObject({
      type: 'mediation_day_14',
      title: 'Mediation Day 14',
      metadata: { blotterId: 'blotter-id', alertDay: 14 }
    });
    expect(getMediationAlertPayload(blotter, 15)).toMatchObject({
      type: 'mediation_day_15',
      title: 'Mediation Day 15',
      metadata: { blotterId: 'blotter-id', alertDay: 15 }
    });
  });

  test('creates a deduplicated alert for each secretary', async () => {
    Admin.find.mockReturnValue({
      select: () => ({
        lean: jest.fn().mockResolvedValue([{ _id: 'secretary-id' }])
      })
    });
    Blotter.find.mockReturnValue({
      select: () => ({
        lean: jest.fn().mockResolvedValue([{
          _id: 'blotter-id',
          caseNumber: 'BL-2026-014',
          firstMediationScheduledDate: new Date('2026-03-10T00:00:00.000Z')
        }])
      })
    });
    Notification.updateOne.mockResolvedValue({ upsertedCount: 1 });

    const result = await syncMediationAlerts({
      today: new Date('2026-03-24T00:00:00.000Z')
    });

    expect(result).toEqual({
      checkedBlotters: 1,
      secretaryCount: 1,
      createdCount: 1
    });
    expect(Notification.updateOne).toHaveBeenCalledWith(
      { dedupeKey: 'mediation-alert:secretary-id:blotter-id:14' },
      expect.objectContaining({
        $setOnInsert: expect.objectContaining({
          recipient: 'secretary-id',
          type: 'mediation_day_14',
          metadata: expect.objectContaining({ alertDay: 14 })
        })
      }),
      { upsert: true }
    );
  });
});
