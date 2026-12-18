import {
  getBlotterFilingPurposeLabel,
  hasRecordedFilingPurpose,
  isKpMediationBlotter
} from './blotterFilingPurpose';

describe('app blotter filing purpose', () => {
  test('treats a legacy false default as unknown until an admin records a choice', () => {
    const blotter = {
      filingPurposeRecorded: false,
      isForKpMediation: false,
      sourceComplaint: { isForKpMediation: false }
    };

    expect(hasRecordedFilingPurpose(blotter)).toBe(false);
    expect(isKpMediationBlotter(blotter)).toBe(false);
  });

  test('treats a saved record-only selection as known', () => {
    expect(hasRecordedFilingPurpose({
      filingPurposeRecorded: true,
      isForKpMediation: false
    })).toBe(true);
  });

  test('recognizes a legacy KP selection from either linked record', () => {
    expect(hasRecordedFilingPurpose({
      filingPurposeRecorded: false,
      sourceComplaint: { isForKpMediation: true }
    })).toBe(true);
    expect(isKpMediationBlotter({
      sourceComplaint: { isForKpMediation: 'true' }
    })).toBe(true);
  });

  test('labels KP, record-only, and unrecorded filing purposes', () => {
    expect(getBlotterFilingPurposeLabel({ isForKpMediation: true })).toBe('KP Mediation');
    expect(getBlotterFilingPurposeLabel({
      filingPurposeRecorded: true,
      isForKpMediation: false
    })).toBe('Record Purposes Only');
    expect(getBlotterFilingPurposeLabel({
      filingPurposeRecorded: false,
      isForKpMediation: false
    })).toBe('Not Recorded');
  });
});
