const {
  ACTIVE_MEDIATION_STATUSES,
  ACTIVE_SCHEDULE_STATUSES,
  buildScheduledEventsQuery,
  findBookedMediationSlot,
  getMediationScheduleActivityLabel,
  getMediationNumberLabel,
  getMediationSlot,
  isWithinMediationWindow,
  normalizeMediationDate,
  resolveFirstMediationDateFromHistory,
  resolveFirstMediationScheduledDate
} = require('../utils/mediationSchedule');

describe('mediation schedule helpers', () => {
  test('lists only active, non-deleted scheduled events in the requested month', () => {
    const query = buildScheduledEventsQuery({ month: 3, year: 2026 });

    expect(query.$and[0]).toEqual({
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
    });
    expect(query.$and[1].status.$in).toEqual(ACTIVE_SCHEDULE_STATUSES);
    expect(query.$and[1].status.$in).toEqual([
      ...ACTIVE_MEDIATION_STATUSES,
      'ongoing-no-mediation'
    ]);
    expect(query.$and[2].dateOfMeeting).toEqual({
      $exists: true,
      $ne: null,
      $gte: new Date('2026-03-01T00:00:00.000Z'),
      $lt: new Date('2026-04-01T00:00:00.000Z')
    });
  });

  test('lists active scheduled events across all dates when no month is provided', () => {
    expect(buildScheduledEventsQuery()).toEqual({
      $and: [
        { $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }] },
        { status: { $in: ACTIVE_SCHEDULE_STATUSES } },
        { dateOfMeeting: { $exists: true, $ne: null } }
      ]
    });
  });

  test('normalizes valid date-only values without timezone shifts', () => {
    expect(normalizeMediationDate('2026-03-10').toISOString()).toBe('2026-03-10T00:00:00.000Z');
    expect(normalizeMediationDate('2026-02-30')).toBeNull();
    expect(normalizeMediationDate('2026-03-10invalid')).toBeNull();
  });

  test('maps scheduled times to the fixed morning and afternoon slots', () => {
    expect(getMediationSlot('09:00', '2026-03-10')).toBe('09:00');
    expect(getMediationSlot('13:00', '2026-03-10')).toBe('13:00');
    expect(getMediationSlot(null, '2026-03-10T13:00:00.000Z')).toBe('13:00');
    expect(getMediationSlot(null, '2026-03-10T00:00:00.000Z')).toBe('09:00');
  });

  test('formats mediation sequence labels without a 13th-session cap', () => {
    expect([1, 2, 3, 11, 12, 13, 21, 111].map(getMediationNumberLabel))
      .toEqual(['1st Mediation', '2nd Mediation', '3rd Mediation', '11th Mediation', '12th Mediation', '13th Mediation', '21st Mediation', '111th Mediation']);
    expect(getMediationNumberLabel(0)).toBe('Mediation');
    expect(getMediationNumberLabel(1.5)).toBe('Mediation');
  });

  test('labels reschedules separately from newly updated mediation schedules', () => {
    expect(getMediationScheduleActivityLabel(true)).toBe('Rescheduled');
    expect(getMediationScheduleActivityLabel(false)).toBe('Mediation schedule updated');
  });

  test('records and reschedules the first mediation date, then preserves it for later mediations', () => {
    const firstDate = resolveFirstMediationScheduledDate({
      nextScheduledMediationNumber: 1,
      nextDateOfMeeting: '2026-03-10'
    });
    expect(firstDate.toISOString()).toBe('2026-03-10T00:00:00.000Z');

    const rescheduledFirstDate = resolveFirstMediationScheduledDate({
      firstMediationScheduledDate: firstDate,
      currentScheduledMediationNumber: 1,
      currentDateOfMeeting: firstDate,
      nextScheduledMediationNumber: 1,
      nextDateOfMeeting: '2026-03-12'
    });
    expect(rescheduledFirstDate.toISOString()).toBe('2026-03-12T00:00:00.000Z');

    const secondDate = resolveFirstMediationScheduledDate({
      firstMediationScheduledDate: rescheduledFirstDate,
      currentScheduledMediationNumber: 1,
      currentDateOfMeeting: rescheduledFirstDate,
      nextScheduledMediationNumber: 2,
      nextDateOfMeeting: '2026-03-20'
    });
    expect(secondDate.toISOString()).toBe('2026-03-12T00:00:00.000Z');
  });

  test('backfills the first mediation date before an existing 1st schedule is changed', () => {
    const firstDate = resolveFirstMediationScheduledDate({
      currentScheduledMediationNumber: 1,
      currentDateOfMeeting: '2026-03-10',
      nextScheduledMediationNumber: 2,
      nextDateOfMeeting: '2026-03-20'
    });

    expect(firstDate.toISOString()).toBe('2026-03-10T00:00:00.000Z');
  });

  test('recovers the latest first mediation date from legacy activity history', () => {
    const firstDate = resolveFirstMediationDateFromHistory([
      { details: '1 mediation · Date: 2026-03-10' },
      { details: 'Mediation: 1st Mediation · Rescheduled to: 2026-03-12' }
    ]);

    expect(firstDate.toISOString()).toBe('2026-03-12T00:00:00.000Z');
    expect(resolveFirstMediationDateFromHistory([{ details: '2nd Mediation · Date: 2026-03-20' }]))
      .toBeNull();
  });

  test('allows dates through day 15 after the first mediation, inclusive', () => {
    expect(isWithinMediationWindow('2026-03-10', '2026-03-10')).toBe(true);
    expect(isWithinMediationWindow('2026-03-10', '2026-03-25')).toBe(true);
    expect(isWithinMediationWindow('2026-03-10', '2026-03-26')).toBe(false);
    expect(isWithinMediationWindow('2026-03-10', '2026-03-09')).toBe(false);
    expect(isWithinMediationWindow(null, '2026-03-20')).toBe(false);
  });

  test('finds an existing booking only in the requested date and slot', async () => {
    const records = [{
      caseNumber: 'BL-2026-001',
      dateOfMeeting: new Date('2026-03-10T00:00:00.000Z'),
      mediationTime: '09:00'
    }];
    const queryBuilder = {
      select: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(records)
    };
    const Blotter = { find: jest.fn().mockReturnValue(queryBuilder) };

    await expect(findBookedMediationSlot(Blotter, '2026-03-10', '09:00'))
      .resolves.toEqual(records[0]);
    await expect(findBookedMediationSlot(Blotter, '2026-03-10', '13:00'))
      .resolves.toBeNull();

    const query = Blotter.find.mock.calls[0][0];
    expect(query.$and[1].status.$in).toEqual(ACTIVE_MEDIATION_STATUSES);
    expect(query.$and[2].dateOfMeeting.$gte.toISOString()).toBe('2026-03-10T00:00:00.000Z');
    expect(query.$and[2].dateOfMeeting.$lt.toISOString()).toBe('2026-03-11T00:00:00.000Z');
  });
});
