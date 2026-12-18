const isLegacyFilingPurposeCorrection = ({ blotter, status, requestedPurpose }) => (
  blotter?.status === 'new'
  && Boolean(blotter?.sourceComplaint)
  && blotter?.filingPurposeRecorded !== true
  && typeof requestedPurpose === 'boolean'
  && (status === 'ongoing' || status === 'ongoing-no-mediation')
  && requestedPurpose === (status === 'ongoing')
);

const isEligibleForRecordPurposeAction = (blotter) => (
  blotter?.status === 'new'
  && Boolean(blotter?.sourceComplaint)
  && blotter?.filingPurposeRecorded === true
  && blotter?.isForKpMediation === false
);

module.exports = {
  isEligibleForRecordPurposeAction,
  isLegacyFilingPurposeCorrection
};
