const express = require('express');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const { body, validationResult } = require('express-validator');
const { authenticator } = require('otplib');
const User = require('../models/User');
const Admin = require('../models/Admin');
const { protectUser, protectAdmin, optionalAuth } = require('../middleware/auth');
const {
  getMailTransport,
  getMailSettingsResponse,
  saveMailSettings,
  testMailSettings
} = require('../services/mailService');
const {
  createRegistrationOtp,
  verifyRegistrationOtp,
  normalizePhoneNumber
} = require('../services/registrationOtpService');

const router = express.Router();
const LOGIN_SETUP_EXPIRY_MS = 10 * 60 * 1000;
const LOGIN_SETUP_MAX_ATTEMPTS = 5;
const AUTHENTICATOR_ISSUER = 'BarangayConnect';
const PASSWORD_RECOVERY_CODE_EXPIRY_MS = 15 * 60 * 1000;
const PASSWORD_RECOVERY_MAX_ATTEMPTS = 5;
const pendingLoginSetups = new Map();
const passwordRecoveryRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 3,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many recovery requests. Please try again later.' }
});
const passwordRecoveryVerifyLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many recovery attempts. Please try again later.' }
});

// Generate JWT Token
const generateToken = (id, isAdmin = false, tokenVersion = 0) => {
  return jwt.sign({ id, isAdmin, ...(isAdmin ? { tokenVersion } : {}) }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE,
  });
};

const normalizeEmail = (value) => (value || '').trim().toLowerCase();

const cleanupExpiredLoginSetups = () => {
  const now = Date.now();
  for (const [verificationId, entry] of pendingLoginSetups.entries()) {
    if (entry.expiresAt <= now) {
      pendingLoginSetups.delete(verificationId);
    }
  }
};

const createPasswordResetCode = () => String(crypto.randomInt(100000, 1000000));

const hashResetCode = (code) => crypto
  .createHmac('sha256', process.env.JWT_SECRET)
  .update(String(code))
  .digest('hex');

const isResetCodeValid = (code, storedHash) => {
  if (typeof storedHash !== 'string' || !/^[a-f\d]{64}$/i.test(storedHash)) {
    return false;
  }

  const providedHash = Buffer.from(hashResetCode(code), 'hex');
  const expectedHash = Buffer.from(storedHash, 'hex');
  return crypto.timingSafeEqual(providedHash, expectedHash);
};

const sendPasswordResetEmail = async ({ to, code }) => {
  try {
    const transport = await getMailTransport();
    if (!transport) return false;

    const settings = await getMailSettingsResponse();
    await transport.sendMail({
      from: settings.smtpFromEmail || process.env.SMTP_FROM || process.env.SMTP_USER,
      to,
      subject: 'BarangayConnect Admin Account Recovery Code',
      text: `Your BarangayConnect admin account recovery code is: ${code}. It expires in 15 minutes. Using it will reset your password and remove the current authenticator setup; you will set up an authenticator again the next time you sign in. If you did not request this, ignore this message.`
    });

    return true;
  } catch (err) {
    console.error('sendPasswordResetEmail error:', err);
    return false;
  }
};

const normalizeResetIdentifier = (value) => {
  const trimmed = String(value || '').trim();
  if (!trimmed) {
    return '';
  }

  if (trimmed.includes('@')) {
    return normalizeEmail(trimmed);
  }

  return normalizePhoneNumber(trimmed);
};

const findAdminForReset = async (identifier) => {
  const normalizedIdentifier = normalizeResetIdentifier(identifier);
  if (!normalizedIdentifier) {
    return null;
  }

  if (!normalizedIdentifier.includes('@')) {
    return null;
  }

  return Admin.findOne({ email: normalizedIdentifier })
    .select('+resetPasswordToken +resetPasswordExpire +resetPasswordAttempts');
};

const buildLoginSetupLabel = (account, accountType = 'user') => {
  if (account.email) {
    return normalizeEmail(account.email);
  }
  if (account.phoneNumber) {
    return account.phoneNumber;
  }
  return `${accountType}-${account._id}`;
};

