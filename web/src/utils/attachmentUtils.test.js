import { isDocumentAttachment } from './attachmentUtils';

describe('attachment utilities', () => {
  test('identifies document resource types', () => {
    expect(isDocumentAttachment({ resourceType: 'document' })).toBe(true);
  });

  test('identifies document URLs even when resource type is missing', () => {
    expect(isDocumentAttachment({}, 'https://example.com/case.html')).toBe(true);
  });

  test('does not classify image attachments as documents', () => {
    expect(isDocumentAttachment({ resourceType: 'image' }, 'https://example.com/photo.jpg')).toBe(false);
  });
});
