const {
  resolveManualDefendantEntry,
  validateManualDefendant
} = require('../utils/manualDefendant');

const validUnknownDefendant = {
  manualEntry: true,
  filingAgainstSomeone: true,
  hasDefendantAccount: false,
  identityUnknown: true,
  kpMediationRequired: false,
  identificationDescription: 'Adult wearing a blue jacket'
};

describe('manual defendant validation', () => {
  test('recognizes entered details when the manual-entry flag is missing', () => {
    expect(resolveManualDefendantEntry({
      manualEntry: false,
      filingAgainstSomeone: true,
      hasDefendantAccount: false,
      firstName: 'Alex'
    })).toBe(true);
  });

  test('does not infer manual entry when an account is selected', () => {
    expect(resolveManualDefendantEntry({
      manualEntry: false,
      filingAgainstSomeone: true,
      hasDefendantAccount: true,
      firstName: 'Alex'
    })).toBe(false);
  });

  test('allows an unidentified defendant for record purposes with a description', () => {
    expect(validateManualDefendant(validUnknownDefendant)).toEqual([]);
  });

  test('rejects unidentified defendants for KP mediation', () => {
    expect(validateManualDefendant({
      ...validUnknownDefendant,
      kpMediationRequired: true
    })).toContain('Unknown defendant identification can only be filed for record purposes or police referral');
  });

  test('requires all details for an identified manual defendant', () => {
    expect(validateManualDefendant({
      manualEntry: true,
      filingAgainstSomeone: true,
      hasDefendantAccount: false,
      identityUnknown: false,
      kpMediationRequired: true,
      firstName: 'Alex',
      lastName: '',
      address: 'Barangay VII',
      phoneNumber: '09123456789',
      relationship: 'Neighbor'
    })).toContain('Defendant last name is required');
  });

  test('allows an identified manual defendant without a contact number', () => {
    expect(validateManualDefendant({
      manualEntry: true,
      filingAgainstSomeone: true,
      hasDefendantAccount: false,
      identityUnknown: false,
      kpMediationRequired: true,
      firstName: 'Alex',
      lastName: 'Resident',
      address: 'Barangay VII',
      relationship: 'Neighbor'
    })).toEqual([]);
  });

  test('requires an identifying description when identity is unknown', () => {
    expect(validateManualDefendant({
      ...validUnknownDefendant,
      identificationDescription: ''
    })).toContain('Enter identifying details for the unknown defendant');
  });
});
