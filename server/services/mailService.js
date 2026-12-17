const nodemailer = require('nodemailer');
const crypto = require('crypto');
const MailSettings = require('../models/MailSettings');

const SETTINGS_KEY = 'default';

const getMailProvider = () => (process.env.EMAIL_PROVIDER || 'smtp').trim().toLowerCase();

const normalizeSecure = (value, port) => {
  if (typeof value === 'boolean') {
    return value;
  }

  if (typeof value === 'string') {
    return value === 'true';
  }

  return Number(port) === 465;
};

const getEnvMailSettings = () => ({
  smtpHost: process.env.SMTP_HOST || '',
  smtpPort: process.env.SMTP_PORT ? Number(process.env.SMTP_PORT) : null,
  smtpSecure: process.env.SMTP_SECURE === 'true' || Number(process.env.SMTP_PORT) === 465,
  smtpUser: process.env.SMTP_USER || '',
  smtpPass: process.env.SMTP_PASS || '',
  smtpFromEmail: process.env.SMTP_FROM_EMAIL || process.env.SMTP_FROM || process.env.SMTP_USER || ''
});

const getStoredMailSettings = async () => {
  const stored = await MailSettings.findOne({ key: SETTINGS_KEY }).lean();
  if (!stored) {
    return null;
  }

  return stored;
};

const getResolvedMailSettings = async () => {
  const stored = await getStoredMailSettings();
  const env = getEnvMailSettings();

  // If no stored settings, use env vars
  if (!stored) {
    return {
      ...env,
      source: 'env',
      isActive: false,
      configured: !!(env.smtpHost && env.smtpPort && env.smtpUser && env.smtpPass),
      hasPassword: !!env.smtpPass
    };
  }

  // If stored settings exist but isActive is false, ignore stored and use env vars
  if (stored.isActive === false) {
    return {
      ...env,
      source: 'env',
      isActive: false,
      configured: !!(env.smtpHost && env.smtpPort && env.smtpUser && env.smtpPass),
      hasPassword: !!env.smtpPass
    };
  }

  // Use stored settings (isActive is true or undefined)
  const resolved = {
    smtpHost: stored.smtpHost || env.smtpHost,
    smtpPort: stored.smtpPort || env.smtpPort,
    smtpSecure: normalizeSecure(stored.smtpSecure, stored.smtpPort || env.smtpPort),
    smtpUser: stored.smtpUser || env.smtpUser,
    smtpPass: stored.smtpPass || env.smtpPass,
    smtpFromEmail: stored.smtpFromEmail || env.smtpFromEmail || stored.smtpUser || env.smtpUser,
    source: 'database',
    isActive: stored.isActive !== false
  };

  return {
    ...resolved,
    configured: !!(resolved.smtpHost && resolved.smtpPort && resolved.smtpUser && resolved.smtpPass),
    hasPassword: !!resolved.smtpPass,
    updatedAt: stored.updatedAt,
    createdAt: stored.createdAt
  };
};

const buildTransportConfig = (settings) => {
  if (!settings || !settings.smtpHost || !settings.smtpPort || !settings.smtpUser || !settings.smtpPass) {
    return null;
  }

  return {
    host: settings.smtpHost,
    port: Number(settings.smtpPort),
    secure: normalizeSecure(settings.smtpSecure, settings.smtpPort),
    auth: {
      user: settings.smtpUser,
      pass: settings.smtpPass
    }
  };
};

const normalizeRecipients = (value) => {
  const entries = Array.isArray(value) ? value : [value];
  return entries
    .filter((entry) => typeof entry === 'string')
    .flatMap((entry) => entry.split(','))
    .map((address) => address.trim())
    .filter(Boolean);
};

const getGmailApiSettings = () => ({
  clientId: process.env.GOOGLE_CLIENT_ID || '',
  clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
  refreshToken: process.env.GOOGLE_REFRESH_TOKEN || '',
  senderEmail: process.env.GOOGLE_SENDER_EMAIL || ''
});

const sendResendEmail = async (message) => {
  const apiKey = process.env.RESEND_API_KEY;
  const from = process.env.RESEND_FROM_EMAIL;
  if (!apiKey || !from) {
    throw new Error('Resend requires RESEND_API_KEY and RESEND_FROM_EMAIL in the server environment.');
  }

  const to = normalizeRecipients(message.to);
  if (to.length === 0) {
    throw new Error('At least one recipient is required to send an email.');
  }

  const cc = normalizeRecipients(message.cc);
  const bcc = normalizeRecipients(message.bcc);
  const payload = {
    from,
    to,
    subject: String(message.subject || ''),
    ...(message.text ? { text: String(message.text) } : {}),
    ...(message.html ? { html: String(message.html) } : {}),
    ...(cc.length > 0 ? { cc } : {}),
    ...(bcc.length > 0 ? { bcc } : {})
  };
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(30000)
  });
  const responseData = await response.json().catch(() => null);

  if (!response.ok) {
    const detail = typeof responseData?.message === 'string'
      ? responseData.message
      : 'The provider rejected the request.';
    throw new Error(`Resend API request failed (${response.status}): ${detail}`);
  }
  if (!responseData?.id) {
    throw new Error('Resend API did not return an email ID.');
  }

  return {
    messageId: responseData.id,
    accepted: to,
    rejected: [],
    response: `Resend accepted email ${responseData.id}`
  };
};

