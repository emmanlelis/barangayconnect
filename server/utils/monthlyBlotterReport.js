const PHILIPPINES_TIMEZONE_OFFSET_MS = 8 * 60 * 60 * 1000;

const getMonthlyReportDateRange = (year, month) => ({
  start: new Date(Date.UTC(year, month - 1, 1) - PHILIPPINES_TIMEZONE_OFFSET_MS),
  end: new Date(Date.UTC(year, month, 1) - PHILIPPINES_TIMEZONE_OFFSET_MS)
});

const getUserName = (user, fallback = '') => (
  user
    ? [user.firstName, user.middleName, user.lastName].filter(Boolean).join(' ').trim()
    : fallback
);

const formatAddress = (address) => {
  if (typeof address === 'string') return address.trim();
  if (!address || typeof address !== 'object') return '';

  return [
    address.street,
    address.purok,
    address.barangay,
    address.city,
    address.province,
    address.zipCode
  ]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(', ');
};

const getStaffNotes = (blotter) => {
  const generatedDocumentBodies = new Set(
    (blotter.generatedDocuments || [])
      .map((document) => document?.body)
      .filter(Boolean)
  );
  const notes = Array.isArray(blotter.notesHistory) && blotter.notesHistory.length > 0
    ? blotter.notesHistory
    : typeof blotter.notes === 'string' && blotter.notes.trim()
      ? [{ content: blotter.notes, savedAt: null }]
      : [];

  return notes
    .filter((note) => !generatedDocumentBodies.has(String(note?.content || '')))
    .map((note) => ({
      content: String(note?.content || ''),
      savedAt: note?.savedAt || null
    }));
};

const createMonthlyBlotterReport = (blotters, { month, year }) => ({
  month,
  year,
  totalCases: blotters.length,
  cases: blotters.map((blotter) => {
    const sourceComplaint = blotter.sourceComplaint || {};
    const complainantUser = blotter.complainantUser || sourceComplaint.user;
    const isAnonymous = Boolean(blotter.isAnonymous || sourceComplaint.isAnonymous);
    const respondentUser = blotter.defendantUser;

    return {
      id: String(blotter._id),
      caseNumber: blotter.caseNumber || '',
      entryDate: blotter.createdAt || null,
      incidentDate: blotter.incidentDate || sourceComplaint.incidentDate || null,
      location: blotter.location || sourceComplaint.location || '',
      classification: {
        category: blotter.category || sourceComplaint.category || '',
        subCategory: blotter.subCategory || sourceComplaint.subCategory || ''
      },
      complainant: {
        name: isAnonymous ? 'Anonymous' : getUserName(complainantUser, blotter.complainant || ''),
        phoneNumber: isAnonymous ? '' : (complainantUser?.phoneNumber || ''),
        email: isAnonymous ? '' : (complainantUser?.email || ''),
        address: isAnonymous ? '' : formatAddress(complainantUser?.address)
      },
      respondent: {
        name: getUserName(
          respondentUser,
          blotter.respondentName || sourceComplaint.respondentName || blotter.respondent || ''
        ),
        phoneNumber: respondentUser?.phoneNumber
          || blotter.respondentContactNumber
          || sourceComplaint.respondentContactNumber
          || '',
        email: respondentUser?.email
          || blotter.respondentEmail
          || sourceComplaint.respondentEmail
          || '',
        address: formatAddress(
          respondentUser?.address
          || blotter.respondentAddress
          || sourceComplaint.respondentAddress
        )
      },
      narrative: blotter.description || sourceComplaint.description || '',
      currentStatus: blotter.status || '',
      resolution: blotter.resolution || '',
      actionHistory: [...(blotter.activityHistory || [])]
        .sort((left, right) => (
          (Date.parse(left.createdAt || '') || 0) - (Date.parse(right.createdAt || '') || 0)
        ))
        .map((item) => ({
          action: item.action || '',
          status: item.status || '',
          details: item.details || '',
          actorName: item.actorName || '',
          createdAt: item.createdAt || null
        })),
      staffNotes: getStaffNotes(blotter)
    };
  })
});

module.exports = {
  createMonthlyBlotterReport,
  getMonthlyReportDateRange
};
