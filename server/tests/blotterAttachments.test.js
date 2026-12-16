const { normalizeBlotterAttachments } = require('../utils/blotterAttachments');

describe('blotter attachment normalization', () => {
  test('preserves uploaded image metadata and its URL', () => {
    const result = normalizeBlotterAttachments([{
      filename: 'incident.jpg',
      secureUrl: 'https://files.example/incident.jpg',
      resourceType: 'image',
      size: 1234
    }]);

    expect(result.invalidCount).toBe(0);
    expect(result.attachments).toHaveLength(1);
    expect(result.attachments[0]).toMatchObject({
      filename: 'incident.jpg',
      url: 'https://files.example/incident.jpg',
      resourceType: 'image',
      size: 1234
    });
  });

  test('reports upload results without a usable URL instead of silently dropping them', () => {
    const result = normalizeBlotterAttachments([{ filename: 'incident.jpg' }]);

    expect(result).toMatchObject({
      attachments: [],
      invalidCount: 1
    });
  });

  test('treats an omitted attachment list as no attachments', () => {
    expect(normalizeBlotterAttachments(undefined)).toEqual({
      attachments: [],
      invalidCount: 0
    });
  });
});
