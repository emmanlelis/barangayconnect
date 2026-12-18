const express = require('express');
const jwt = require('jsonwebtoken');

jest.mock('../models/Admin', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  findById: jest.fn(),
  updateOne: jest.fn()
}));

jest.mock('../services/mailService', () => ({
  getMailTransport: jest.fn(),
  getMailSettingsResponse: jest.fn(),
  saveMailSettings: jest.fn(),
  testMailSettings: jest.fn()
}));

process.env.JWT_SECRET = 'admin-account-recovery-test-secret';
process.env.JWT_EXPIRE = '1h';

const Admin = require('../models/Admin');
const mailService = require('../services/mailService');
const { protectAdmin } = require('../middleware/auth');

const app = express();
app.use(express.json());
app.use('/api/auth', require('../routes/auth'));

const applyUpdate = (document, update) => {
  Object.assign(document, update.$set || {});
  for (const [field, amount] of Object.entries(update.$inc || {})) {
    document[field] = (document[field] || 0) + amount;
  }
  for (const field of Object.keys(update.$unset || {})) {
    delete document[field];
  }
};

describe('admin account recovery', () => {
  let server;
  let baseUrl;
  let admin;
  let sendMail;

  beforeAll(async () => {
    server = await new Promise((resolve) => {
      const instance = app.listen(0, () => resolve(instance));
    });
    baseUrl = `http://127.0.0.1:${server.address().port}/api/auth`;
  });

  afterAll(async () => {
    await new Promise((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });

  beforeEach(() => {
    jest.clearAllMocks();
    admin = {
      _id: 'admin-1',
      email: 'secretary@example.com',
      isActive: true,
      password: 'old-password-hash',
      authenticatorSecret: 'old-authenticator-secret',
      tokenVersion: 0,
      resetPasswordAttempts: 0,
      save: jest.fn().mockResolvedValue(undefined)
    };

    sendMail = jest.fn().mockResolvedValue({});
    mailService.getMailTransport.mockResolvedValue({ sendMail });
    mailService.getMailSettingsResponse.mockResolvedValue({
      smtpFromEmail: 'no-reply@example.com'
    });
    Admin.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(admin)
    });
    Admin.updateOne.mockImplementation(async (_filter, update) => {
      applyUpdate(admin, update);
      return { matchedCount: 1, modifiedCount: 1 };
    });
    Admin.findOneAndUpdate.mockImplementation((_filter, update) => {
      applyUpdate(admin, update);
      return { select: jest.fn().mockResolvedValue(admin) };
    });
  });

  test('emails a short-lived recovery code and resets both password and authenticator', async () => {
    const requestResponse = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'SECRETARY@example.com' })
    });

    expect(requestResponse.status).toBe(200);
    expect(await requestResponse.json()).toMatchObject({ success: true });
    expect(sendMail).toHaveBeenCalledWith(expect.objectContaining({
      to: 'secretary@example.com',
      subject: 'BarangayConnect Admin Account Recovery Code'
    }));

    const sentEmail = sendMail.mock.calls[0][0];
    const recoveryCode = sentEmail.text.match(/recovery code is: (\d{6})/)[1];
    expect(admin.resetPasswordToken).not.toBe(recoveryCode);
    expect(admin.resetPasswordExpire.getTime()).toBeGreaterThan(Date.now());

    const invalidCodeResponse = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: admin.email,
        otp: '000000',
        newPassword: 'new-safe-password',
        confirmPassword: 'new-safe-password'
      })
    });
    expect(invalidCodeResponse.status).toBe(400);
    expect(admin.resetPasswordAttempts).toBe(1);

    const resetResponse = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: admin.email,
        otp: recoveryCode,
        newPassword: 'new-safe-password',
        confirmPassword: 'new-safe-password'
      })
    });

    expect(resetResponse.status).toBe(200);
    expect(await resetResponse.json()).toMatchObject({ success: true });
    expect(admin.password).toBe('new-safe-password');
    expect(admin.authenticatorSecret).toBeNull();
    expect(admin.tokenVersion).toBe(1);
    expect(admin.resetPasswordToken).toBeUndefined();
    expect(admin.save).toHaveBeenCalledTimes(1);
  });

  test('does not disclose whether an admin email exists', async () => {
    Admin.findOne.mockReturnValue({
      select: jest.fn().mockResolvedValue(null)
    });

    const response = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'unknown@example.com' })
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ success: true });
    expect(sendMail).not.toHaveBeenCalled();
  });

  test('reports mail delivery failures and removes the unusable code', async () => {
    mailService.getMailTransport.mockResolvedValue(null);

    const response = await fetch(`${baseUrl}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: admin.email })
    });

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ success: false });
    expect(admin.resetPasswordToken).toBeUndefined();
  });

  test('expires codes and invalidates them after five incorrect attempts', async () => {
    admin.resetPasswordToken = 'a'.repeat(64);
    admin.resetPasswordExpire = new Date(Date.now() + 60_000);

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await fetch(`${baseUrl}/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identifier: admin.email,
          otp: '111111',
          newPassword: 'new-safe-password',
          confirmPassword: 'new-safe-password'
        })
      });
      expect(response.status).toBe(400);
    }

    expect(admin.resetPasswordToken).toBeUndefined();
    expect(admin.resetPasswordExpire).toBeUndefined();

    admin.resetPasswordToken = 'b'.repeat(64);
    admin.resetPasswordExpire = new Date(Date.now() - 1);
    admin.resetPasswordAttempts = 0;
    const expiredResponse = await fetch(`${baseUrl}/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: admin.email,
        otp: '111111',
        newPassword: 'new-safe-password',
        confirmPassword: 'new-safe-password'
      })
    });

    expect(expiredResponse.status).toBe(400);
    expect(admin.resetPasswordAttempts).toBe(0);
  });

  test('rejects admin sessions issued before recovery', async () => {
    Admin.findById.mockReturnValue({
      select: jest.fn().mockResolvedValue({
        _id: admin._id,
        isActive: true,
        isLocked: false,
        tokenVersion: 1
      })
    });
    const token = jwt.sign(
      { id: admin._id, isAdmin: true, tokenVersion: 0 },
      process.env.JWT_SECRET
    );
    const req = { headers: { authorization: `Bearer ${token}` } };
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };
    const next = jest.fn();

    await protectAdmin(req, res, next);

    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
      message: 'Your admin session has expired. Please sign in again.'
    }));
    expect(next).not.toHaveBeenCalled();
  });
});
