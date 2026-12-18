export const isDocumentAttachment = (attachment, attachmentUrl = '') => {
  const resourceType = attachment?.resourceType || attachment?.type || '';
  return resourceType === 'document'
    || /\.pdf$|\.html?$|\.docx?$|\.xlsx?$|\.txt$/i.test(attachmentUrl);
};
