const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const RECIPIENT_LABELS = {
  complainant: 'Complainant',
  defendant: 'Defendant'
};

const resolveDocumentRecipients = ({
  recipientTypes,
  complainantEmail,
  defendantEmail,
  documentLabel = 'document'
}) => {
  if (!Array.isArray(recipientTypes) || recipientTypes.length === 0) {
    return { error: 'Select at least one recipient.' };
  }

  const uniqueRecipientTypes = [...new Set(recipientTypes)];
  if (uniqueRecipientTypes.some((type) => !RECIPIENT_LABELS[type])) {
    return { error: `Select a valid ${documentLabel} recipient.` };
  }

  const emailsByType = { complainant: complainantEmail, defendant: defendantEmail };
  const selectedRecipients = uniqueRecipientTypes.map((type) => ({
    type,
    label: RECIPIENT_LABELS[type],
    email: typeof emailsByType[type] === 'string' ? emailsByType[type].trim().toLowerCase() : ''
  }));
  const missingRecipient = selectedRecipients.find(({ email }) => !EMAIL_PATTERN.test(email));

  if (missingRecipient) {
    return { error: `Enter a valid email address for the selected ${missingRecipient.label}.` };
  }

  return {
    recipientTypes: uniqueRecipientTypes,
    recipients: [...new Set(selectedRecipients.map(({ email }) => email))],
    recipientLabels: selectedRecipients.map(({ label }) => label)
  };
};

const resolveCertificateRecipients = (options) => resolveDocumentRecipients({
  ...options,
  documentLabel: 'certificate'
});

const hasDocumentBeenSent = (document) => Boolean(
  document?.sentAt || (Array.isArray(document?.sentTo) && document.sentTo.length > 0)
);

const saveGeneratedDocumentDraft = (blotter, draft) => {
  blotter.generatedDocuments = Array.isArray(blotter.generatedDocuments)
    ? blotter.generatedDocuments
    : [];
  const hasSentCopy = blotter.generatedDocuments.some((document) => (
    document?.documentType === draft.documentType
    && hasDocumentBeenSent(document)
    && document.body === draft.body
  ));
  if (hasSentCopy) {
    return null;
  }

  const existingDraft = blotter.generatedDocuments.find((document) => (
    document?.documentType === draft.documentType
    && !hasDocumentBeenSent(document)
  ));
  const generatedDraft = {
    resourceType: 'document',
    archiveStatus: 'unavailable',
    ...draft
  };
  if (existingDraft) {
    Object.assign(existingDraft, generatedDraft);
    return existingDraft;
  }

  blotter.generatedDocuments.push(generatedDraft);
  return generatedDraft;
};

const recordGeneratedDocumentSend = (blotter, sentDocument, draftBody) => {
  blotter.generatedDocuments = Array.isArray(blotter.generatedDocuments)
    ? blotter.generatedDocuments
    : [];
  const unsentDocuments = blotter.generatedDocuments.filter((document) => (
    document?.documentType === sentDocument.documentType
    && !hasDocumentBeenSent(document)
  ));
  const matchingDraft = unsentDocuments.find((document) => (
    document.body === draftBody || document.body === sentDocument.body
  )) || (unsentDocuments.length === 1 ? unsentDocuments[0] : null);

  if (matchingDraft) {
    Object.assign(matchingDraft, sentDocument);
    return matchingDraft;
  }

  blotter.generatedDocuments.push(sentDocument);
  return sentDocument;
};

const markGeneratedDocumentPrinted = (blotter, {
  documentType,
  subject,
  body,
  printedAt
}) => {
  blotter.generatedDocuments = Array.isArray(blotter.generatedDocuments)
    ? blotter.generatedDocuments
    : [];
  let document = blotter.generatedDocuments.find((item) => (
    item?.documentType === documentType && item.body === body
  ));

  if (!document) {
    saveGeneratedDocumentDraft(blotter, {
      filename: `${blotter.caseNumber}_${documentType}.html`,
      documentType,
      subject,
      body,
      generatedAt: printedAt
    });
    document = blotter.generatedDocuments.find((item) => (
      item?.documentType === documentType && item.body === body
    ));
  }

  if (!document) {
    return null;
  }

  document.printedAt = printedAt;
  document.printCount = (Number(document.printCount) || 0) + 1;
  return document;
};

module.exports = {
  resolveDocumentRecipients,
  resolveCertificateRecipients,
  saveGeneratedDocumentDraft,
  recordGeneratedDocumentSend,
  markGeneratedDocumentPrinted
};