const createLoginSetup = (account, accountType = 'user') => {
  cleanupExpiredLoginSetups();

  const verificationId = crypto.randomUUID();
  const secret = authenticator.generateSecret();
  const accountLabel = buildLoginSetupLabel(account, accountType);
  const otpAuthUrl = authenticator.keyuri(accountLabel, AUTHENTICATOR_ISSUER, secret);

  pendingLoginSetups.set(verificationId, {
    accountId: String(account._id),
    accountType,
    secret,
    attempts: 0,
    expiresAt: Date.now() + LOGIN_SETUP_EXPIRY_MS
  });

  return {
    verificationId,
    setupKey: secret,
    otpAuthUrl,
    accountLabel,
    issuer: AUTHENTICATOR_ISSUER,
    expiresInSeconds: Math.floor(LOGIN_SETUP_EXPIRY_MS / 1000)
  };
};

const buildUserResponse = (user) => ({
  id: user._id,
  firstName: user.firstName,
  middleName: user.middleName,
  lastName: user.lastName,
  dateOfBirth: user.dateOfBirth,
  occupation: user.occupation,
  email: user.email,
  phoneNumber: user.phoneNumber,
  address: user.address,
  isVerified: user.isVerified,
  verificationStatus: user.verificationStatus,
  verificationNotes: user.verificationNotes,
  profilePicture: user.profilePicture,
  idDocumentUrl: user.idDocumentUrl
});

const buildAdminResponse = (admin) => ({
  id: admin._id,
  firstName: admin.firstName,
  lastName: admin.lastName,
  email: admin.email,
  position: admin.position,
  barangay: admin.barangay,
  permissions: admin.permissions,
  isSuperAdmin: admin.isSuperAdmin
});

const buildRegistrationUserPayload = (payload = {}) => ({
  firstName: payload.firstName,
  middleName: payload.middleName,
  lastName: payload.lastName,
  email: normalizeEmail(payload.email) || undefined,
  password: payload.password,
  phoneNumber: normalizePhoneNumber(payload.phoneNumber) || payload.phoneNumber,
  dateOfBirth: payload.dateOfBirth ? new Date(`${payload.dateOfBirth}T00:00:00.000Z`) : null,
  occupation: String(payload.occupation || '').trim(),
  authenticatorSecret: payload.authenticatorSecret || null,
  address: payload.address,
  profilePicture: payload.profilePicture || null,
  idDocumentUrl: payload.idDocumentUrl || null
});

const isExistingEmail = async (email) => {
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail) {
    return false;
  }

  const existingUser = await User.findOne({ email: normalizedEmail });
  return !!existingUser;
};

const createRegisteredUser = async (registrationPayload) => {
  const userPayload = buildRegistrationUserPayload(registrationPayload);

  const user = await User.create({
    ...userPayload,
    isVerified: false,
    verificationStatus: 'pending'
  });

  const token = generateToken(user._id);

  return {
    token,
    user: buildUserResponse(user)
  };
};

const registrationValidator = [
  body('firstName').notEmpty().withMessage('First name is required'),
  body('middleName').optional({ checkFalsy: true }).trim(),
  body('lastName').notEmpty().withMessage('Last name is required'),
  body('email').optional({ checkFalsy: true }).trim().isEmail().withMessage('Please provide a valid email'),
  body('password').optional({ checkFalsy: true }).isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('dateOfBirth').optional({ checkFalsy: true }).isISO8601({ strict: true }).withMessage('Date of birth must use YYYY-MM-DD format'),
  body('occupation').optional({ checkFalsy: true }).trim().isLength({ max: 100 }).withMessage('Occupation cannot exceed 100 characters'),
  body('phoneNumber').notEmpty().withMessage('Phone number is required'),
  body('address.barangay').notEmpty().withMessage('Barangay is required'),
  body('address.purok').notEmpty().withMessage('Purok is required')
];

