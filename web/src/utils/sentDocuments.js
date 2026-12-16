const normalizeEmails = (value) => (
  (Array.isArray(value) ? value : value ? [value] : [])
    .map((email) => String(email || '').trim().toLowerCase())
    .filter(Boolean)
);

const isDocumentSent = (document) => Boolean(
  document?.sentAt || (Array.isArray(document?.sentTo) && document.sentTo.length > 0)
);

export const getLegacyCertificateDocument = (blotter) => {
  const documents = Array.isArray(blotter?.generatedDocuments)
    ? blotter.generatedDocuments
    : [];
  if (documents.some((document) => document?.documentType === 'certificate_to_file_action')) {
    return null;
  }

  const sentActivity = (Array.isArray(blotter?.activityHistory) ? blotter.activityHistory : [])
    .filter((activity) => activity?.action === 'Certificate to File Action sent by email')
    .sort((left, right) => (
      (Date.parse(right.createdAt || '') || 0) - (Date.parse(left.createdAt || '') || 0)
    ))[0];

  const notesHistory = Array.isArray(blotter?.notesHistory)
    ? blotter.notesHistory
    : typeof blotter?.notes === 'string'
      ? [{ content: blotter.notes }]
      : [];
  const sortedNotes = [...notesHistory]
    .sort((left, right) => (
      (Date.parse(right.savedAt || '') || 0) - (Date.parse(left.savedAt || '') || 0)
    ));
  const htmlNotes = sortedNotes
    .filter((note) => /<(p|div|span|img|br)\b/i.test(note?.content || ''));
  const certificateNote = sortedNotes.find((note) => (
    /certificate\s+to\s+file\s+action/i.test(String(note?.content || '').replace(/<[^>]*>/g, ' '))
  ));
  const legacyDocumentNote = sentActivity
    ? certificateNote || htmlNotes[0]
    : blotter?.status === 'certificate-action'
      ? certificateNote || htmlNotes[0]
      : null;
  const savedCertificateBody = blotter?.status === 'certificate-action'
    && typeof blotter?.subpoena?.body === 'string'
    && blotter.subpoena.body.trim()
    ? blotter.subpoena.body
    : '';
  const body = sentActivity
    ? legacyDocumentNote?.content || savedCertificateBody
    : savedCertificateBody || legacyDocumentNote?.content;
  if (!body) {
    return null;
  }

  const recipientTypes = new Set(
    Array.isArray(blotter?.subpoena?.recipientTypes)
      ? blotter.subpoena.recipientTypes
      : []
  );
  if (/complainant/i.test(sentActivity?.details || '')) {
    recipientTypes.add('complainant');
  }
  if (/defendant/i.test(sentActivity?.details || '')) {
    recipientTypes.add('defendant');
  }

  return {
    filename: `${blotter.caseNumber || 'blotter'}_certificate_to_file_action.html`,
    documentType: 'certificate_to_file_action',
    subject: blotter?.subpoena?.subject || `Certificate to File Action - ${blotter.caseNumber || ''}`,
    body,
    sentTo: blotter?.subpoena?.sentTo || [],
    recipientTypes: Array.from(recipientTypes),
    sentAt: sentActivity?.createdAt || blotter?.subpoena?.sentAt,
    archiveStatus: 'unavailable',
    isGeneratedOnly: !sentActivity && !blotter?.subpoena?.sentAt
  };
};

export const getBlotterGeneratedDocuments = (blotter) => {
  const documents = Array.isArray(blotter?.generatedDocuments)
    ? blotter.generatedDocuments
    : [];
  const generatedDocuments = documents.filter((document) => !isDocumentSent(document));
  const legacyCertificate = getLegacyCertificateDocument(blotter);
  if (
    legacyCertificate?.isGeneratedOnly
    && !generatedDocuments.some((document) => (
      document?.documentType === 'certificate_to_file_action'
      && document?.body === legacyCertificate.body
    ))
  ) {
    generatedDocuments.push(legacyCertificate);
  }

  const hasSavedSubpoena = documents.some((document) => document?.documentType === 'subpoena');
  const subpoenaBody = typeof blotter?.subpoena?.body === 'string'
    ? blotter.subpoena.body
    : '';
  if (
    !hasSavedSubpoena
    && subpoenaBody.trim()
    && !isDocumentSent(blotter?.subpoena)
    && blotter?.status !== 'certificate-action'
  ) {
    generatedDocuments.push({
      filename: `${blotter.caseNumber || 'blotter'}_subpoena.html`,
      documentType: 'subpoena',
      subject: blotter?.subpoena?.subject || `Summon Notice - ${blotter.caseNumber || ''}`,
      body: subpoenaBody,
      isGeneratedOnly: true
    });
  }

  return generatedDocuments;
};

