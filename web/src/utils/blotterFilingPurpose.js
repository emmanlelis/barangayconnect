const isTrue = (value) => value === true || value === 'true';

export const isKpMediationBlotter = (blotter) => (
  isTrue(blotter?.isForKpMediation)
  || isTrue(blotter?.sourceComplaint?.isForKpMediation)
);

export const hasRecordedFilingPurpose = (blotter) => (
  blotter?.filingPurposeRecorded === true
  || isKpMediationBlotter(blotter)
);
