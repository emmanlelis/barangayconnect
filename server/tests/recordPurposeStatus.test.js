const Blotter = require('../models/Blotter');
const { isEligibleForRecordPurposeAction } = require('../utils/blotterFilingPurpose');

describe('record-purpose blotter status', () => {
  test('allows the recorded status in the blotter schema', () => {
    expect(Blotter.schema.path('status').enumValues).toContain('recorded');
  });

  test('allows the record action only for new app cases with a confirmed records-only purpose', () => {
    expect(isEligibleForRecordPurposeAction({
      status: 'new',
      sourceComplaint: 'complaint-id',
      filingPurposeRecorded: true,
      isForKpMediation: false
    })).toBe(true);

    expect(isEligibleForRecordPurposeAction({
      status: 'new',
      sourceComplaint: 'complaint-id',
      filingPurposeRecorded: true,
      isForKpMediation: true
    })).toBe(false);
    expect(isEligibleForRecordPurposeAction({
      status: 'new',
      sourceComplaint: 'complaint-id',
      filingPurposeRecorded: false,
      isForKpMediation: false
    })).toBe(false);
    expect(isEligibleForRecordPurposeAction({
      status: 'ongoing',
      sourceComplaint: 'complaint-id',
      filingPurposeRecorded: true,
      isForKpMediation: false
    })).toBe(false);
    expect(isEligibleForRecordPurposeAction({
      status: 'new',
      filingPurposeRecorded: true,
      isForKpMediation: false
    })).toBe(false);
  });
});
