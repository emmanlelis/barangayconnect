const {
  createMonthlyBlotterReport,
  getMonthlyReportDateRange
} = require('../utils/monthlyBlotterReport');

describe('monthly blotter report', () => {
  test('uses Philippine local month boundaries', () => {
    expect(getMonthlyReportDateRange(2026, 2)).toEqual({
      start: new Date('2026-01-31T16:00:00.000Z'),
      end: new Date('2026-02-28T16:00:00.000Z')
    });
  });

  test('includes party contact details but preserves anonymous complainants', () => {
    const report = createMonthlyBlotterReport([
      {
        _id: 'case-1',
        caseNumber: 'BL-2026-001',
        complainant: 'Jane Resident',
        complainantUser: {
          firstName: 'Jane',
          middleName: 'A.',
          lastName: 'Resident',
          email: 'jane@example.test',
          phoneNumber: '09170000001',
          address: { barangay: 'Sample Barangay', city: 'Sample City' }
        },
        respondent: 'John Respondent',
        isAnonymous: false
      },
      {
        _id: 'case-2',
        caseNumber: 'BL-2026-002',
        complainant: 'Private Complainant',
        isAnonymous: true
      }
    ], { month: 2, year: 2026 });

    expect(report.cases[0].complainant).toEqual({
      name: 'Jane A. Resident',
      phoneNumber: '09170000001',
      email: 'jane@example.test',
      address: 'Sample Barangay, Sample City'
    });
    expect(report.cases[1].complainant).toEqual({
      name: 'Anonymous',
      phoneNumber: '',
      email: '',
      address: ''
    });
  });

  test('includes actions and staff notes but excludes generated document text from notes', () => {
    const report = createMonthlyBlotterReport([{
      _id: 'case-1',
      activityHistory: [{
        action: 'Mediation scheduled',
        details: 'Set for February 12',
        status: 'ongoing',
        createdAt: '2026-02-01T10:00:00.000Z'
      }],
      notesHistory: [
        { content: 'Called the respondent', savedAt: '2026-02-02T10:00:00.000Z' },
        { content: '<p>Summons document</p>', savedAt: '2026-02-03T10:00:00.000Z' }
      ],
      generatedDocuments: [{ body: '<p>Summons document</p>' }]
    }], { month: 2, year: 2026 });

    expect(report.cases[0].actionHistory).toHaveLength(1);
    expect(report.cases[0].staffNotes).toEqual([
      { content: 'Called the respondent', savedAt: '2026-02-02T10:00:00.000Z' }
    ]);
  });
});
