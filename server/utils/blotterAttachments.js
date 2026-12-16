const getAttachmentUrl = (item) => {
  const url = [
    item?.url,
    item?.secure_url,
    item?.secureUrl,
    item?.webPath,
    item?.path
  ].find((candidate) => typeof candidate === 'string' && candidate.trim());

  return url?.trim() || '';
};

const normalizeBlotterAttachments = (attachments) => {
  if (attachments === undefined || attachments === null) {
    return { attachments: [], invalidCount: 0 };
  }

  if (!Array.isArray(attachments)) {
    return { attachments: [], invalidCount: 1 };
  }

  const normalizedAttachments = attachments.map((item) => {
    const resourceType = item?.resourceType || item?.resource_type;

    return {
      filename: item?.filename || item?.originalName || item?.originalname || 'attachment',
      url: getAttachmentUrl(item),
      resourceType: ['image', 'video', 'document'].includes(resourceType) ? resourceType : 'image',
      format: item?.format,
      size: item?.size || item?.bytes,
      uploadedAt: item?.uploadedAt ? new Date(item.uploadedAt) : new Date()
    };
  });

  const validAttachments = normalizedAttachments.filter((item) => item.url);

  return {
    attachments: validAttachments,
    invalidCount: normalizedAttachments.length - validAttachments.length
  };
};

module.exports = { normalizeBlotterAttachments };
