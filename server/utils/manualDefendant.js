const resolveManualDefendantEntry = ({
  manualEntry,
  filingAgainstSomeone,
  hasDefendantAccount,
  identityUnknown,
  firstName,
  lastName,
  address,
  phoneNumber,
  relationship,
  identificationDescription
}) => {
  if (manualEntry) return true;
  if (!filingAgainstSomeone || hasDefendantAccount) return false;

  return identityUnknown || [
    firstName,
    lastName,
    address,
    phoneNumber,
    relationship,
    identificationDescription
  ].some((value) => typeof value === 'string' && value.trim());
};

const validateManualDefendant = ({
  manualEntry,
  filingAgainstSomeone,
  hasDefendantAccount,
  identityUnknown,
  kpMediationRequired,
  firstName,
  lastName,
  address,
  relationship,
  identificationDescription
}) => {
  const errors = [];

  if (filingAgainstSomeone && !hasDefendantAccount && !manualEntry) {
    errors.push('Select a defendant account or enter defendant details when filing against someone');
  }
  if (manualEntry && !filingAgainstSomeone) {
    errors.push('Manual defendant details can only be used when filing against someone');
  }
  if (manualEntry && hasDefendantAccount) {
    errors.push('Choose either a defendant account or manual defendant details');
  }
  if (identityUnknown && !manualEntry) {
    errors.push('Unknown defendant identification requires manual defendant entry');
  }
  if (manualEntry && !identityUnknown) {
    if (!firstName) errors.push('Defendant first name is required');
    if (!lastName) errors.push('Defendant last name is required');
    if (!address) errors.push('Defendant address is required');
    if (!relationship) errors.push('Defendant relationship is required');
  }
  if (identityUnknown && !identificationDescription) {
    errors.push('Enter identifying details for the unknown defendant');
  }
  if (identityUnknown && kpMediationRequired) {
    errors.push('Unknown defendant identification can only be filed for record purposes or police referral');
  }

  return errors;
};

module.exports = { resolveManualDefendantEntry, validateManualDefendant };