export const getBlotterSentDocuments = (blotter) => {
  const documents = Array.isArray(blotter?.generatedDocuments)
    ? blotter.generatedDocuments
    : [];
  const sentDocuments = documents.filter(isDocumentSent);
  const legacyCertificate = getLegacyCertificateDocument(blotter);
  const sentLegacyCertificate = legacyCertificate && !legacyCertificate.isGeneratedOnly
    ? legacyCertificate
    : null;
  const documentsWithLegacyCertificate = sentLegacyCertificate
    ? [sentLegacyCertificate, ...sentDocuments]
    : sentDocuments;
  const sentSubpoena = blotter?.subpoena;
  if (!sentSubpoena?.sentAt) {
    return documentsWithLegacyCertificate;
  }

  const subpoenaSentAt = Date.parse(sentSubpoena.sentAt);
  const subpoenaRecipients = normalizeEmails(sentSubpoena.sentTo);
  const hasSavedSubpoena = documentsWithLegacyCertificate.some((document) => {
    if (document?.documentType !== 'subpoena') {
      return false;
    }

    const documentSentAt = Date.parse(document.sentAt || document.uploadedAt);
    const documentRecipients = normalizeEmails(document.sentTo);
    const recipientsMatch = !subpoenaRecipients.length
      || !documentRecipients.length
      || subpoenaRecipients.slice().sort().join('|') === documentRecipients.slice().sort().join('|');

    return recipientsMatch
      && Number.isFinite(subpoenaSentAt)
      && Number.isFinite(documentSentAt)
      && Math.abs(subpoenaSentAt - documentSentAt) <= 5 * 60 * 1000;
  });

  if (hasSavedSubpoena) {
    return documentsWithLegacyCertificate;
  }

  return [
    {
      filename: `${blotter.caseNumber || 'blotter'}_subpoena.html`,
      documentType: 'subpoena',
      subject: sentSubpoena.subject,
      body: sentSubpoena.body || '',
      sentTo: sentSubpoena.sentTo || [],
      recipientTypes: sentSubpoena.recipientTypes || [],
      sentAt: sentSubpoena.sentAt,
      archiveStatus: 'unavailable'
    },
    ...documentsWithLegacyCertificate
  ];
};

export const getSentDocumentRecipientTypes = (document, blotter) => {
  const savedTypes = Array.isArray(document?.recipientTypes)
    ? document.recipientTypes
    : document?.recipientType
      ? [document.recipientType]
      : [];
  const recipientTypes = new Set(
    savedTypes.filter((type) => type === 'complainant' || type === 'defendant')
  );

  if (recipientTypes.size > 0) {
    return Array.from(recipientTypes);
  }

  const sentTo = new Set(normalizeEmails(document?.sentTo));
  const complainantEmails = normalizeEmails([
    blotter?.complainantEmail,
    blotter?.complainantUser?.email,
    blotter?.subpoena?.complainantEmail
  ]);
  const defendantEmails = normalizeEmails([
    blotter?.respondentEmail,
    blotter?.defendantEmail,
    blotter?.defendantUser?.email,
    blotter?.subpoena?.defendantEmail
  ]);

  if (complainantEmails.some((email) => sentTo.has(email))) {
    recipientTypes.add('complainant');
  }
  if (defendantEmails.some((email) => sentTo.has(email))) {
    recipientTypes.add('defendant');
  }

  return Array.from(recipientTypes);
};
