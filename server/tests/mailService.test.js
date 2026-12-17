jest.mock('../models/MailSettings', () => ({
  findOne: jest.fn()
}));

const MailSettings = require('../models/MailSettings');
const {
  getMailSettingsResponse,
  getMailTransport,
  testMailSettings
} = require('../services/mailService');

const envKeys = [
  'EMAIL_PROVIDER',
  'RESEND_API_KEY',
  'RESEND_FROM_EMAIL',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_REFRESH_TOKEN',
  'GOOGLE_SENDER_EMAIL'
];
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
const originalFetch = global.fetch;

const decodeBase64Url = (value) => {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Buffer.from(base64 + '='.repeat((4 - base64.length % 4) % 4), 'base64').toString('utf8');
};

describe('Resend mail provider', () => {
  beforeEach(() => {
    process.env.EMAIL_PROVIDER = 'resend';
    process.env.RESEND_API_KEY = 'test-resend-key';
    process.env.RESEND_FROM_EMAIL = 'BarangayConnect <no-reply@example.com>';
    global.fetch = jest.fn();
  });

  afterEach(() => {
    envKeys.forEach((key) => {
      if (originalEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = originalEnv[key];
      }
    });
    global.fetch = originalFetch;
    jest.clearAllMocks();
  });

  test('sends recipients and blind copies through the Resend HTTPS API', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({ id: 'email-123' })
    });

    const transport = await getMailTransport();
    const result = await transport.sendMail({
      from: 'ignored@example.com',
      to: 'complainant@example.com, respondent@example.com',
      bcc: ['archive@example.com'],
      subject: 'Case notice',
      text: 'Plain text',
      html: '<p>Case notice</p>'
    });

    const [url, options] = global.fetch.mock.calls[0];
    expect(url).toBe('https://api.resend.com/emails');
    expect(options.headers.Authorization).toBe('Bearer test-resend-key');
    expect(JSON.parse(options.body)).toEqual({
      from: 'BarangayConnect <no-reply@example.com>',
      to: ['complainant@example.com', 'respondent@example.com'],
      bcc: ['archive@example.com'],
      subject: 'Case notice',
      text: 'Plain text',
      html: '<p>Case notice</p>'
    });
    expect(result).toMatchObject({
      messageId: 'email-123',
      accepted: ['complainant@example.com', 'respondent@example.com'],
      rejected: []
    });
  });

  describe('Gmail API mail provider', () => {
    beforeEach(() => {
      process.env.EMAIL_PROVIDER = 'gmail_api';
      process.env.GOOGLE_CLIENT_ID = 'test-client-id';
      process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
      process.env.GOOGLE_REFRESH_TOKEN = 'test-refresh-token';
      process.env.GOOGLE_SENDER_EMAIL = 'notifications@example.com';
      global.fetch = jest.fn();
    });

    afterEach(() => {
      envKeys.forEach((key) => {
        if (originalEnv[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = originalEnv[key];
        }
      });
      global.fetch = originalFetch;
      jest.clearAllMocks();
    });

    test('refreshes OAuth credentials and sends a MIME email through the Gmail API', async () => {
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ access_token: 'test-access-token' })
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ id: 'gmail-message-123' })
        });

      const transport = await getMailTransport();
      const result = await transport.sendMail({
        from: 'ignored@example.com',
        to: 'recipient@example.com',
        bcc: ['archive@example.com'],
        subject: 'Case notice ✓',
        text: 'Plain text body',
        html: '<p>HTML body</p>'
      });

      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(global.fetch.mock.calls[0][0]).toBe('https://oauth2.googleapis.com/token');
      expect(new URLSearchParams(global.fetch.mock.calls[0][1].body).get('refresh_token'))
        .toBe('test-refresh-token');
      expect(global.fetch.mock.calls[1][0]).toBe(
        'https://gmail.googleapis.com/gmail/v1/users/me/messages/send'
      );
      expect(global.fetch.mock.calls[1][1].headers.Authorization).toBe('Bearer test-access-token');

      const rawEmail = decodeBase64Url(JSON.parse(global.fetch.mock.calls[1][1].body).raw);
      expect(rawEmail).toContain('From: notifications@example.com');
      expect(rawEmail).toContain('To: recipient@example.com');
      expect(rawEmail).toContain('Bcc: archive@example.com');
      expect(rawEmail).toContain(Buffer.from('Plain text body').toString('base64'));
      expect(rawEmail).toContain(Buffer.from('<p>HTML body</p>').toString('base64'));
      expect(result).toMatchObject({
        messageId: 'gmail-message-123',
        accepted: ['recipient@example.com', 'archive@example.com'],
        rejected: []
      });
    });

    test('reports OAuth failures without exposing the refresh token', async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 400,
        json: jest.fn().mockResolvedValue({
          error: 'invalid_grant',
          error_description: 'The refresh token is invalid.'
        })
      });

      const transport = await getMailTransport();

      await expect(transport.sendMail({
        to: 'recipient@example.com',
        subject: 'Case notice',
        text: 'Plain text'
      })).rejects.toThrow('Google OAuth token request failed (400): The refresh token is invalid.');
    });

    test('reports Gmail API readiness without exposing OAuth credentials', async () => {
      const settings = await getMailSettingsResponse();

      expect(settings).toMatchObject({
        provider: 'gmail_api',
        configured: true,
        source: 'env',
        smtpFromEmail: 'notifications@example.com',
        hasGoogleCredentials: true
      });
      expect(settings).not.toHaveProperty('refreshToken');
      expect(settings).not.toHaveProperty('clientSecret');
      expect(MailSettings.findOne).not.toHaveBeenCalled();
    });

    test('sends the test message only to the supplied Gmail API recipient', async () => {
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ access_token: 'test-access-token' })
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          json: jest.fn().mockResolvedValue({ id: 'gmail-test-message-123' })
        });

      const result = await testMailSettings({ to: 'owner@example.com' });
      const rawEmail = decodeBase64Url(JSON.parse(global.fetch.mock.calls[1][1].body).raw);

      expect(result.success).toBe(true);
      expect(rawEmail).toContain('To: owner@example.com');
    });
  });

  test('reports provider errors without hiding them', async () => {
    global.fetch.mockResolvedValue({
      ok: false,
      status: 403,
      json: jest.fn().mockResolvedValue({ message: 'Sender domain is not verified' })
    });

    const transport = await getMailTransport();

    await expect(transport.sendMail({
      to: 'test@example.com',
      subject: 'Case notice',
      text: 'Plain text'
    })).rejects.toThrow('Resend API request failed (403): Sender domain is not verified');
  });

  test('reports Resend readiness without exposing its API key', async () => {
    const settings = await getMailSettingsResponse();

    expect(settings).toMatchObject({
      provider: 'resend',
      configured: true,
      source: 'env',
      smtpFromEmail: 'BarangayConnect <no-reply@example.com>',
      hasApiKey: true
    });
    expect(settings).not.toHaveProperty('apiKey');
    expect(settings).not.toHaveProperty('smtpPass');
    expect(MailSettings.findOne).not.toHaveBeenCalled();
  });

  test('sends a settings test email only to the supplied recipient', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: jest.fn().mockResolvedValue({ id: 'test-email-123' })
    });

    const result = await testMailSettings({ to: 'owner@example.com' });

    expect(result.success).toBe(true);
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).to).toEqual(['owner@example.com']);
  });
});