const safeHeaderValue = (value) => String(value || '').replace(/[\r\n]+/g, ' ').trim();

const encodeMimeHeader = (value) => {
  const safeValue = safeHeaderValue(value);
  return /[^\x20-\x7E]/.test(safeValue)
    ? `=?UTF-8?B?${Buffer.from(safeValue, 'utf8').toString('base64')}?=`
    : safeValue;
};

const encodeMimeBody = (value) => {
  const encoded = Buffer.from(String(value || ''), 'utf8').toString('base64');
  return encoded.match(/.{1,76}/g)?.join('\r\n') || '';
};

const encodeBase64Url = (value) => value
  .replace(/\+/g, '-')
  .replace(/\//g, '_')
  .replace(/=+$/g, '');

const createGmailRawMessage = (message, senderEmail) => {
  const to = normalizeRecipients(message.to);
  const cc = normalizeRecipients(message.cc);
  const bcc = normalizeRecipients(message.bcc);
  if (to.length + cc.length + bcc.length === 0) {
    throw new Error('At least one recipient is required to send an email.');
  }

  const text = message.text == null ? '' : String(message.text);
  const html = message.html == null ? '' : String(message.html);
  let contentType;
  let body;

  if (text && html) {
    const boundary = `barangayconnect_${crypto.randomBytes(12).toString('hex')}`;
    contentType = `multipart/alternative; boundary="${boundary}"`;
    body = [
      `--${boundary}\r\nContent-Type: text/plain; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${encodeMimeBody(text)}`,
      `--${boundary}\r\nContent-Type: text/html; charset="UTF-8"\r\nContent-Transfer-Encoding: base64\r\n\r\n${encodeMimeBody(html)}`,
      `--${boundary}--`
    ].join('\r\n');
  } else {
    contentType = `${html ? 'text/html' : 'text/plain'}; charset="UTF-8"`;
    body = `Content-Transfer-Encoding: base64\r\n\r\n${encodeMimeBody(html || text)}`;
  }

  const headers = [
    `From: ${safeHeaderValue(senderEmail)}`,
    ...(to.length > 0 ? [`To: ${to.map(safeHeaderValue).join(', ')}`] : []),
    ...(cc.length > 0 ? [`Cc: ${cc.map(safeHeaderValue).join(', ')}`] : []),
    ...(bcc.length > 0 ? [`Bcc: ${bcc.map(safeHeaderValue).join(', ')}`] : []),
    `Subject: ${encodeMimeHeader(message.subject)}`,
    'MIME-Version: 1.0',
    `Content-Type: ${contentType}`
  ];

  return encodeBase64Url(Buffer.from(`${headers.join('\r\n')}\r\n\r\n${body}`, 'utf8').toString('base64'));
};

const getProviderErrorDetail = (responseData, fallback) => (
  typeof responseData?.error_description === 'string'
    ? responseData.error_description
    : typeof responseData?.error?.message === 'string'
      ? responseData.error.message
      : typeof responseData?.error === 'string'
        ? responseData.error
        : typeof responseData?.message === 'string'
          ? responseData.message
          : fallback
);

const sendGmailApiEmail = async (message) => {
  const { clientId, clientSecret, refreshToken, senderEmail } = getGmailApiSettings();
  if (!clientId || !clientSecret || !refreshToken || !senderEmail) {
    throw new Error(
      'Gmail API requires GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REFRESH_TOKEN, and GOOGLE_SENDER_EMAIL in the server environment.'
    );
  }

  const tokenResponse = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token'
    }),
    signal: AbortSignal.timeout(15000)
  });
  const tokenData = await tokenResponse.json().catch(() => null);
  if (!tokenResponse.ok || typeof tokenData?.access_token !== 'string') {
    throw new Error(
      `Google OAuth token request failed (${tokenResponse.status}): ${getProviderErrorDetail(tokenData, 'Google did not issue an access token.')}`
    );
  }

  const gmailResponse = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${tokenData.access_token}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: createGmailRawMessage(message, senderEmail) }),
    signal: AbortSignal.timeout(30000)
  });
  const gmailData = await gmailResponse.json().catch(() => null);
  if (!gmailResponse.ok) {
    throw new Error(
      `Gmail API request failed (${gmailResponse.status}): ${getProviderErrorDetail(gmailData, 'Google rejected the email request.')}`
    );
  }
  if (!gmailData?.id) {
    throw new Error('Gmail API did not return a message ID.');
  }

  return {
    messageId: gmailData.id,
    accepted: [
      ...normalizeRecipients(message.to),
      ...normalizeRecipients(message.cc),
      ...normalizeRecipients(message.bcc)
    ],
    rejected: [],
    response: `Gmail API accepted email ${gmailData.id}`
  };
};

