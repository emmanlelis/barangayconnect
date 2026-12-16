const {
  resolveDocumentRecipients,
  resolveCertificateRecipients,
  saveGeneratedDocumentDraft,
  recordGeneratedDocumentSend,
  markGeneratedDocumentPrinted
} = require('../utils/certificateEmail');

describe('certificate email recipients', () => {
  test('requires an explicitly selected recipient', () => {
    expect(resolveCertificateRecipients({ recipientTypes: [] })).toEqual({
      error: 'Select at least one recipient.'
    });
  });

  test('resolves recipients for a generated document', () => {
    expect(resolveDocumentRecipients({
      recipientTypes: ['complainant', 'defendant'],
      complainantEmail: ' COMPLAINANT@example.com ',
      defendantEmail: 'respondent@example.com'
    })).toEqual({
      recipientTypes: ['complainant', 'defendant'],
      recipients: ['complainant@example.com', 'respondent@example.com'],
      recipientLabels: ['Complainant', 'Defendant']
    });
  });

  test('validates the email address for every selected recipient', () => {
    expect(resolveCertificateRecipients({
      recipientTypes: ['complainant', 'defendant'],
      complainantEmail: 'complainant@example.com',
      defendantEmail: ''
    })).toEqual({
      error: 'Enter a valid email address for the selected Defendant.'
    });
  });

  test('sends only to the selected party when one recipient is chosen', () => {
    expect(resolveCertificateRecipients({
      recipientTypes: ['complainant'],
      complainantEmail: 'complainant@example.com',
      defendantEmail: 'defendant@example.com'
    })).toEqual({
      recipientTypes: ['complainant'],
      recipients: ['complainant@example.com'],
      recipientLabels: ['Complainant']
    });
  });

  test('normalizes and deduplicates selected recipients', () => {
    expect(resolveCertificateRecipients({
      recipientTypes: ['complainant', 'defendant', 'complainant'],
      complainantEmail: ' Complainant@example.com ',
      defendantEmail: 'complainant@example.com'
    })).toEqual({
      recipientTypes: ['complainant', 'defendant'],
      recipients: ['complainant@example.com'],
      recipientLabels: ['Complainant', 'Defendant']
    });
  });

  test('promotes an unsent summon draft to a sent document after email delivery', () => {
    const blotter = { generatedDocuments: [] };
    const draft = saveGeneratedDocumentDraft(blotter, {
      filename: 'BL-2026-014_subpoena.html',
      documentType: 'subpoena',
      subject: 'Mediation Summon',
      body: '<p>Attend mediation.</p>',
      generatedAt: new Date('2026-12-15T08:00:00.000Z')
    });
    const sentAt = new Date('2026-12-15T08:10:00.000Z');

    const sentDocument = recordGeneratedDocumentSend(blotter, {
      documentType: 'subpoena',
      subject: 'Mediation Summon',
      body: '<p>Attend mediation.</p>',
      sentTo: ['defendant@example.com'],
      sentAt
    }, '<p>Attend mediation.</p>');

    expect(blotter.generatedDocuments).toHaveLength(1);
    expect(sentDocument).toBe(draft);
    expect(sentDocument).toMatchObject({
      sentAt,
      sentTo: ['defendant@example.com']
    });
  });

  test('records a custom template as a sent generated document', () => {
    const blotter = { generatedDocuments: [] };
    const body = '<p>Custom document with a saved signature.</p>';
    saveGeneratedDocumentDraft(blotter, {
      filename: 'BL-2026-014_custom_notice.html',
      documentType: 'custom_notice',
      subject: 'Custom notice',
      body
    });

    const sentAt = new Date('2026-12-15T08:10:00.000Z');
    const sentDocument = recordGeneratedDocumentSend(blotter, {
      filename: 'BL-2026-014_custom_notice.html',
      documentType: 'custom_notice',
      subject: 'Custom notice',
      body,
      sentTo: ['complainant@example.com'],
      recipientTypes: ['complainant'],
      sentAt
    }, body);

    expect(blotter.generatedDocuments).toHaveLength(1);
    expect(sentDocument).toMatchObject({
      documentType: 'custom_notice',
      sentAt,
      sentTo: ['complainant@example.com'],
      recipientTypes: ['complainant']
    });
  });

  test('tracks repeated print actions on the generated document', () => {
    const blotter = {
      caseNumber: 'BL-2026-014',
      generatedDocuments: [{
        documentType: 'subpoena',
        body: '<p>Attend mediation.</p>'
      }]
    };

    markGeneratedDocumentPrinted(blotter, {
      documentType: 'subpoena',
      subject: 'Mediation Summon',
      body: '<p>Attend mediation.</p>',
      printedAt: new Date('2026-12-15T08:10:00.000Z')
    });
    const printedDocument = markGeneratedDocumentPrinted(blotter, {
      documentType: 'subpoena',
      subject: 'Mediation Summon',
      body: '<p>Attend mediation.</p>',
      printedAt: new Date('2026-12-15T08:20:00.000Z')
    });

    expect(blotter.generatedDocuments).toHaveLength(1);
    expect(printedDocument.printedAt).toEqual(new Date('2026-12-15T08:20:00.000Z'));
    expect(printedDocument.printCount).toBe(2);
  });

  test('tracks printing for a custom template type', () => {
    const blotter = { caseNumber: 'BL-2026-014', generatedDocuments: [] };
    const printedAt = new Date('2026-12-15T08:10:00.000Z');

    const printedDocument = markGeneratedDocumentPrinted(blotter, {
      documentType: 'custom_notice',
      subject: 'Custom notice',
      body: '<p>Custom document.</p>',
      printedAt
    });

    expect(printedDocument).toMatchObject({
      documentType: 'custom_notice',
      printedAt,
      printCount: 1
    });
    expect(blotter.generatedDocuments).toHaveLength(1);
  });
});
