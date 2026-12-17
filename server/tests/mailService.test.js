jest.mock('../models/MailSettings', () => ({
  findOne: jest.fn()
}));

const MailSettings = require('../models/MailSettings');
const {
  getMailSettingsResponse,
  getMailTransport,
  testMailSettings
} = require('../services/mailService');

const envKeys = ['EMAIL_PROVIDER', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL'];
const originalEnv = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
const originalFetch = global.fetch;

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
