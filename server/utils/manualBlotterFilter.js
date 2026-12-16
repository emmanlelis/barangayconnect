const buildManualBlotterFilter = (userId) => ({
  isDeleted: false,
  complainantUser: userId,
  sourceComplaint: null,
  notes: { $not: /Complaint ID:\s*[a-f0-9]{24}/i }
});

module.exports = { buildManualBlotterFilter };
