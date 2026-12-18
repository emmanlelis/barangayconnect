const formatDate = (value, includeTime = false) => {
  if (!value) return '';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';

  return includeTime
    ? date.toLocaleString('en-PH', { timeZone: 'Asia/Manila' })
    : date.toLocaleDateString('en-PH', { timeZone: 'Asia/Manila' });
};

const csvCell = (value) => {
  const cellValue = Array.isArray(value)
    ? value.join(' | ')
    : String(value ?? '');
  const safeValue = /^[\s\u0000-\u001f]*[=+\-@]/.test(cellValue)
    ? `'${cellValue}`
    : cellValue;
  return `"${safeValue.replace(/"/g, '""')}"`;
};

const escapeHtml = (value) => String(value ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const htmlText = (value) => escapeHtml(value || 'Not recorded').replace(/\r?\n/g, '<br>');

const getClassification = (record) => (
  [record.classification?.category, record.classification?.subCategory]
    .filter(Boolean)
    .join(' / ')
);

const getReportStatusLabel = (status) => {
  if (['ongoing', 'ongoing-no-mediation', 'ongoing-2nd', 'ongoing-3rd'].includes(status)) {
    return 'Ongoing';
  }
  if (status === 'lupon') return 'Endorsed to Pangkat Tagapagkasundo';
  if (status === 'no-show') return 'No Show';
  if (status === 'certificate-action') return 'Certificate to File Action';
  if (status === 'recorded') return 'Record Purposes Only';
  if (status === 'resolved') return 'Resolved';
  if (status === 'new') return 'New';
  return status || 'Not recorded';
};

const formatActions = (actions = []) => actions.map((item) => (
  [
    formatDate(item.createdAt, true),
    item.action,
    item.status ? `Status: ${getReportStatusLabel(item.status)}` : '',
    item.details,
    item.actorName ? `By: ${item.actorName}` : ''
  ].filter(Boolean).join(' - ')
));

const formatNotes = (notes = []) => notes.map((item) => (
  [formatDate(item.savedAt, true), item.content].filter(Boolean).join(': ')
));

const buildMonthlyBlotterReportCsv = (report, periodLabel) => {
  const headers = [
    'Reporting Period',
    'Case / Entry ID',
    'Entry Date',
    'Incident Date',
    'Incident Location',
    'Classification',
    'Subclassification',
    'Complainant',
    'Complainant Phone',
    'Complainant Email',
    'Complainant Address',
    'Respondent',
    'Respondent Phone',
    'Respondent Email',
    'Respondent Address',
    'Narrative / Facts of Case',
    'Action History',
    'Current Status',
    'Resolution',
    'Staff Notes'
  ];
  const rows = (report.cases || []).map((record) => [
    periodLabel,
    record.caseNumber,
    formatDate(record.entryDate),
    formatDate(record.incidentDate),
    record.location,
    record.classification?.category,
    record.classification?.subCategory,
    record.complainant?.name,
    record.complainant?.phoneNumber,
    record.complainant?.email,
    record.complainant?.address,
    record.respondent?.name,
    record.respondent?.phoneNumber,
    record.respondent?.email,
    record.respondent?.address,
    record.narrative,
    formatActions(record.actionHistory).join('\n'),
    getReportStatusLabel(record.currentStatus),
    record.resolution,
    formatNotes(record.staffNotes).join('\n')
  ]);

  return `\uFEFF${[headers, ...rows]
    .map((row) => row.map(csvCell).join(','))
    .join('\r\n')}`;
};

const buildPartyHtml = (label, party) => `
  <h3>${label}</h3>
  <p><strong>Name:</strong> ${htmlText(party?.name)}</p>
  <p><strong>Phone:</strong> ${htmlText(party?.phoneNumber)}</p>
  <p><strong>Email:</strong> ${htmlText(party?.email)}</p>
  <p><strong>Address:</strong> ${htmlText(party?.address)}</p>
`;

const buildMonthlyBlotterReportHtml = (report, periodLabel) => {
  const casesHtml = (report.cases || []).map((record) => {
    const actions = formatActions(record.actionHistory);
    const notes = formatNotes(record.staffNotes);
    const classification = getClassification(record);

    return `
      <article class="case">
        <h2>Case / Entry ID: ${htmlText(record.caseNumber)}</h2>
        <table>
          <tbody>
            <tr><th>Entry Date</th><td>${htmlText(formatDate(record.entryDate))}</td></tr>
            <tr><th>Incident Date</th><td>${htmlText(formatDate(record.incidentDate))}</td></tr>
            <tr><th>Incident Location</th><td>${htmlText(record.location)}</td></tr>
            <tr><th>Classification</th><td>${htmlText(classification)}</td></tr>
          </tbody>
        </table>
        <div class="parties">
          ${buildPartyHtml('Complainant', record.complainant)}
          ${buildPartyHtml('Respondent', record.respondent)}
        </div>
        <h3>Narrative / Facts of the Case</h3>
        <p>${htmlText(record.narrative)}</p>
        <h3>Action Taken &amp; Current Status</h3>
        <p><strong>Current Status:</strong> ${htmlText(getReportStatusLabel(record.currentStatus))}</p>
        <p><strong>Resolution:</strong> ${htmlText(record.resolution)}</p>
        <h4>Action History</h4>
        ${actions.length
          ? `<ul>${actions.map((action) => `<li>${htmlText(action)}</li>`).join('')}</ul>`
          : '<p>None recorded</p>'}
        <h4>Staff Notes</h4>
        ${notes.length
          ? `<ul>${notes.map((note) => `<li>${htmlText(note)}</li>`).join('')}</ul>`
          : '<p>None recorded</p>'}
      </article>
    `;
  }).join('');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <title>Monthly Blotter Report - ${escapeHtml(periodLabel)}</title>
    <style>
      @page { margin: 18mm; }
      body { color: #1f2937; font: 12px Arial, sans-serif; line-height: 1.45; }
      h1 { margin-bottom: 4px; text-align: center; }
      .report-meta { margin-bottom: 24px; text-align: center; }
      .case { border: 1px solid #9ca3af; margin: 0 0 18px; padding: 14px; page-break-inside: avoid; }
      .case h2 { margin: 0 0 10px; font-size: 15px; }
      h3 { margin: 12px 0 4px; font-size: 13px; }
      h4 { margin: 10px 0 4px; font-size: 12px; }
      p { margin: 4px 0; white-space: normal; overflow-wrap: anywhere; }
      table { border-collapse: collapse; width: 100%; }
      th, td { border: 1px solid #d1d5db; padding: 5px 7px; text-align: left; vertical-align: top; }
      th { width: 22%; }
      .parties { display: grid; gap: 12px; grid-template-columns: 1fr 1fr; }
      .parties h3 { border-bottom: 1px solid #d1d5db; padding-bottom: 3px; }
      ul { margin: 4px 0; padding-left: 20px; }
      li { margin-bottom: 4px; overflow-wrap: anywhere; }
      @media print { .case { break-inside: avoid; } }
    </style>
  </head>
  <body>
    <h1>Barangay Monthly Incident / Blotter Summary</h1>
    <div class="report-meta">
      <strong>Reporting Period:</strong> ${escapeHtml(periodLabel)}<br>
      <strong>Total Cases:</strong> ${Number(report.totalCases) || 0}
    </div>
    ${casesHtml || '<p>No blotter cases were recorded during this reporting period.</p>'}
  </body>
</html>`;
};

export {
  buildMonthlyBlotterReportCsv,
  buildMonthlyBlotterReportHtml,
  getReportStatusLabel,
  formatDate
};