// @desc    Register user
// @route   POST /api/auth/register
// @access  Public
router.post('/register', [
  ...registrationValidator,
  body('password').notEmpty().withMessage('Password is required').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('confirmPassword').notEmpty().withMessage('Password confirmation is required'),
  body('dateOfBirth').notEmpty().withMessage('Date of birth is required').isISO8601({ strict: true }).withMessage('Date of birth must use YYYY-MM-DD format'),
  body('idDocumentUrl').notEmpty().withMessage('A valid ID photo is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { email, password, confirmPassword } = req.body;
    if (password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match'
      });
    }

    const normalizedEmail = normalizeEmail(email);

    if (await isExistingEmail(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Email already registered. Please log in instead.'
      });
    }

    const { token, user } = await createRegisteredUser(req.body);

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        token,
        user
      }
    });
  } catch (error) {
    console.error('Registration error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during registration'
    });
  }
});

router.post('/register/resubmit', optionalAuth, [
  ...registrationValidator,
  body('dateOfBirth').notEmpty().withMessage('Date of birth is required').isISO8601({ strict: true }).withMessage('Date of birth must use YYYY-MM-DD format'),
  body('idDocumentUrl').notEmpty().withMessage('A valid ID photo is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { identifier, currentPassword, password, confirmPassword, email, phoneNumber } = req.body;
    if (password && confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({ success: false, message: 'Passwords do not match' });
    }

    let user;
    if (req.user) {
      user = await User.findById(req.user._id).select('+password +authenticatorSecret');
    } else {
      if (!identifier || !currentPassword) {
        return res.status(400).json({
          success: false,
          message: 'Login credentials are required to resubmit this application'
        });
      }

      const normalizedIdentifier = String(identifier).trim();
      const targetEmail = normalizeEmail(normalizedIdentifier);
      const targetPhone = normalizePhoneNumber(normalizedIdentifier);
      user = await User.findOne(
        normalizedIdentifier.includes('@')
          ? { email: targetEmail, isDeleted: { $ne: true } }
          : { phoneNumber: targetPhone || normalizedIdentifier, isDeleted: { $ne: true } }
      ).select('+password +authenticatorSecret');

      if (!user || !user.isActive || !user.password || !(await user.matchPassword(currentPassword))) {
        return res.status(401).json({ success: false, message: 'Invalid account credentials' });
      }
    }

    if (!user || !user.isActive || user.isDeleted || user.isVerified || user.verificationStatus !== 'rejected') {
      return res.status(409).json({
        success: false,
        message: 'Only denied applications can be resubmitted.'
      });
    }

    const normalizedEmail = normalizeEmail(email);
    if (normalizedEmail && await User.exists({ email: normalizedEmail, _id: { $ne: user._id } })) {
      return res.status(409).json({
        success: false,
        message: 'Email is already registered to another account.'
      });
    }

    const normalizedPhone = normalizePhoneNumber(phoneNumber) || phoneNumber;
    if (await User.exists({ phoneNumber: normalizedPhone, _id: { $ne: user._id } })) {
      return res.status(409).json({
        success: false,
        message: 'Phone number is already registered to another account.'
      });
    }

    const registrationPayload = buildRegistrationUserPayload(req.body);
    delete registrationPayload.password;
    Object.assign(user, registrationPayload, {
      isVerified: false,
      verificationStatus: 'pending',
      verificationNotes: '',
      hasUnresolvedDenial: true,
      verifiedAt: undefined,
      verifiedBy: undefined,
      authenticatorSecret: null
    });
    await user.save();

    res.json({
      success: true,
      message: 'Application resubmitted for admin verification',
      data: { user: buildUserResponse(user) }
    });
  } catch (error) {
    console.error('Registration resubmission error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while resubmitting application'
    });
  }
});