const getMailTransport = async () => {
  const provider = getMailProvider();
  if (provider === 'resend') {
    return { sendMail: sendResendEmail };
  }
  if (provider === 'gmail_api') {
    return { sendMail: sendGmailApiEmail };
  }
  if (provider !== 'smtp') {
    throw new Error(`Unsupported email provider: ${provider}`);
  }

  const settings = await getResolvedMailSettings();
  const config = buildTransportConfig(settings);

  if (!config) {
    return null;
  }

  return nodemailer.createTransport(config);
};

const getMailSettingsResponse = async () => {
  const provider = getMailProvider();
  if (provider === 'resend') {
    const hasApiKey = !!process.env.RESEND_API_KEY;
    const smtpFromEmail = process.env.RESEND_FROM_EMAIL || '';
    const configured = hasApiKey && !!smtpFromEmail;
    return {
      key: SETTINGS_KEY,
      provider,
      smtpHost: '',
      smtpPort: null,
      smtpSecure: false,
      smtpUser: '',
      smtpFromEmail,
      isActive: configured,
      configured,
      source: 'env',
      hasPassword: false,
      hasApiKey,
      updatedAt: null,
      createdAt: null
    };
  }
  if (provider === 'gmail_api') {
    const gmailSettings = getGmailApiSettings();
    const configured = !!(
      gmailSettings.clientId
      && gmailSettings.clientSecret
      && gmailSettings.refreshToken
      && gmailSettings.senderEmail
    );
    return {
      key: SETTINGS_KEY,
      provider,
      smtpHost: '',
      smtpPort: null,
      smtpSecure: false,
      smtpUser: '',
      smtpFromEmail: gmailSettings.senderEmail,
      isActive: configured,
      configured,
      source: 'env',
      hasPassword: false,
      hasApiKey: false,
      hasGoogleCredentials: configured,
      updatedAt: null,
      createdAt: null
    };
  }
  if (provider !== 'smtp') {
    throw new Error(`Unsupported email provider: ${provider}`);
  }

  const settings = await getResolvedMailSettings();

  return {
    key: SETTINGS_KEY,
    provider,
    smtpHost: settings.smtpHost || '',
    smtpPort: settings.smtpPort || null,
    smtpSecure: !!settings.smtpSecure,
    smtpUser: settings.smtpUser || '',
    smtpFromEmail: settings.smtpFromEmail || '',
    isActive: settings.isActive !== false,
    configured: !!settings.configured,
    source: settings.source,
    hasPassword: !!settings.hasPassword,
    hasApiKey: false,
    updatedAt: settings.updatedAt || null,
    createdAt: settings.createdAt || null
  };
};

const saveMailSettings = async ({ smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass, smtpFromEmail, isActive, updatedBy }) => {
  const existing = await MailSettings.findOne({ key: SETTINGS_KEY });

  const nextData = {
    key: SETTINGS_KEY,
    smtpHost: smtpHost.trim(),
    smtpPort: Number(smtpPort),
    smtpSecure: normalizeSecure(smtpSecure, smtpPort),
    smtpUser: smtpUser.trim(),
    smtpFromEmail: (smtpFromEmail || smtpUser).trim(),
    isActive: isActive !== false, // Default to true if not specified
    updatedBy: updatedBy || null
  };

  if (smtpPass) {
    nextData.smtpPass = smtpPass;
  } else if (existing?.smtpPass) {
    nextData.smtpPass = existing.smtpPass;
  } else {
    nextData.smtpPass = '';
  }

  const updated = await MailSettings.findOneAndUpdate(
    { key: SETTINGS_KEY },
    { $set: nextData },
    { upsert: true, new: true, setDefaultsOnInsert: true, runValidators: true }
  );

  return updated;
};

const testMailSettings = async ({ to }) => {
  const recipient = typeof to === 'string' ? to.trim() : '';
  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return { success: false, message: 'Enter a valid test recipient email address.' };
  }

  const settings = await getMailSettingsResponse();
  if (!settings.configured) {
    const providerName = {
      resend: 'Resend API',
      gmail_api: 'Gmail API',
      smtp: 'SMTP'
    }[settings.provider] || 'Mail provider';
    return { success: false, message: `${providerName} is not configured.` };
  }

  const transport = await getMailTransport();
  if (!transport) {
    return { success: false, message: `${settings.provider === 'smtp' ? 'SMTP' : 'Mail provider'} is not configured.` };
  }

  await transport.sendMail({
    from: settings.smtpFromEmail,
    to: recipient,
    subject: 'BarangayConnect email delivery test',
    text: 'This test confirms that BarangayConnect can send email using the active mail provider.'
  });

  return { success: true, message: `Test email sent successfully to ${recipient}.` };
};

module.exports = {
  getMailTransport,
  getMailSettingsResponse,
  saveMailSettings,
  testMailSettings
};