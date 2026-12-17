const { isLegacyFilingPurposeCorrection } = require('../utils/blotterFilingPurpose');

describe('legacy app blotter filing-purpose correction', () => {
  const legacyAppBlotter = {
    status: 'new',
    sourceComplaint: 'complaint-id',
    filingPurposeRecorded: false
  };

  test.each([
    ['mediation', 'ongoing', true],
    ['visit', 'ongoing-no-mediation', false]
  ])('allows a matching %s action to record its purpose', (_label, status, requestedPurpose) => {
    expect(isLegacyFilingPurposeCorrection({
      blotter: legacyAppBlotter,
      status,
      requestedPurpose
    })).toBe(true);
  });

  test.each([
    ['mismatched action', { status: 'ongoing', requestedPurpose: false }],
    ['already recorded purpose', {
      blotter: { ...legacyAppBlotter, filingPurposeRecorded: true },
      status: 'ongoing',
      requestedPurpose: true
    }],
    ['non-app blotter', {
      blotter: { ...legacyAppBlotter, sourceComplaint: null },
      status: 'ongoing',
      requestedPurpose: true
    }],
    ['non-initial status', {
      blotter: { ...legacyAppBlotter, status: 'ongoing' },
      status: 'ongoing-2nd',
      requestedPurpose: true
    }]
  ])('rejects %s', (_label, testCase) => {
    expect(isLegacyFilingPurposeCorrection({
      blotter: testCase.blotter || legacyAppBlotter,
      status: testCase.status,
      requestedPurpose: testCase.requestedPurpose
    })).toBe(false);
  });
});