// @desc    Send registration authenticator setup details
// @route   POST /api/auth/register/send-otp
// @access  Public
router.post('/register/send-otp', [
  ...registrationValidator,
  body('confirmPassword').optional()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { password, confirmPassword, email } = req.body;
    if (!password) {
      return res.status(400).json({
        success: false,
        message: 'Password is required'
      });
    }

    if (confirmPassword !== undefined && password !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match'
      });
    }

    if (await isExistingEmail(email)) {
      return res.status(400).json({
        success: false,
        message: 'Email already registered. Please log in instead.'
      });
    }

    const {
      verificationId,
      expiresInSeconds,
      accountLabel,
      issuer,
      setupKey,
      otpAuthUrl
    } = await createRegistrationOtp(req.body);

    res.status(200).json({
      success: true,
      message: 'Authenticator setup created successfully',
      data: {
        verificationId,
        expiresInSeconds,
        accountLabel,
        issuer,
        setupKey,
        otpAuthUrl
      }
    });
  } catch (error) {
    console.error('Send registration OTP error:', error);
    res.status(500).json({
      success: false,
      message: error?.message || 'Failed to send verification code'
    });
  }
});

// @desc    Verify registration authenticator code and create account
// @route   POST /api/auth/register/verify-otp
// @access  Public
router.post('/register/verify-otp', [
  body('verificationId').notEmpty().withMessage('Verification ID is required'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('Verification code must be 6 digits')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { verificationId, otp } = req.body;
    const registrationPayload = verifyRegistrationOtp(verificationId, otp);

    if (await isExistingEmail(registrationPayload.email)) {
      return res.status(400).json({
        success: false,
        message: 'Email already registered. Please log in instead.'
      });
    }

    const { token, user } = await createRegisteredUser(registrationPayload);

    res.status(201).json({
      success: true,
      message: 'User registered successfully',
      data: {
        token,
        user
      }
    });
  } catch (error) {
    console.error('Verify registration OTP error:', error);
    const statusCode = error?.code === 'OTP_INVALID' || error?.code === 'OTP_NOT_FOUND' || error?.code === 'OTP_EXPIRED' ? 400 : 500;
    res.status(statusCode).json({
      success: false,
      message: error?.message || 'Failed to verify code'
    });
  }
});

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
router.post('/login', [
  body('identifier')
    .optional()
    .trim(),
  body('email')
    .optional()
    .trim(),
  body('password').optional()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    const verificationId = String(req.body.verificationId || '').trim();
    const loginIdentifier = String(req.body.identifier || req.body.email || '').trim();

    if (!verificationId && !loginIdentifier) {
      return res.status(400).json({
        success: false,
        message: 'Email or phone number is required'
      });
    }

    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { password, otp } = req.body;

    if (verificationId) {
      cleanupExpiredLoginSetups();

      const setupEntry = pendingLoginSetups.get(verificationId);
      if (!setupEntry || setupEntry.expiresAt <= Date.now()) {
        pendingLoginSetups.delete(verificationId);
        return res.status(400).json({
          success: false,
          message: 'Authenticator setup expired. Please sign in again.'
        });
      }

      const normalizedOtp = String(otp || '').trim();
      if (!/^\d{6}$/.test(normalizedOtp)) {
        return res.status(400).json({
          success: false,
          message: 'Please enter a valid 6-digit authenticator code'
        });
      }

      setupEntry.attempts += 1;
      if (!authenticator.check(normalizedOtp, setupEntry.secret)) {
        if (setupEntry.attempts >= LOGIN_SETUP_MAX_ATTEMPTS) {
          pendingLoginSetups.delete(verificationId);
          return res.status(400).json({
            success: false,
            message: 'Too many incorrect attempts. Please sign in again.'
          });
        }

        pendingLoginSetups.set(verificationId, setupEntry);
        return res.status(401).json({
          success: false,
          message: 'Invalid authenticator code'
        });
      }

      if (setupEntry.accountType === 'admin') {
        const admin = await Admin.findById(setupEntry.accountId).select('+authenticatorSecret +tokenVersion');
        if (!admin || !admin.isActive) {
          pendingLoginSetups.delete(verificationId);
          return res.status(401).json({
            success: false,
            message: 'Account is not available'
          });
        }

        if (!admin.authenticatorSecret) {
          admin.authenticatorSecret = setupEntry.secret;
        }

        await admin.resetLoginAttempts();
        await admin.save();
        pendingLoginSetups.delete(verificationId);

        const token = generateToken(admin._id, true, admin.tokenVersion || 0);
        return res.json({
          success: true,
          message: 'Admin login successful',
          data: {
            token,
            isAdmin: true,
            admin: buildAdminResponse(admin)
          }
        });
      }

      const user = await User.findById(setupEntry.accountId).select('+authenticatorSecret');
      if (!user || !user.isActive) {
        pendingLoginSetups.delete(verificationId);
        return res.status(401).json({
          success: false,
          message: 'Account is not available'
        });
      }

      if (!user.authenticatorSecret) {
        user.authenticatorSecret = setupEntry.secret;
      }

      user.lastLogin = new Date();
      await user.save();

      pendingLoginSetups.delete(verificationId);

      const token = generateToken(user._id);
      return res.json({
        success: true,
        message: 'User login successful',
        data: {
          token,
          isAdmin: false,
          user: buildUserResponse(user)
        }
      });
    }

    if (!password) {
      return res.status(400).json({
        success: false,
        message: 'Password is required'
      });
    }

    const normalizedEmail = normalizeEmail(loginIdentifier);
    const normalizedPhone = normalizePhoneNumber(loginIdentifier);
    const isEmailLogin = loginIdentifier.includes('@');

    // Check if it's an admin login
    const admin = isEmailLogin
      ? await Admin.findOne({ email: normalizedEmail }).select('+password +authenticatorSecret +tokenVersion')
      : null;
    if (admin) {
      if (admin.isLocked) {
        return res.status(423).json({
          success: false,
          message: 'Account is locked due to multiple failed login attempts. Try again later.'
        });
      }

      const isMatch = await admin.matchPassword(password);
      if (isMatch) {
        if (!admin.authenticatorSecret) {
          const setup = createLoginSetup(admin, 'admin');
          return res.status(200).json({
            success: false,
            message: 'Admin authenticator setup required',
            data: {
              requiresOtp: true,
              setupRequired: true,
              ...setup
            }
          });
        }

        const normalizedOtp = String(otp || '').trim();
        if (!/^\d{6}$/.test(normalizedOtp)) {
          return res.status(200).json({
            success: false,
            message: 'Authenticator code is required',
            data: {
              requiresOtp: true,
              setupRequired: false
            }
          });
        }

        const otpValid = authenticator.check(normalizedOtp, admin.authenticatorSecret);
        if (!otpValid) {
          return res.status(401).json({
            success: false,
            message: 'Invalid authenticator code',
            data: {
              requiresOtp: true,
              setupRequired: false
            }
          });
        }

        await admin.resetLoginAttempts();
        const token = generateToken(admin._id, true, admin.tokenVersion || 0);

        return res.json({
          success: true,
          message: 'Admin login successful',
          data: {
            token,
            isAdmin: true,
            admin: buildAdminResponse(admin)
          }
        });
      } else {
        await admin.incLoginAttempts();
        return res.status(401).json({
          success: false,
          message: 'Invalid email or password'
        });
      }
    }

    // Check if it's a user login
    const userQuery = isEmailLogin
      ? { email: normalizedEmail }
      : { phoneNumber: normalizedPhone || loginIdentifier };
    const user = await User.findOne(userQuery).select('+password +authenticatorSecret');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    if (!user.isActive) {
      return res.status(401).json({
        success: false,
        message: 'Account is deactivated'
      });
    }

    const isMatch = await user.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Invalid credentials'
      });
    }

    if (user.verificationStatus === 'rejected') {
      user.lastLogin = new Date();
      await user.save();

      const token = generateToken(user._id);
      return res.json({
        success: true,
        message: 'Application denied',
        data: {
          token,
          isAdmin: false,
          user: buildUserResponse(user),
          applicationDenied: true
        }
      });
    }

    if (user.verificationStatus !== 'verified' || user.isVerified !== true) {
      user.lastLogin = new Date();
      await user.save();

      const token = generateToken(user._id);
      return res.json({
        success: true,
        message: 'Login successful. Your account is awaiting verification.',
        data: {
          token,
          isAdmin: false,
          user: buildUserResponse(user)
        }
      });
    }

    if (!user.authenticatorSecret) {
      const setup = createLoginSetup(user);
      return res.status(200).json({
        success: false,
        message: 'Authenticator setup required',
        data: {
          requiresOtp: true,
          setupRequired: true,
          ...setup
        }
      });
    }

    if (user.authenticatorSecret) {
      const normalizedOtp = String(otp || '').trim();
      if (!/^\d{6}$/.test(normalizedOtp)) {
        return res.status(401).json({
          success: false,
          message: 'Authenticator code is required'
        });
      }

      const otpValid = authenticator.check(normalizedOtp, user.authenticatorSecret);
      if (!otpValid) {
        return res.status(401).json({
          success: false,
          message: 'Invalid authenticator code'
        });
      }
    }

    // Update last login
    user.lastLogin = new Date();
    await user.save();

    const token = generateToken(user._id);

    res.json({
      success: true,
      message: 'User login successful',
      data: {
        token,
        isAdmin: false,
        user: buildUserResponse(user)
      }
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error during login'
    });
  }
});

