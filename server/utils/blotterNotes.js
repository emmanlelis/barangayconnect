const appendBlotterNote = (blotter, content, savedAt) => {
  if (!Array.isArray(blotter.notesHistory)) {
    blotter.notesHistory = [];
  }

  if (blotter.notesHistory.length === 0 && typeof blotter.notes === 'string' && blotter.notes.trim()) {
    // Older notes have no per-save timestamp, so preserve them without guessing one.
    blotter.notesHistory.push({
      content: blotter.notes.trim(),
      savedAt: null
    });
  }

  const note = {
    content: content.trim(),
    savedAt
  };
  blotter.notes = note.content;
  blotter.notesHistory.push(note);

  return note;
};

module.exports = { appendBlotterNote };
