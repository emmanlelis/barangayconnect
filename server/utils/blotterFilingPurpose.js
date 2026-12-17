const isLegacyFilingPurposeCorrection = ({ blotter, status, requestedPurpose }) => (
  blotter?.status === 'new'
  && Boolean(blotter?.sourceComplaint)
  && blotter?.filingPurposeRecorded !== true
  && typeof requestedPurpose === 'boolean'
  && (status === 'ongoing' || status === 'ongoing-no-mediation')
  && requestedPurpose === (status === 'ongoing')
);

module.exports = { isLegacyFilingPurposeCorrection };