// @desc    Send an admin account recovery code
// @route   POST /api/auth/forgot-password
// @access  Public
router.post('/forgot-password', passwordRecoveryRequestLimiter, [
  body('identifier').trim().isEmail().withMessage('A valid admin email is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const genericResponse = {
      success: true,
      message: 'If an active admin account matches this email, a recovery code has been sent.'
    };
    const admin = await findAdminForReset(req.body.identifier);
    if (!admin || !admin.isActive) {
      return res.json(genericResponse);
    }

    const code = createPasswordResetCode();
    const codeHash = hashResetCode(code);
    const updated = await Admin.updateOne(
      { _id: admin._id },
      {
        $set: {
          resetPasswordToken: codeHash,
          resetPasswordExpire: new Date(Date.now() + PASSWORD_RECOVERY_CODE_EXPIRY_MS),
          resetPasswordAttempts: 0
        }
      }
    );
    if (updated.matchedCount !== 1) {
      return res.json(genericResponse);
    }

    const emailSent = await sendPasswordResetEmail({
      to: admin.email,
      code
    });
    if (!emailSent) {
      await Admin.updateOne(
        { _id: admin._id, resetPasswordToken: codeHash },
        {
          $unset: { resetPasswordToken: 1, resetPasswordExpire: 1 },
          $set: { resetPasswordAttempts: 0 }
        }
      );
      return res.status(503).json({
        success: false,
        message: 'Recovery email could not be sent. Please contact your system administrator.'
      });
    }

    return res.json(genericResponse);
  } catch (error) {
    console.error('Forgot password error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to start account recovery. Please try again later.'
    });
  }
});

