const isTrue = (value) => value === true || value === 'true';

export const isKpMediationBlotter = (blotter) => (
  isTrue(blotter?.isForKpMediation)
  || isTrue(blotter?.sourceComplaint?.isForKpMediation)
);

export const hasRecordedFilingPurpose = (blotter) => (
  blotter?.filingPurposeRecorded === true
  || isKpMediationBlotter(blotter)
);

export const getBlotterFilingPurposeLabel = (blotter) => {
  if (isKpMediationBlotter(blotter)) {
    return 'KP Mediation';
  }

  if (hasRecordedFilingPurpose(blotter)) {
    return 'Record Purposes Only';
  }

  return 'Not Recorded';
};
