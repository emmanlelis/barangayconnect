import moment from 'moment';
import {
  formatDaysSinceFirstMediation,
  getFirstMediationScheduledDate,
  getDaysSinceFirstMediation,
  isPangkatReferralDue
} from './mediationCounters';

describe('first mediation day counter', () => {
  test('recovers the latest first mediation date from legacy activity history', () => {
    expect(getFirstMediationScheduledDate({
      scheduledMediationNumber: 4,
      activityHistory: [
        { details: '1 mediation · Date: 2026-03-10' },
        { details: 'Mediation: 1st Mediation · Rescheduled to: 2026-03-12' }
      ]
    })).toBe('2026-03-12');
  });

  test('counts calendar days from the recorded first mediation date, not case creation', () => {
    expect(getDaysSinceFirstMediation({
      createdAt: '2026-03-01T00:00:00.000Z',
      firstMediationScheduledDate: '2026-03-10T00:00:00.000Z'
    }, moment.utc('2026-03-12T16:00:00.000Z'))).toBe(2);
  });

  test('uses the current meeting date for legacy records still scheduled as the first mediation', () => {
    expect(getDaysSinceFirstMediation({
      scheduledMediationNumber: 1,
      dateOfMeeting: '2026-03-10T00:00:00.000Z'
    }, moment.utc('2026-03-12T00:00:00.000Z'))).toBe(2);
  });

  test('does not use a later mediation date as the first mediation date', () => {
    expect(getDaysSinceFirstMediation({
      scheduledMediationNumber: 2,
      dateOfMeeting: '2026-03-10T00:00:00.000Z'
    }, moment.utc('2026-03-12T00:00:00.000Z'))).toBeNull();
  });

  test('shows future scheduled dates as days until the first mediation', () => {
    const days = getDaysSinceFirstMediation({
      firstMediationScheduledDate: '2026-03-15T00:00:00.000Z'
    }, moment.utc('2026-03-12T00:00:00.000Z'));

    expect(formatDaysSinceFirstMediation(days)).toBe('Scheduled in 3 days');
  });

  test('flags referral only after more than 15 days', () => {
    expect(isPangkatReferralDue(15)).toBe(false);
    expect(isPangkatReferralDue(16)).toBe(true);
    expect(isPangkatReferralDue(null)).toBe(false);
  });
});