// @desc    Reset admin password and authenticator using an email recovery code
// @route   POST /api/auth/reset-password
// @access  Public
router.post('/reset-password', passwordRecoveryVerifyLimiter, [
  body('identifier').trim().isEmail().withMessage('A valid admin email is required'),
  body('otp').matches(/^\d{6}$/).withMessage('Recovery code must be 6 digits'),
  body('newPassword').isLength({ min: 6 }).withMessage('New password must be at least 6 characters'),
  body('confirmPassword').notEmpty().withMessage('Confirm password is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { identifier, otp, newPassword, confirmPassword } = req.body;
    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match'
      });
    }

    const admin = await findAdminForReset(identifier);
    const now = new Date();
    if (
      !admin
      || !admin.isActive
      || !admin.resetPasswordToken
      || !admin.resetPasswordExpire
      || admin.resetPasswordExpire <= now
      || (admin.resetPasswordAttempts || 0) >= PASSWORD_RECOVERY_MAX_ATTEMPTS
    ) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired recovery code. Request a new code and try again.'
      });
    }

    const attemptLimitFilter = {
      $or: [
        { resetPasswordAttempts: { $lt: PASSWORD_RECOVERY_MAX_ATTEMPTS } },
        { resetPasswordAttempts: { $exists: false } }
      ]
    };

    if (!isResetCodeValid(String(otp || '').trim(), admin.resetPasswordToken)) {
      const attemptUpdate = await Admin.updateOne(
        {
          _id: admin._id,
          resetPasswordToken: admin.resetPasswordToken,
          resetPasswordExpire: { $gt: now },
          ...attemptLimitFilter
        },
        { $inc: { resetPasswordAttempts: 1 } }
      );
      if (attemptUpdate.modifiedCount === 1) {
        const nextAttemptCount = (admin.resetPasswordAttempts || 0) + 1;
        if (nextAttemptCount >= PASSWORD_RECOVERY_MAX_ATTEMPTS) {
          await Admin.updateOne(
            {
              _id: admin._id,
              resetPasswordToken: admin.resetPasswordToken,
              resetPasswordAttempts: { $gte: PASSWORD_RECOVERY_MAX_ATTEMPTS }
            },
            {
              $unset: { resetPasswordToken: 1, resetPasswordExpire: 1 },
              $set: { resetPasswordAttempts: 0 }
            }
          );
        }
      }

      return res.status(400).json({
        success: false,
        message: 'Invalid or expired recovery code. Request a new code and try again.'
      });
    }

    const adminToReset = await Admin.findOneAndUpdate(
      {
        _id: admin._id,
        resetPasswordToken: admin.resetPasswordToken,
        resetPasswordExpire: { $gt: now },
        ...attemptLimitFilter
      },
      {
        $unset: { resetPasswordToken: 1, resetPasswordExpire: 1 },
        $set: { resetPasswordAttempts: 0 }
      },
      { new: true }
    ).select('+password +authenticatorSecret +tokenVersion');
    if (!adminToReset || !adminToReset.isActive) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired recovery code. Request a new code and try again.'
      });
    }

    adminToReset.password = newPassword;
    adminToReset.authenticatorSecret = null;
    adminToReset.tokenVersion = (adminToReset.tokenVersion || 0) + 1;
    adminToReset.loginAttempts = 0;
    adminToReset.lockUntil = undefined;
    await adminToReset.save();

    pendingLoginSetups.forEach((setupEntry, verificationId) => {
      if (setupEntry.accountType === 'admin' && setupEntry.accountId === String(admin._id)) {
        pendingLoginSetups.delete(verificationId);
      }
    });

    return res.json({
      success: true,
      message: 'Password reset. Set up your authenticator again the next time you sign in.'
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to reset your account. Please try again later.'
    });
  }
});

