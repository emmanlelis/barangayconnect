import {
  buildMonthlyBlotterReportCsv,
  buildMonthlyBlotterReportHtml
} from './monthlyBlotterReport';

const report = {
  totalCases: 1,
  cases: [{
    caseNumber: 'BL-2026-001',
    entryDate: '2026-02-01T04:00:00.000Z',
    classification: { category: 'Safety', subCategory: 'Noise complaint' },
    complainant: {
      name: 'Resident, "Jane"',
      phoneNumber: '09170000001',
      email: 'jane@example.test',
      address: 'Sample Street, Sample Barangay'
    },
    respondent: { name: 'John Respondent' },
    narrative: '<script>alert("x")</script>\nSecond line',
    currentStatus: 'ongoing',
    actionHistory: [{ action: 'Mediation scheduled', createdAt: '2026-02-02T04:00:00.000Z' }],
    staffNotes: [{ content: 'Follow-up needed' }]
  }]
};

describe('monthly blotter report exports', () => {
  test('generates CSV with quoted fields and all report sections', () => {
    const csv = buildMonthlyBlotterReportCsv(report, 'February 2026');

    expect(csv).toContain('"Reporting Period","Case / Entry ID"');
    expect(csv).toContain('"Resident, ""Jane"""');
    expect(csv).toContain('Mediation scheduled');
    expect(csv).toContain('"Follow-up needed"');
  });

  test('escapes report content in print HTML', () => {
    const html = buildMonthlyBlotterReportHtml(report, 'February 2026');

    expect(html).toContain('Barangay Monthly Incident / Blotter Summary');
    expect(html).toContain('&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;');
    expect(html).not.toContain('<script>alert');
    expect(html).toContain('Action Taken &amp; Current Status');
  });

  test('neutralizes spreadsheet formulas in exported notes', () => {
    const csv = buildMonthlyBlotterReportCsv({
      cases: [{
        staffNotes: [{ content: '=HYPERLINK("https://example.test","open")' }]
      }]
    }, 'February 2026');

    expect(csv).toContain(`"'=HYPERLINK(""https://example.test"",""open"")"`);
  });
});
