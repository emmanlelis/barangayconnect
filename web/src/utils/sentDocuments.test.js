import {
  getLegacyCertificateDocument,
  getBlotterGeneratedDocuments,
  getBlotterSentDocuments,
  getSentDocumentRecipientTypes
} from './sentDocuments';

describe('sent blotter documents', () => {
  test('shows a sent subpoena from saved delivery details when no archive record exists', () => {
    const blotter = {
      caseNumber: 'BL-2026-012',
      respondentEmail: 'defendant@example.com',
      subpoena: {
        subject: 'Mediation Summon',
        body: '<p>Please attend mediation.</p>',
        sentAt: '2026-12-15T06:00:00.000Z',
        sentTo: ['defendant@example.com']
      },
      generatedDocuments: []
    };

    const documents = getBlotterSentDocuments(blotter);

    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({
      filename: 'BL-2026-012_subpoena.html',
      body: '<p>Please attend mediation.</p>',
      archiveStatus: 'unavailable'
    });
    expect(getSentDocumentRecipientTypes(documents[0], blotter)).toEqual(['defendant']);
  });

  test('does not duplicate a subpoena already archived for the same send', () => {
    const sentAt = '2026-12-15T06:00:00.000Z';
    const document = {
      documentType: 'subpoena',
      sentAt,
      sentTo: ['defendant@example.com']
    };
    const blotter = {
      subpoena: { sentAt, sentTo: ['defendant@example.com'] },
      generatedDocuments: [document]
    };

    expect(getBlotterSentDocuments(blotter)).toEqual([document]);
  });

  test('infers recipient labels for older archived documents', () => {
    const blotter = {
      complainantEmail: 'complainant@example.com',
      respondentEmail: 'defendant@example.com'
    };

    expect(getSentDocumentRecipientTypes({
      sentTo: ['complainant@example.com', 'defendant@example.com']
    }, blotter)).toEqual(['complainant', 'defendant']);
  });

  test('recovers a sent certificate from legacy Notes History without treating ordinary notes as documents', () => {
    const blotter = {
      caseNumber: 'BL-2026-013',
      status: 'certificate-action',
      notesHistory: [
        { content: '<p>Certificate text with signature.</p>', savedAt: '2026-12-15T06:00:00.000Z' },
        { content: 'Staff note', savedAt: '2026-12-15T07:00:00.000Z' }
      ],
      activityHistory: [{
        action: 'Certificate to File Action sent by email',
        details: 'Sent to Complainant and Defendant.',
        createdAt: '2026-12-15T08:00:00.000Z'
      }],
      generatedDocuments: []
    };

    const legacyDocument = getLegacyCertificateDocument(blotter);

    expect(legacyDocument).toMatchObject({
      documentType: 'certificate_to_file_action',
      body: '<p>Certificate text with signature.</p>',
      sentAt: '2026-12-15T08:00:00.000Z'
    });
    expect(getSentDocumentRecipientTypes(legacyDocument, blotter)).toEqual(['complainant', 'defendant']);
    expect(getBlotterSentDocuments(blotter)).toContainEqual(legacyDocument);
  });

  test('does not duplicate a certificate already recorded as a sent document', () => {
    const savedDocument = {
      documentType: 'certificate_to_file_action',
      sentAt: '2026-12-15T08:00:00.000Z',
      body: '<p>Certificate text with signature.</p>'
    };
    const blotter = {
      notesHistory: [{ content: savedDocument.body }],
      activityHistory: [{
        action: 'Certificate to File Action sent by email',
        createdAt: '2026-12-15T08:00:00.000Z'
      }],
      generatedDocuments: [savedDocument]
    };

    expect(getLegacyCertificateDocument(blotter)).toBeNull();
    expect(getBlotterSentDocuments(blotter)).toEqual([savedDocument]);
  });

  test('saves an unsent certificate under Generated Documents, not Sent Documents', () => {
    const blotter = {
      caseNumber: 'BL-2026-014',
      status: 'certificate-action',
      subpoena: {
        subject: 'Certificate to File Action - BL-2026-014',
        body: '<p>CERTIFICATE TO FILE ACTION</p><p>Prepared for the case.</p>'
      },
      notesHistory: [{ content: 'Staff case note' }],
      activityHistory: [],
      generatedDocuments: []
    };

    expect(getBlotterGeneratedDocuments(blotter)).toEqual([
      expect.objectContaining({
        documentType: 'certificate_to_file_action',
        body: blotter.subpoena.body,
        isGeneratedOnly: true
      })
    ]);
    expect(getBlotterSentDocuments(blotter)).toEqual([]);
  });

  test('recovers a generated certificate note from a closed case without an email activity', () => {
    const blotter = {
      caseNumber: 'BL-2026-015',
      status: 'certificate-action',
      notesHistory: [{
        content: 'CERTIFICATE TO FILE ACTION\nPrepared for the case.'
      }],
      activityHistory: [],
      generatedDocuments: []
    };

    expect(getBlotterGeneratedDocuments(blotter)).toEqual([
      expect.objectContaining({
        documentType: 'certificate_to_file_action',
        body: blotter.notesHistory[0].content
      })
    ]);
  });

  test('keeps unsent certificate drafts out of Sent Documents', () => {
    const draft = {
      documentType: 'certificate_to_file_action',
      body: '<p>Certificate draft.</p>',
      generatedAt: '2026-12-15T08:00:00.000Z'
    };
    const blotter = { generatedDocuments: [draft] };

    expect(getBlotterGeneratedDocuments(blotter)).toEqual([draft]);
    expect(getBlotterSentDocuments(blotter)).toEqual([]);
  });

  test('shows unsent summons under Generated Documents and removes them from that section after sending', () => {
    const draft = {
      documentType: 'subpoena',
      body: '<p>Summon draft.</p>',
      generatedAt: '2026-12-15T08:00:00.000Z'
    };
    const blotter = { generatedDocuments: [draft] };

    expect(getBlotterGeneratedDocuments(blotter)).toEqual([draft]);
    expect(getBlotterSentDocuments(blotter)).toEqual([]);

    const sentDocument = {
      ...draft,
      sentAt: '2026-12-15T08:10:00.000Z',
      sentTo: ['defendant@example.com']
    };
    blotter.generatedDocuments = [sentDocument];

    expect(getBlotterGeneratedDocuments(blotter)).toEqual([]);
    expect(getBlotterSentDocuments(blotter)).toEqual([sentDocument]);
  });

  test('recovers an unsent summon draft from saved subpoena content', () => {
    const blotter = {
      caseNumber: 'BL-2026-018',
      status: 'ongoing',
      subpoena: {
        subject: 'Mediation Summon',
        body: '<p>Please attend mediation.</p>'
      },
      generatedDocuments: []
    };

    expect(getBlotterGeneratedDocuments(blotter)).toEqual([
      expect.objectContaining({
        documentType: 'subpoena',
        body: blotter.subpoena.body,
        isGeneratedOnly: true
      })
    ]);
    expect(getBlotterSentDocuments(blotter)).toEqual([]);
  });

  test('keeps printed but unsent documents under Generated Documents', () => {
    const printedDraft = {
      documentType: 'subpoena',
      body: '<p>Printed summon.</p>',
      printedAt: '2026-12-15T08:10:00.000Z',
      printCount: 1
    };
    const blotter = { generatedDocuments: [printedDraft] };

    expect(getBlotterGeneratedDocuments(blotter)).toEqual([printedDraft]);
    expect(getBlotterSentDocuments(blotter)).toEqual([]);
  });
});