// @desc    Get current user profile
// @route   GET /api/auth/me
// @access  Private
router.get('/me', protectUser, async (req, res) => {
  try {
    const user = await User.findById(req.user._id);
    
    res.json({
      success: true,
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          middleName: user.middleName,
          lastName: user.lastName,
          dateOfBirth: user.dateOfBirth,
          occupation: user.occupation,
          email: user.email,
          phoneNumber: user.phoneNumber,
          address: user.address,
          isVerified: user.isVerified,
          verificationStatus: user.verificationStatus,
          verificationNotes: user.verificationNotes,
          profilePicture: user.profilePicture,
          idDocumentUrl: user.idDocumentUrl,
          createdAt: user.createdAt,
          accountChanges: user.accountChanges || []
        }
      }
    });
  } catch (error) {
    console.error('Get profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
});

// @desc    Get current admin profile
// @route   GET /api/auth/admin/me
// @access  Private (Admin)
router.get('/admin/me', protectAdmin, async (req, res) => {
  try {
    const admin = await Admin.findById(req.admin._id);
    
    res.json({
      success: true,
      data: {
        admin: {
          id: admin._id,
          firstName: admin.firstName,
          lastName: admin.lastName,
          email: admin.email,
          phoneNumber: admin.phoneNumber,
          position: admin.position,
          barangay: admin.barangay,
          department: admin.department,
          permissions: admin.permissions,
          isSuperAdmin: admin.isSuperAdmin,
          profilePicture: admin.profilePicture,
          resolvedComplaints: admin.resolvedComplaints,
          averageResolutionTime: admin.averageResolutionTime
        }
      }
    });
  } catch (error) {
    console.error('Get admin profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
});

// @desc    Update the current admin's name and contact number
// @route   PUT /api/auth/admin/profile
// @access  Private (Admin)
router.put('/admin/profile', protectAdmin, [
  body('firstName').trim().notEmpty().withMessage('First name is required').isLength({ max: 50 }).withMessage('First name cannot exceed 50 characters'),
  body('lastName').trim().notEmpty().withMessage('Last name is required').isLength({ max: 50 }).withMessage('Last name cannot exceed 50 characters'),
  body('phoneNumber').trim().notEmpty().withMessage('Contact number is required').isLength({ max: 40 }).withMessage('Contact number cannot exceed 40 characters'),
  body('currentPassword').notEmpty().withMessage('Current password is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { firstName, lastName, phoneNumber, currentPassword } = req.body;
    const admin = await Admin.findById(req.admin._id).select('+password');
    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin not found'
      });
    }

    if (!(await admin.matchPassword(currentPassword))) {
      return res.status(400).json({
        success: false,
        message: 'Current password is incorrect'
      });
    }

    admin.firstName = firstName;
    admin.lastName = lastName;
    admin.phoneNumber = phoneNumber;
    await admin.save();

    res.json({
      success: true,
      message: 'Admin account details updated successfully',
      data: {
        admin: {
          id: admin._id,
          firstName: admin.firstName,
          lastName: admin.lastName,
          phoneNumber: admin.phoneNumber
        }
      }
    });
  } catch (error) {
    console.error('Update admin profile error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while updating admin account details'
    });
  }
});

