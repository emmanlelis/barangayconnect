const { appendBlotterNote } = require('../utils/blotterNotes');
const Blotter = require('../models/Blotter');

describe('blotter note history', () => {
  test('appends each saved note with its timestamp and preserves legacy notes without inventing a timestamp', () => {
    const blotter = new Blotter({ notes: 'Existing note' });
    const firstSavedAt = new Date('2026-12-15T08:30:00.000Z');
    const secondSavedAt = new Date('2026-12-15T09:00:00.000Z');

    appendBlotterNote(blotter, ' First update ', firstSavedAt);
    appendBlotterNote(blotter, 'Second update', secondSavedAt);

    expect(blotter.notes).toBe('Second update');
    expect(blotter.notesHistory.map(({ content, savedAt }) => ({ content, savedAt }))).toEqual([
      { content: 'Existing note', savedAt: null },
      { content: 'First update', savedAt: firstSavedAt },
      { content: 'Second update', savedAt: secondSavedAt }
    ]);
  });
});