// @desc    Change current admin password
// @route   PUT /api/auth/admin/change-password
// @access  Private (Admin)
router.put('/admin/change-password', protectAdmin, [
  body('currentPassword').notEmpty().withMessage('Current password is required'),
  body('newPassword').isLength({ min: 6 }).withMessage('New password must be at least 6 characters'),
  body('confirmPassword').notEmpty().withMessage('Confirm password is required'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('Authenticator code must be 6 digits')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { currentPassword, newPassword, confirmPassword, otp } = req.body;

    if (newPassword !== confirmPassword) {
      return res.status(400).json({
        success: false,
        message: 'New password and confirm password do not match'
      });
    }

    const admin = await Admin.findById(req.admin._id).select('+password +authenticatorSecret');

    if (!admin) {
      return res.status(404).json({
        success: false,
        message: 'Admin not found'
      });
    }

    const isMatch = await admin.matchPassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Current password is incorrect'
      });
    }

    if (!admin.authenticatorSecret) {
      return res.status(400).json({
        success: false,
        message: 'Authenticator is not set up for this admin account'
      });
    }

    const otpValid = authenticator.check(String(otp || '').trim(), admin.authenticatorSecret);
    if (!otpValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid authenticator code'
      });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        message: 'New password must be different from current password'
      });
    }

    admin.password = newPassword;
    await admin.save();

    res.json({
      success: true,
      message: 'Admin password changed successfully'
    });
  } catch (error) {
    console.error('Change admin password error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while changing admin password'
    });
  }
});

// @desc    Logout user
// @route   POST /api/auth/logout
// @access  Private
router.post('/logout', (req, res) => {
  res.json({
    success: true,
    message: 'Logged out successfully'
  });
});

module.exports = router;
