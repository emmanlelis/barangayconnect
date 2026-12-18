const express = require('express');
const { body, query, validationResult } = require('express-validator');
const { authenticator } = require('otplib');
const Complaint = require('../models/Complaint');
const Admin = require('../models/Admin');
const User = require('../models/User');
const Blotter = require('../models/Blotter');
const Notification = require('../models/Notification');
const { protectAdmin, authorize } = require('../middleware/auth');
const { getMailTransport, getMailSettingsResponse, saveMailSettings, testMailSettings } = require('../services/mailService');
const cloudinary = require('cloudinary').v2;
const {
  createNotification,
  createNotifications,
  getAccountUpdateNotification,
  getReceivedNotification,
  getStatusNotification,
  resolveBlotterRecipients
} = require('../services/notificationService');
const { syncMediationAlerts } = require('../services/mediationAlertService');
const { buildAccountChangeLog } = require('../utils/accountChange');
const {
  MEDIATION_TIME_SLOTS,
  findBookedMediationSlot,
  normalizeMediationDate
} = require('../utils/mediationSchedule');
const {
  resolveManualDefendantEntry,
  validateManualDefendant
} = require('../utils/manualDefendant');
const { normalizeBlotterAttachments } = require('../utils/blotterAttachments');
const {
  createMonthlyBlotterReport,
  getMonthlyReportDateRange
} = require('../utils/monthlyBlotterReport');

const router = express.Router();

const normalizeEmail = (value) => (value || '').trim().toLowerCase();
const escapeRegex = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const notDeletedUserFilter = {
  $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
};
const unresolvedDenialFilter = {
  $or: [
    { hasUnresolvedDenial: true },
    { verificationStatus: 'rejected' }
  ]
};
const nonDeniedUserFilter = {
  $and: [
    notDeletedUserFilter,
    { $nor: unresolvedDenialFilter.$or }
  ]
};
const manualBlotterSubcategories = {
  'Civil & Financial Disputes (Subject to KP Mediation)': [
    'Collection of Sum of Money / Unpaid Debt',
    'Breach of Contract / Agreement',
    'Land / Boundary Dispute',
    'Ejectment / Landlord-Tenant Dispute',
    'Damage to Property (Unintentional / Civil)'
  ],
  'Minor Criminal Offenses (Subject to KP Mediation — Penalties ≤ 1 Year or Fine ≤ ₱5,000)': [
    'Slight Physical Injuries',
    'Oral Defamation (Slander) / Intriguing Against Honor',
    'Slander by Deed',
    'Grave / Light Threats',
    'Unjust Vexation / Light Coercion',
    'Trespassing (Simple / Qualified without violence)',
    'Malicious Mischief',
    'Theft / Estafa (Minor Value)'
  ],
  'Community, Public Order & Administrative Reports (Usually "For Record Only" or Ordinance Enforcement)': [
    'Noise Disturbance / Public Nuisance',
    'Alarm and Scandal',
    'Stray Animals / Pet-Related Complaints',
    'Road / Sidewalk Obstruction',
    'Curfew Violation',
    'Vehicular / Traffic Accident',
    'Lost and Found / Missing Items or IDs',
    'Natural Calamity / Fire / Hazard Incident'
  ],
  'Special Cases & Major Offenses (Strictly NOT for KP Mediation — Immediate Referral Required)': [
    'VAWC (Violence Against Women and Their Children - RA 9262)',
    'Child Abuse / CICL (Children in Conflict with the Law - RA 7610 / RA 9344)',
    'Serious / Less Serious Physical Injuries',
    'Robbery / Carnapping / Major Theft',
    'Illegal Drugs / Gambling',
    'Missing Person'
  ]
};
const hasBlotterRecord = (userId) => Blotter.exists({
  $or: [{ complainantUser: userId }, { defendantUser: userId }]
});

// All admin routes require admin authentication
router.use(protectAdmin);

router.get('/notifications', async (req, res) => {
  try {
    await syncMediationAlerts();

    const notifications = await Notification.find({ recipient: req.admin._id })
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();

    res.json({
      success: true,
      data: notifications.map((notification) => ({
        ...notification,
        read: notification.isRead
      }))
    });
  } catch (error) {
    console.error('Get admin notifications error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to load notifications',
      error: error.message
    });
  }
});

router.put('/notifications/:id/read', async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipient: req.admin._id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    ).lean();

    if (!notification) {
      return res.status(404).json({
        success: false,
        message: 'Notification not found'
      });
    }

    res.json({
      success: true,
      data: {
        ...notification,
        read: true
      }
    });
  } catch (error) {
    console.error('Mark admin notification read error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to mark notification as read',
      error: error.message
    });
  }
});

router.delete('/notifications', async (req, res) => {
  try {
    await Notification.deleteMany({ recipient: req.admin._id });

    res.json({
      success: true,
      message: 'Notifications cleared'
    });
  } catch (error) {
    console.error('Clear admin notifications error:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to clear notifications',
      error: error.message
    });
  }
});

// @desc    Get dashboard statistics
// @route   GET /api/admin/dashboard
// @access  Private (Admin)
router.get('/dashboard', authorize('view_reports', 'admin_panel'), async (req, res) => {
  try {
    // Keep dashboard counters consistent with /api/blotters listing.
    const activeBlotterFilter = { isDeleted: false };

    // Get blotter statistics by status
    const totalComplaints = await Blotter.countDocuments(activeBlotterFilter);
    const newAppBlotters = await Blotter.countDocuments({
      ...activeBlotterFilter,
      status: 'new',
      isAnonymous: { $ne: true }
    });
    const ongoingBlotters = await Blotter.countDocuments({
      ...activeBlotterFilter,
      status: { $in: ['ongoing', 'ongoing-no-mediation', 'ongoing-2nd', 'ongoing-3rd'] }
    });
    const newOngoingBlotters = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'ongoing' });
    const ongoingNoMediation = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'ongoing-no-mediation' });
    const ongoing2ndMediation = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'ongoing-2nd' });
    const ongoing3rdMediation = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'ongoing-3rd' });
    const noShowBlotters = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'no-show' });
    const resolvedBlotters = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'resolved' });
    const certificateAction = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'certificate-action' });
    const luponBlotters = await Blotter.countDocuments({ ...activeBlotterFilter, status: 'lupon' });

    // Debug logging
    console.log('Dashboard Statistics:', {
      totalComplaints,
      newAppBlotters,
      ongoingBlotters,
      newOngoingBlotters,
      ongoingNoMediation,
      ongoing2ndMediation,
      ongoing3rdMediation,
      noShowBlotters,
      resolvedBlotters,
      certificateAction,
      luponBlotters
    });

    // Get recent blotters
    const recentComplaints = await Blotter.find(activeBlotterFilter)
      .populate('createdBy', 'firstName lastName')
      .populate('complainantUser', 'firstName lastName isVerified verificationStatus')
      .populate('defendantUser', 'firstName lastName isVerified verificationStatus')
      .sort({ createdAt: -1 })
      .limit(10)
      .select('caseNumber complainant respondent complainantUser defendantUser isAnonymous status createdAt createdBy');

    // Get blotters by status for charts
    const blottersByStatus = await Blotter.aggregate([
      {
        $match: activeBlotterFilter
      },
      {
        $group: {
          _id: '$status',
          count: { $sum: 1 }
        }
      },
      {
        $sort: { count: -1 }
      }
    ]);

    // Get monthly blotter trends (last 6 months)
    const monthlyTrends = await Blotter.aggregate([
      {
        $match: {
          ...activeBlotterFilter,
          createdAt: {
            $gte: new Date(Date.now() - 6 * 30 * 24 * 60 * 60 * 1000) // Last 6 months
          }
        }
      },
      {
        $group: {
          _id: {
            year: { $year: '$createdAt' },
            month: { $month: '$createdAt' }
          },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { '_id.year': 1, '_id.month': 1 }
      }
    ]);

    // Get average resolution time for blotters
    const avgResolutionTime = await Blotter.aggregate([
      {
        $match: {
          ...activeBlotterFilter,
          status: 'resolved',
          resolvedAt: { $exists: true }
        }
      },
      {
        $project: {
          resolutionTime: {
            $divide: [
              { $subtract: ['$resolvedAt', '$createdAt'] },
              1000 * 60 * 60 * 24 // Convert to days
            ]
          }
        }
      },
      {
        $group: {
          _id: null,
          avgDays: { $avg: '$resolutionTime' }
        }
      }
    ]);

    res.json({
      success: true,
      data: {
        statistics: {
          totalComplaints,
          newAppBlotters,
          ongoingBlotters,
          newOngoingBlotters,
          ongoingNoMediation,
          ongoing2ndMediation,
          ongoing3rdMediation,
          noShowBlotters,
          resolvedBlotters,
          certificateAction,
          luponBlotters,
          avgResolutionTime: avgResolutionTime.length > 0 ? avgResolutionTime[0].avgDays : 0
        },
        complaintsByCategory: blottersByStatus,
        complaintsByPriority: [],
        recentComplaints,
        monthlyTrends
      }
    });
  } catch (error) {
    console.error('Dashboard error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching dashboard data'
    });
  }
});

// @desc    Get a monthly blotter report for PNP/DILG submission
// @route   GET /api/admin/reports/monthly-blotters
// @access  Private (Admin)
router.get('/reports/monthly-blotters', [
  query('month').isInt({ min: 1, max: 12 }).withMessage('Month must be between 1 and 12'),
  query('year').isInt({ min: 1900, max: 2100 }).withMessage('Year must be between 1900 and 2100')
], authorize('view_reports', 'admin_panel'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: errors.array()[0].msg
      });
    }

    const month = Number(req.query.month);
    const year = Number(req.query.year);
    const { start, end } = getMonthlyReportDateRange(year, month);
    const blotters = await Blotter.find({
      isDeleted: { $ne: true },
      createdAt: { $gte: start, $lt: end }
    })
      .select('caseNumber createdAt incidentDate category subCategory complainant isAnonymous complainantUser sourceComplaint respondent respondentName respondentAddress respondentContactNumber respondentEmail defendantUser description location status resolution notes notesHistory activityHistory generatedDocuments.body')
      .populate('complainantUser', 'firstName middleName lastName email phoneNumber address')
      .populate('defendantUser', 'firstName middleName lastName email phoneNumber address')
      .populate({
        path: 'sourceComplaint',
        select: 'user description incidentDate location category subCategory isAnonymous respondentName respondentAddress respondentContactNumber respondentEmail',
        populate: {
          path: 'user',
          select: 'firstName middleName lastName email phoneNumber address'
        }
      })
      .sort({ createdAt: 1, caseNumber: 1 });

    res.json({
      success: true,
      data: createMonthlyBlotterReport(blotters, { month, year })
    });
  } catch (error) {
    console.error('Get monthly blotter report error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while generating monthly blotter report'
    });
  }
});

// @desc    Get all complaints with filtering and pagination
// @route   GET /api/admin/complaints
// @access  Private (Admin)
router.get('/complaints', authorize('view_complaints'), async (req, res) => {
  try {
    const {
      status,
      category,
      priority,
      assignedTo,
      isAnonymous,
      page = 1,
      limit = 20,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc'
    } = req.query;

    // Build filter
    const filter = {};
    
    if (status) filter.status = status;
    if (category) filter.category = category;
    if (priority) filter.priority = priority;
    if (assignedTo) filter.assignedTo = assignedTo;
    if (isAnonymous !== undefined) filter.isAnonymous = isAnonymous === 'true';

    // Search functionality
    if (search) {
      filter.$or = [
        { title: { $regex: search, $options: 'i' } },
        { description: { $regex: search, $options: 'i' } },
        { location: { $regex: search, $options: 'i' } }
      ];
    }

    // Build sort
    const sort = {};
    sort[sortBy] = sortOrder === 'desc' ? -1 : 1;

    const skip = (page - 1) * limit;

    const complaints = await Complaint.find(filter)
      .populate('user', 'firstName lastName email phoneNumber isVerified verificationStatus')
      .populate('assignedTo', 'firstName lastName position')
      .sort(sort)
      .skip(skip)
      .limit(parseInt(limit));

    const total = await Complaint.countDocuments(filter);

    res.json({
      success: true,
      data: {
        complaints,
        pagination: {
          current: parseInt(page),
          total: Math.ceil(total / limit),
          count: total,
          hasNext: page * limit < total,
          hasPrev: page > 1
        }
      }
    });
  } catch (error) {
    console.error('Get complaints error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching complaints'
    });
  }
});

// @desc    Get complaints requiring mediation
// @route   GET /api/admin/complaints/mediation
// @access  Private (Admin)
router.get('/complaints/mediation', authorize('view_complaints'), async (req, res) => {
  try {
    const complaints = await Complaint.find()
      .populate('user', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .populate('defendant', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: complaints || []
    });
  } catch (error) {
    console.error('Get mediation complaints error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching mediation complaints'
    });
  }
});

// @desc    Attach defendant to complaint
// @route   PUT /api/admin/complaints/:id/defendant
// @access  Private (Admin)
router.put('/complaints/:id/defendant', [
  body('defendantId').notEmpty().withMessage('Defendant ID is required')
], authorize('manage_complaints'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { defendantId } = req.body;
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: 'Complaint not found'
      });
    }

    // Verify defendant exists
    const defendant = await User.findById(defendantId);
    if (!defendant) {
      return res.status(404).json({
        success: false,
        message: 'Defendant not found'
      });
    }

    complaint.defendant = defendantId;
    complaint.requiresMediation = true;
    complaint.mediationStatus = 'pending';
    await complaint.save();

    const linkedBlotter = await Blotter.findOne({
      isDeleted: false,
      sourceComplaint: complaint._id
    });

    if (linkedBlotter) {
      linkedBlotter.defendantUser = defendantId;
      const defendantFullName = `${defendant.firstName || ''} ${defendant.lastName || ''}`.trim();
      if (defendantFullName) {
        linkedBlotter.respondent = defendantFullName;
      }
      await linkedBlotter.save();

      await createNotification({
        recipient: defendantId,
        ...getReceivedNotification(linkedBlotter)
      });
    }

    // Populate after saving
    const updatedComplaint = await Complaint.findById(req.params.id)
      .populate('user', 'firstName lastName email isVerified verificationStatus')
      .populate('defendant', 'firstName lastName email isVerified verificationStatus');

    res.json({
      success: true,
      message: 'Defendant attached successfully',
      data: updatedComplaint
    });
  } catch (error) {
    console.error('Attach defendant error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while attaching defendant'
    });
  }
});

// @desc    Schedule mediation
// @route   PUT /api/admin/complaints/:id/mediation
// @access  Private (Admin)
router.put('/complaints/:id/mediation', [
  body('mediationDate').notEmpty().withMessage('Mediation date is required'),
  body('notes').optional()
], authorize('manage_complaints'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { mediationDate, notes } = req.body;
    const complaint = await Complaint.findById(req.params.id);

    if (!complaint) {
      return res.status(404).json({
        success: false,
        message: 'Complaint not found'
      });
    }

    complaint.mediationDate = new Date(mediationDate);
    complaint.mediationStatus = 'scheduled';

    if (notes) {
      complaint.mediationNotes.push({
        note: notes,
        addedBy: req.admin._id,
        addedAt: new Date()
      });
    }

    await complaint.save();

    res.json({
      success: true,
      message: 'Mediation scheduled successfully',
      data: complaint
    });
  } catch (error) {
    console.error('Schedule mediation error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while scheduling mediation'
    });
  }
});

// @desc    Create new user (Admin creates)
// @route   POST /api/admin/users
// @access  Private (Admin)
router.post('/users', [
  body('firstName').notEmpty().withMessage('First name is required'),
  body('lastName').notEmpty().withMessage('Last name is required'),
  body('phoneNumber').notEmpty().withMessage('Phone number is required'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('dateOfBirth').optional({ checkFalsy: true }).isISO8601({ strict: true }).withMessage('Date of birth must use YYYY-MM-DD format').bail().custom((value) => value <= new Date().toISOString().slice(0, 10)).withMessage('Date of birth cannot be in the future'),
  body('occupation').optional({ checkFalsy: true }).trim().isLength({ max: 100 }).withMessage('Occupation cannot exceed 100 characters'),
  body('idDocumentUrl').notEmpty().withMessage('A valid ID attachment is required'),
  body('address.barangay').notEmpty().withMessage('Barangay is required'),
  body('address.city').notEmpty().withMessage('City is required'),
  body('address.province').notEmpty().withMessage('Province is required'),
  body('address.purok').notEmpty().withMessage('Purok is required'),
], authorize('manage_users'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { firstName, middleName, lastName, dateOfBirth, occupation, email, password, phoneNumber, address, profilePicture, idDocumentUrl } = req.body;

    // Check if email already exists (if provided)
    if (email) {
      const existingUser = await User.findOne({ email });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'User with this email already exists'
        });
      }
    }

    // Create user
    const user = await User.create({
      firstName,
      middleName,
      lastName,
      dateOfBirth: dateOfBirth ? new Date(`${dateOfBirth}T00:00:00`) : null,
      occupation: String(occupation || '').trim(),
      email,
      password,
      phoneNumber,
      address,
      profilePicture: profilePicture || null,
      idDocumentUrl,
      isVerified: true, // Admin created users are pre-verified
      verificationStatus: 'verified',
      verifiedAt: new Date(),
      verifiedBy: req.admin._id,
      isActive: true
    });

    res.status(201).json({
      success: true,
      message: 'User created successfully',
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
          profilePicture: user.profilePicture,
          idDocumentUrl: user.idDocumentUrl,
          isVerified: user.isVerified,
          verificationStatus: user.verificationStatus,
          isActive: user.isActive
        }
      }
    });
  } catch (error) {
    console.error('Create user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while creating user',
      error: error.message
    });
  }
});

// @desc    Get all users
// @route   GET /api/admin/users
// @access  Private (Admin)
router.get('/users', authorize('manage_users'), async (req, res) => {
  try {
    const { page = 1, limit = 20, search, firstName, lastName, phoneNumber, email, isActive, filterType = 'active' } = req.query;
    const pageNumber = Math.max(parseInt(page, 10) || 1, 1);
    const limitNumber = Math.max(parseInt(limit, 10) || 20, 1);
    const normalizedSearch = typeof search === 'string' ? search.trim() : '';
    const normalizedSearchEmail = normalizeEmail(normalizedSearch);

    const andFilters = [];

    if (filterType === 'recently-deleted') {
      andFilters.push({ isDeleted: true });
    } else if (filterType === 'denied') {
      andFilters.push(notDeletedUserFilter, unresolvedDenialFilter);
    } else if (filterType === 'verification') {
      andFilters.push(notDeletedUserFilter);
    } else {
      andFilters.push(nonDeniedUserFilter);
    }

    if (req.query.verificationStatus) {
      andFilters.push({
        $or: [
          { verificationStatus: req.query.verificationStatus },
          ...(req.query.verificationStatus === 'pending' ? [{ isVerified: false, verificationStatus: { $exists: false } }] : [])
        ]
      });
    }

    if (isActive !== undefined) {
      andFilters.push({ isActive: isActive === 'true' });
    }

    if (normalizedSearch) {
      const safeSearchRegex = escapeRegex(normalizedSearch);
      andFilters.push({
        $or: [
        { firstName: { $regex: safeSearchRegex, $options: 'i' } },
        { lastName: { $regex: safeSearchRegex, $options: 'i' } },
        { middleName: { $regex: safeSearchRegex, $options: 'i' } },
        { email: { $regex: safeSearchRegex, $options: 'i' } },
        { email: normalizedSearchEmail },
        { phoneNumber: { $regex: safeSearchRegex, $options: 'i' } }
        ]
      });
    }

    const identityFilters = [];
    const normalizedFirstNameSearch = typeof firstName === 'string' ? firstName.trim() : '';
    const normalizedLastNameSearch = typeof lastName === 'string' ? lastName.trim() : '';
    const normalizedPhoneSearch = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';
    const normalizedEmailSearch = normalizeEmail(email);
    if (normalizedFirstNameSearch) {
      identityFilters.push({ firstName: { $regex: escapeRegex(normalizedFirstNameSearch), $options: 'i' } });
    }
    if (normalizedLastNameSearch) {
      identityFilters.push({ lastName: { $regex: escapeRegex(normalizedLastNameSearch), $options: 'i' } });
    }
    if (normalizedPhoneSearch) {
      identityFilters.push({ phoneNumber: { $regex: escapeRegex(normalizedPhoneSearch), $options: 'i' } });
    }
    if (normalizedEmailSearch) {
      identityFilters.push({ email: normalizedEmailSearch });
    }
    if (identityFilters.length) {
      andFilters.push({ $and: identityFilters });
    }

    const filter = andFilters.length === 1 ? andFilters[0] : { $and: andFilters };

    const skip = (pageNumber - 1) * limitNumber;

    const users = await User.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNumber)
      .select('-password');

    const total = await User.countDocuments(filter);

    res.json({
      success: true,
      data: {
        users,
        pagination: {
          current: pageNumber,
          total: Math.ceil(total / limitNumber),
          count: total,
          hasNext: pageNumber * limitNumber < total,
          hasPrev: pageNumber > 1
        }
      }
    });
  } catch (error) {
    console.error('Get users error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching users'
    });
  }
});

router.get('/users/:id/details', authorize('manage_users', 'view_complaints', 'manage_complaints', 'admin_panel'), async (req, res) => {
  try {
    const user = await User.findById(req.params.id)
      .select('firstName middleName lastName dateOfBirth occupation email phoneNumber address profilePicture idDocumentUrl verificationStatus isVerified verifiedAt isActive isDeleted deletedAt createdAt +authenticatorSecret');

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({
      success: true,
      data: {
        user: {
          _id: user._id,
          firstName: user.firstName,
          middleName: user.middleName,
          lastName: user.lastName,
          dateOfBirth: user.dateOfBirth,
          occupation: user.occupation,
          email: user.email,
          phoneNumber: user.phoneNumber,
          address: user.address,
          profilePicture: user.profilePicture,
          idDocumentUrl: user.idDocumentUrl,
          verificationStatus: user.verificationStatus,
          isVerified: user.isVerified,
          verifiedAt: user.verifiedAt,
          isActive: user.isActive,
          isDeleted: user.isDeleted,
          deletedAt: user.deletedAt,
          createdAt: user.createdAt
        },
        authenticatorLinked: Boolean(user.authenticatorSecret)
      }
    });
  } catch (error) {
    console.error('Get user details error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching user details'
    });
  }
});

router.put('/users/:id/verification', authorize('manage_users'), async (req, res) => {
  try {
    const { status, notes } = req.body;
    const allowedStatuses = ['verified', 'needs_information', 'rejected'];
    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid verification status' });
    }
    if (status === 'rejected' && (typeof notes !== 'string' || !notes.trim())) {
      return res.status(400).json({
        success: false,
        message: 'A reason is required when denying an account application.'
      });
    }
    if (typeof notes === 'string' && notes.length > 1000) {
      return res.status(400).json({ success: false, message: 'Verification notes cannot exceed 1000 characters.' });
    }

    const user = await User.findOne({ _id: req.params.id, ...notDeletedUserFilter });
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    user.verificationStatus = status;
    user.isVerified = status === 'verified';
    user.verificationNotes = typeof notes === 'string' ? notes.trim() : '';
    if (status === 'rejected') {
      user.hasUnresolvedDenial = true;
    } else if (status === 'verified') {
      user.hasUnresolvedDenial = false;
    }
    user.verifiedAt = status === 'verified' ? new Date() : undefined;
    user.verifiedBy = status === 'verified' ? req.admin._id : undefined;
    if (status === 'rejected') {
      user.authenticatorSecret = null;
    }
    await user.save();

    if (status === 'rejected') {
      await createNotification({
        recipient: user._id,
        type: 'account_application_rejected',
        title: 'Account Application Denied',
        message: `Your account application was denied. Admin reason: ${user.verificationNotes} You can update your details and re-upload your ID, then resubmit for review.`,
        metadata: { verificationStatus: status }
      });
    }

    res.json({
      success: true,
      message: `User marked ${status.replace('_', ' ')}`,
      data: { user: user.toObject({ transform: (_doc, ret) => { delete ret.password; return ret; } }) }
    });
  } catch (error) {
    console.error('Update user verification error:', error);
    res.status(500).json({ success: false, message: 'Server error while updating verification' });
  }
});

// @desc    Get user statistics
// @route   GET /api/admin/users/stats
// @access  Private (Admin)
router.get('/users/stats', authorize('manage_users'), async (req, res) => {
  try {
    const totalUsers = await User.countDocuments(nonDeniedUserFilter);
    const activeUsers = await User.countDocuments({ ...nonDeniedUserFilter, isActive: true });
    const inactiveUsers = await User.countDocuments({ ...nonDeniedUserFilter, isActive: false });
    const deletedUsers = await User.countDocuments({ isDeleted: true });
    const deniedUsers = await User.countDocuments({
      $and: [notDeletedUserFilter, unresolvedDenialFilter]
    });
    const newUsersThisMonth = await User.countDocuments({
      ...nonDeniedUserFilter,
      createdAt: {
        $gte: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
      }
    });

    res.json({
      success: true,
      data: {
        totalUsers,
        activeUsers,
        inactiveUsers,
        newUsersThisMonth,
        deniedUsers,
        deletedUsers,
        newUsers30Days: newUsersThisMonth
      }
    });
  } catch (error) {
    console.error('Get user stats error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching user statistics'
    });
  }
});

// @desc    Get all admins
// @route   GET /api/admin/admins
// @access  Private (Super Admin)
router.get('/admins', authorize('admin_panel'), async (req, res) => {
  try {
    const admins = await Admin.find()
      .select('-password')
      .sort({ createdAt: -1 });

    res.json({
      success: true,
      data: { admins }
    });
  } catch (error) {
    console.error('Get admins error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching admins'
    });
  }
});

// @desc    Create new admin
// @route   POST /api/admin/admins
// @access  Private (Super Admin)
router.post('/admins', [
  body('firstName').notEmpty().withMessage('First name is required'),
  body('lastName').notEmpty().withMessage('Last name is required'),
  body('email').isEmail().withMessage('Please provide a valid email'),
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('phoneNumber').notEmpty().withMessage('Phone number is required'),
  body('position').isIn(['Barangay Captain', 'Barangay Councilor', 'Barangay Secretary', 'Barangay Treasurer', 'Barangay Administrator', 'Staff']).withMessage('Invalid position'),
  body('barangay').notEmpty().withMessage('Barangay is required')
], authorize('admin_panel'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { firstName, lastName, email, password, phoneNumber, position, barangay, department, permissions } = req.body;

    // Check if admin already exists
    const existingAdmin = await Admin.findOne({ email });
    if (existingAdmin) {
      return res.status(400).json({
        success: false,
        message: 'Admin with this email already exists'
      });
    }

    // Create admin
    const admin = await Admin.create({
      firstName,
      lastName,
      email,
      password,
      phoneNumber,
      position,
      barangay,
      department,
      permissions: permissions || ['view_complaints']
    });

    res.status(201).json({
      success: true,
      message: 'Admin created successfully',
      data: {
        admin: {
          id: admin._id,
          firstName: admin.firstName,
          lastName: admin.lastName,
          email: admin.email,
          position: admin.position,
          barangay: admin.barangay,
          department: admin.department,
          permissions: admin.permissions,
          isActive: admin.isActive
        }
      }
    });
  } catch (error) {
    console.error('Create admin error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while creating admin'
    });
  }
});

// @desc    Update user details
// @route   PUT /api/admin/users/:id
// @access  Private (Admin)
router.put('/users/:id', [
  body('firstName').optional().notEmpty().withMessage('First name cannot be empty'),
  body('middleName').optional(),
  body('lastName').optional().notEmpty().withMessage('Last name cannot be empty'),
  body('dateOfBirth').optional({ checkFalsy: true }).isISO8601({ strict: true }).withMessage('Date of birth must use YYYY-MM-DD format').bail().custom((value) => value <= new Date().toISOString().slice(0, 10)).withMessage('Date of birth cannot be in the future'),
  body('occupation').optional().isString().isLength({ max: 100 }).withMessage('Occupation cannot exceed 100 characters'),
  body('email').optional().isEmail().withMessage('Please provide a valid email'),
  body('password').optional().isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('phoneNumber').optional().notEmpty().withMessage('Phone number cannot be empty'),
  body('address').optional().isObject().withMessage('Address must be an object'),
  body('profilePicture').optional(),
  body('idDocumentUrl').optional().isString().withMessage('ID document URL must be a string')
], authorize('manage_users'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { firstName, middleName, lastName, dateOfBirth, occupation, email, password, phoneNumber, address, profilePicture, idDocumentUrl } = req.body;
    
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    const normalizedEmail = email ? email.trim().toLowerCase() : email;

    if (normalizedEmail && normalizedEmail !== user.email) {
      const existingUser = await User.findOne({ email: normalizedEmail, _id: { $ne: user._id } });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: 'Another user with this email already exists'
        });
      }
    }

    const beforeUser = user.toObject();

    // Update fields
    if (firstName !== undefined) user.firstName = firstName;
    if (middleName !== undefined) user.middleName = middleName;
    if (lastName !== undefined) user.lastName = lastName;
    if (dateOfBirth !== undefined) user.dateOfBirth = dateOfBirth ? new Date(`${dateOfBirth}T00:00:00`) : null;
    if (occupation !== undefined) user.occupation = String(occupation || '').trim();
    if (email !== undefined) user.email = normalizedEmail;
    if (password) user.password = password;
    if (phoneNumber !== undefined) user.phoneNumber = phoneNumber;
    if (profilePicture !== undefined) user.profilePicture = profilePicture || null;
    if (idDocumentUrl !== undefined) user.idDocumentUrl = idDocumentUrl || null;
    if (address) {
      user.address = {
        ...user.address,
        ...address
      };
    }

    const changeLog = buildAccountChangeLog({
      beforeUser,
      afterUser: user.toObject(),
      actorType: 'admin',
      actorId: req.admin._id,
      source: 'web-admin'
    });

    if (changeLog) {
      user.accountChanges = [changeLog, ...(user.accountChanges || [])].slice(0, 20);
    }

    await user.save();

    await createNotification({
      recipient: user._id,
      ...getAccountUpdateNotification('profile_updated'),
      metadata: {
        updatedBy: req.admin?._id || null,
        source: 'web-admin',
        changedFields: changeLog?.changedFields || Object.keys(req.body || {}).filter((field) => field !== 'password')
      }
    });

    res.json({
      success: true,
      message: 'User updated successfully',
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          middleName: user.middleName,
          lastName: user.lastName,
          email: user.email,
          phoneNumber: user.phoneNumber,
          address: user.address,
          profilePicture: user.profilePicture,
          isActive: user.isActive,
          isVerified: user.isVerified,
          accountChanges: user.accountChanges || []
        }
      }
    });
  } catch (error) {
    console.error('Update user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while updating user'
    });
  }
});

router.get('/users/:id/authenticator/status', authorize('manage_users'), async (req, res) => {
  try {
    const user = await User.findOne({
      _id: req.params.id,
      ...notDeletedUserFilter
    }).select('+authenticatorSecret');

    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    res.json({
      success: true,
      data: { isLinked: Boolean(user.authenticatorSecret) }
    });
  } catch (error) {
    console.error('Get user authenticator status error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while checking authenticator status'
    });
  }
});

router.post('/users/:id/authenticator/unlink', [
  body('otp').matches(/^\d{6}$/).withMessage('Authenticator code must be 6 digits')
], authorize('manage_users'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const admin = await Admin.findById(req.admin._id).select('+authenticatorSecret');
    if (!admin) {
      return res.status(401).json({ success: false, message: 'Admin account not found' });
    }
    if (!admin.authenticatorSecret) {
      return res.status(400).json({
        success: false,
        message: 'Authenticator is not set up for this admin account'
      });
    }
    if (!authenticator.check(String(req.body.otp).trim(), admin.authenticatorSecret)) {
      return res.status(401).json({
        success: false,
        message: 'Invalid authenticator code'
      });
    }

    const user = await User.findOne({
      _id: req.params.id,
      ...notDeletedUserFilter
    }).select('+authenticatorSecret');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (!user.authenticatorSecret) {
      return res.status(409).json({
        success: false,
        message: 'This account does not have a linked authenticator.'
      });
    }

    user.authenticatorSecret = null;
    user.accountChanges = [{
      action: 'authenticator_unlinked',
      source: 'web-admin',
      actorType: 'admin',
      actorId: req.admin._id,
      changedFields: ['authenticatorSecret'],
      changes: [{
        field: 'authenticatorSecret',
        label: 'Authenticator',
        before: 'Linked',
        after: 'Not linked'
      }],
      createdAt: new Date()
    }, ...(user.accountChanges || [])].slice(0, 20);
    await user.save();

    res.json({
      success: true,
      message: 'Authenticator unlinked. The user must set it up again at next sign-in.',
      data: { isLinked: false }
    });
  } catch (error) {
    console.error('Unlink user authenticator error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while unlinking authenticator'
    });
  }
});

// @desc    Reset user password directly by admin
// @route   PUT /api/admin/users/:id/reset-password
// @access  Private (Admin)
router.put('/users/:id/reset-password', [
  body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters'),
  body('otp').isLength({ min: 6, max: 6 }).withMessage('Authenticator code must be 6 digits')
], authorize('manage_users'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { password, otp } = req.body;
    const adminWithSecret = await Admin.findById(req.admin._id).select('+authenticatorSecret');

    if (!adminWithSecret) {
      return res.status(401).json({
        success: false,
        message: 'Admin account not found'
      });
    }

    if (!adminWithSecret.authenticatorSecret) {
      return res.status(400).json({
        success: false,
        message: 'Authenticator is not set up for this admin account'
      });
    }

    const otpValid = authenticator.check(String(otp || '').trim(), adminWithSecret.authenticatorSecret);
    if (!otpValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid authenticator code'
      });
    }

    const user = await User.findById(req.params.id);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    if (user.isDeleted) {
      return res.status(400).json({
        success: false,
        message: 'Cannot reset password for a deleted user'
      });
    }

    user.password = password;

    await user.save();

    await createNotification({
      recipient: user._id,
      ...getAccountUpdateNotification('profile_updated'),
      metadata: {
        updatedBy: req.admin?._id || null,
        source: 'web-admin-password-reset',
        changedFields: ['password']
      }
    });

    res.json({
      success: true,
      message: 'User password reset successfully'
    });
  } catch (error) {
    console.error('Reset user password error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while resetting user password'
    });
  }
});

// @desc    Delete user
// @route   DELETE /api/admin/users/:id
// @access  Private (Admin)
router.delete('/users/:id', authorize('manage_users'), async (req, res) => {
  try {
    const user = await User.findOne({
      $and: [
        { _id: req.params.id },
        notDeletedUserFilter
      ]
    });
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    if (await hasBlotterRecord(user._id)) {
      return res.status(409).json({
        success: false,
        code: 'USER_HAS_BLOTTER_RECORDS',
        message: 'This account cannot be deleted because it is associated with a blotter record. Records must be retained for record-keeping purposes.'
      });
    }

    user.isDeleted = true;
    user.deletedAt = new Date();
    user.deletedBy = req.admin ? req.admin._id : undefined;
    user.isActive = false;
    await user.save();

    res.json({
      success: true,
      message: 'User moved to Recently Deleted',
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email
        }
      }
    });
  } catch (error) {
    console.error('Delete user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while deleting user'
    });
  }
});

// @desc    Recover soft-deleted user
// @route   PUT /api/admin/users/:id/recover
// @access  Private (Admin)
router.put('/users/:id/recover', authorize('manage_users'), async (req, res) => {
  try {
    const user = await User.findOne({ _id: req.params.id, isDeleted: true });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Deleted user not found'
      });
    }

    user.isDeleted = false;
    user.deletedAt = undefined;
    user.deletedBy = undefined;
    user.isActive = true;
    await user.save();

    res.json({
      success: true,
      message: 'User recovered successfully',
      data: {
        user: {
          id: user._id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
          isActive: user.isActive,
          isDeleted: user.isDeleted
        }
      }
    });
  } catch (error) {
    console.error('Recover user error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while recovering user'
    });
  }
});

// @desc    Permanently delete a soft-deleted user (hard delete)
// @route   POST /api/admin/users/:id/permanent-delete
// @access  Private (Admin)
router.post('/users/:id/permanent-delete', authorize('manage_users'), async (req, res) => {
  try {
    const { password } = req.body;

    if (!password) {
      return res.status(400).json({ success: false, message: 'Admin password is required for permanent deletion' });
    }

    // Re-fetch admin with password for verification
    const AdminModel = require('../models/Admin');
    const adminWithPassword = await AdminModel.findById(req.admin._id).select('+password');

    if (!adminWithPassword) {
      return res.status(401).json({ success: false, message: 'Admin authentication failed' });
    }

    const isMatch = await adminWithPassword.matchPassword(password);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Incorrect admin password' });
    }

    // Ensure target user exists and is soft-deleted
    const user = await User.findOne({ _id: req.params.id, isDeleted: true });
    if (!user) {
      return res.status(404).json({ success: false, message: 'Deleted user not found' });
    }

    if (await hasBlotterRecord(user._id)) {
      return res.status(409).json({
        success: false,
        code: 'USER_HAS_BLOTTER_RECORDS',
        message: 'This account cannot be deleted because it is associated with a blotter record. Records must be retained for record-keeping purposes.'
      });
    }

    await User.deleteOne({ _id: user._id });

    res.json({ success: true, message: 'User permanently deleted' });
  } catch (error) {
    console.error('Permanent delete user error:', error);
    res.status(500).json({ success: false, message: 'Server error while permanently deleting user' });
  }
});

// @desc    Update user status (activate/deactivate)
// @route   PUT /api/admin/users/:id/status
// @access  Private (Admin)
router.put('/users/:id/status', [
  body('isActive').isBoolean().withMessage('isActive must be boolean')
], authorize('manage_users'), async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: errors.array()
      });
    }

    const { isActive } = req.body;
    
    const user = await User.findById(req.params.id);
    
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found'
      });
    }

    user.isActive = isActive;
    await user.save();

    res.json({
      success: true,
      message: `User ${isActive ? 'activated' : 'deactivated'} successfully`,
      data: {
        user: {
          id: user._id,
          isActive: user.isActive
        }
      }
    });
  } catch (error) {
    console.error('Update user status error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while updating user status'
    });
  }
});

// @desc    Get performance metrics
// @route   GET /api/admin/performance
// @access  Private (Admin)
router.get('/performance', authorize('view_reports'), async (req, res) => {
  try {
    // Get admin performance metrics
    const adminPerformance = await Admin.aggregate([
      {
        $lookup: {
          from: 'complaints',
          localField: '_id',
          foreignField: 'assignedTo',
          as: 'assignedComplaints'
        }
      },
      {
        $project: {
          firstName: 1,
          lastName: 1,
          position: 1,
          barangay: 1,
          assignedCount: { $size: '$assignedComplaints' },
          resolvedCount: {
            $size: {
              $filter: {
                input: '$assignedComplaints',
                cond: { $eq: ['$$this.status', 'Resolved'] }
              }
            }
          }
        }
      },
      {
        $addFields: {
          resolutionRate: {
            $cond: [
              { $eq: ['$assignedCount', 0] },
              0,
              { $multiply: [{ $divide: ['$resolvedCount', '$assignedCount'] }, 100] }
            ]
          }
        }
      },
      {
        $sort: { resolvedCount: -1 }
      }
    ]);

    res.json({
      success: true,
      data: { adminPerformance }
    });
  } catch (error) {
    console.error('Get performance metrics error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while fetching performance metrics'
    });
  }
});

// @desc    Create a manual blotter
// @route   POST /api/admin/blotters
// @access  Private (Admin)
router.post('/blotters', [
  body('title').optional().trim(),
  body('caseTitle').optional().trim(),
  body('blotterTitle').optional().trim(),
  body('description').optional().trim(),
  body('blotterDescription').optional().trim(),
  body('location').optional().trim(),
  body('reportedBy').optional().trim(),
  body('plaintiffName').optional().trim(),
  body('complainantName').optional().trim(),
  body('defendantName').optional().trim()
], authorize('manage_complaints'), async (req, res) => {
  try {
    const validationErrors = [];
    const {
      title,
      description,
      location,
      reportedBy,
      defendantName,
      defendantFirstName,
      defendantLastName,
      defendantAddress,
      defendantPhoneNumber,
      defendantRelationship,
      defendantIdentificationDescription,
      manualDefendantEntry,
      isDefendantIdentityUnknown,
      category,
      subCategory,
      priority,
      mediationRequired,
      mediationNotes,
      mediationDate,
      mediationTime,
      scheduledMediationNumber,
      defendant,
      defendantId,
      complainantId,
      complainantUser,
      incidentDate,
      isFilingComplaintAgainstSomeone,
      isForKpMediation,
      earliestMediationDate,
      subpoenaEnabled,
      subpoenaSubject,
      subpoenaBody,
      complainantEmail,
      defendantEmail,
      sendSubpoenaEmail,
      attachments,
      eSignature,
      certificationAcknowledged,
      adminCertificationAcknowledged
    } = req.body;
    const hasCertificationAcknowledgement = certificationAcknowledged === true || certificationAcknowledged === 'true';
    const hasAdminCertificationAcknowledgement = adminCertificationAcknowledged === true || adminCertificationAcknowledged === 'true';
    const filingAgainstSomeone = isFilingComplaintAgainstSomeone === true || isFilingComplaintAgainstSomeone === 'true';
    const defendantIdentityUnknown = isDefendantIdentityUnknown === true || isDefendantIdentityUnknown === 'true';
    const manuallyEnteredDefendant = resolveManualDefendantEntry({
      manualEntry: manualDefendantEntry === true || manualDefendantEntry === 'true',
      filingAgainstSomeone,
      hasDefendantAccount: Boolean(defendant || defendantId),
      identityUnknown: defendantIdentityUnknown,
      firstName: defendantFirstName,
      lastName: defendantLastName,
      address: defendantAddress,
      phoneNumber: defendantPhoneNumber,
      relationship: defendantRelationship,
      identificationDescription: defendantIdentificationDescription
    });
    const kpMediationRequired = isForKpMediation === undefined
      ? mediationRequired === 'yes'
      : isForKpMediation === true || isForKpMediation === 'true' || isForKpMediation === 'yes';
    const requestedEarliestDate = earliestMediationDate || (isForKpMediation === undefined ? mediationDate : null);
    const scheduledMediationDate = requestedEarliestDate
      ? normalizeMediationDate(requestedEarliestDate)
      : null;
    const parsedScheduledMediationNumber = scheduledMediationNumber === undefined
      || scheduledMediationNumber === null
      || scheduledMediationNumber === ''
      ? null
      : Number(scheduledMediationNumber);

    const normalizedTitle = (title || req.body.caseTitle || req.body.blotterTitle || '').trim();
    const normalizedDescription = (description || req.body.blotterDescription || '').trim();
    const normalizedLocation = (location || req.body.incidentLocation || '').trim();
    const normalizedReportedBy = (reportedBy || req.body.plaintiffName || req.body.complainantName || '').trim();
    const normalizedDefendantFirstName = (defendantFirstName || '').trim();
    const normalizedDefendantLastName = (defendantLastName || '').trim();
    const normalizedManualDefendantName = [normalizedDefendantFirstName, normalizedDefendantLastName]
      .filter(Boolean)
      .join(' ');
    const normalizedProvidedDefendantName = (defendantName || '').trim();
    const normalizedDefendantName = (
      normalizedProvidedDefendantName
      || normalizedManualDefendantName
      || (defendantIdentityUnknown ? 'Unknown Defendant' : '')
    );
    const normalizedDefendantAddress = (defendantAddress || '').trim();
    const normalizedDefendantPhoneNumber = (defendantPhoneNumber || '').trim();
    const normalizedDefendantRelationship = (defendantRelationship || '').trim();
    const normalizedDefendantIdentificationDescription = (defendantIdentificationDescription || '').trim();
    const normalizedAttachments = normalizeBlotterAttachments(attachments);

    if (!normalizedTitle) validationErrors.push({ msg: 'Blotter title is required' });
    if (!normalizedDescription) validationErrors.push({ msg: 'Description is required' });
    if (!normalizedLocation) validationErrors.push({ msg: 'Location is required' });
    if (!normalizedReportedBy) validationErrors.push({ msg: 'Plaintiff name is required' });
    if (!normalizedDefendantName) validationErrors.push({ msg: 'Defendant name is required' });
    if (!hasCertificationAcknowledgement) validationErrors.push({ msg: 'Certification must be acknowledged before submission' });
    if (!hasAdminCertificationAcknowledgement) validationErrors.push({ msg: 'Admin certification must be acknowledged before submission' });
    if (typeof eSignature !== 'string' || !eSignature.startsWith('data:image/svg+xml;utf8,') || eSignature.length > 50000) {
      validationErrors.push({ msg: 'A valid eSignature is required' });
    }
    if (!category) validationErrors.push({ msg: 'Category is required' });
    if (normalizedAttachments.invalidCount > 0) {
      validationErrors.push({
        msg: 'One or more attachments are missing a usable file URL. Upload them again before submitting.'
      });
    }
    validationErrors.push(...validateManualDefendant({
      manualEntry: manuallyEnteredDefendant,
      filingAgainstSomeone,
      hasDefendantAccount: Boolean(defendant || defendantId),
      identityUnknown: defendantIdentityUnknown,
      kpMediationRequired,
      firstName: normalizedDefendantFirstName,
      lastName: normalizedDefendantLastName,
      address: normalizedDefendantAddress,
      phoneNumber: normalizedDefendantPhoneNumber,
      relationship: normalizedDefendantRelationship,
      identificationDescription: normalizedDefendantIdentificationDescription
    }).map((msg) => ({ msg })));
    if (kpMediationRequired && !requestedEarliestDate) {
      validationErrors.push({ msg: 'Select the mediation/conciliation date' });
    }
    if (requestedEarliestDate && !scheduledMediationDate) {
      validationErrors.push({ msg: 'Mediation/conciliation date must be valid' });
    }
    if (kpMediationRequired && !MEDIATION_TIME_SLOTS.includes(mediationTime)) {
      validationErrors.push({ msg: 'Select an available 9:00 AM or 1:00 PM mediation slot' });
    }
    if (
      kpMediationRequired
      && (!Number.isSafeInteger(parsedScheduledMediationNumber) || parsedScheduledMediationNumber < 1)
    ) {
      validationErrors.push({ msg: 'Select which mediation schedule is being set using a positive whole number' });
    }
    if (incidentDate && Number.isNaN(new Date(incidentDate).getTime())) {
      validationErrors.push({ msg: 'Incident date must be a valid date' });
    }
    if (manualBlotterSubcategories[category] && !manualBlotterSubcategories[category].includes(subCategory)) {
      validationErrors.push({ msg: 'Select a valid subcategory for the selected category' });
    }

    if (validationErrors.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Validation failed',
        errors: validationErrors
      });
    }

    if (kpMediationRequired) {
      const conflictingBlotter = await findBookedMediationSlot(
        Blotter,
        scheduledMediationDate,
        mediationTime
      );

      if (conflictingBlotter) {
        const timeLabel = mediationTime === '09:00' ? '9:00 AM' : '1:00 PM';
        return res.status(409).json({
          success: false,
          message: `The ${timeLabel} mediation slot is already booked for this date. Please choose another slot or date.`,
          data: { caseNumber: conflictingBlotter.caseNumber }
        });
      }
    }

    const cleanComplainantEmail = normalizeEmail(complainantEmail);
    const cleanDefendantEmail = normalizeEmail(defendantEmail);
    const selectedComplainantId = complainantId || complainantUser || null;
    let selectedComplainant = null;
    const selectedDefendantId = defendantId || defendant || null;
    let selectedDefendant = null;

    if (selectedComplainantId) {
      selectedComplainant = await User.findOne({
        _id: selectedComplainantId,
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
      }).select('firstName middleName lastName email phoneNumber address');

      if (!selectedComplainant) {
        return res.status(404).json({
          success: false,
          message: 'Complainant account not found'
        });
      }
    }

    if (selectedDefendantId) {
      selectedDefendant = await User.findOne({
        _id: selectedDefendantId,
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
      }).select('firstName middleName lastName email phoneNumber address');

      if (!selectedDefendant) {
        return res.status(404).json({
          success: false,
          message: 'Defendant account not found'
        });
      }
    }

    // Generate case number (e.g., BL-2026-001)
    const year = new Date().getFullYear();
    const lastBlotter = await Blotter.findOne().sort({ createdAt: -1 });
    let caseNumber = `BL-${year}-001`;
    
    if (lastBlotter) {
      const lastCaseNum = lastBlotter.caseNumber;
      const parts = lastCaseNum.split('-');
      if (parts[1] == year) {
        const nextNum = parseInt(parts[2]) + 1;
        caseNumber = `BL-${year}-${String(nextNum).padStart(3, '0')}`;
      }
    }

    // Create blotter record
    const blotterData = {
      caseNumber,
      title: normalizedTitle,
      complainant: selectedComplainant
        ? `${selectedComplainant.firstName || ''} ${selectedComplainant.lastName || ''}`.trim() || normalizedReportedBy
        : normalizedReportedBy,
      respondent: selectedDefendant
        ? `${selectedDefendant.firstName || ''} ${selectedDefendant.lastName || ''}`.trim() || normalizedDefendantName
        : normalizedDefendantName,
      respondentName: manuallyEnteredDefendant ? normalizedDefendantName : '',
      respondentFirstName: manuallyEnteredDefendant ? normalizedDefendantFirstName : '',
      respondentLastName: manuallyEnteredDefendant ? normalizedDefendantLastName : '',
      respondentRelationship: manuallyEnteredDefendant ? normalizedDefendantRelationship : '',
      respondentAddress: manuallyEnteredDefendant ? normalizedDefendantAddress : '',
      respondentContactNumber: manuallyEnteredDefendant ? normalizedDefendantPhoneNumber : '',
      respondentIdentificationDescription: defendantIdentityUnknown
        ? normalizedDefendantIdentificationDescription
        : '',
      isDefendantManuallyEntered: manuallyEnteredDefendant,
      isDefendantIdentityUnknown: defendantIdentityUnknown,
      description: normalizedDescription,
      location: normalizedLocation,
      incidentDate: incidentDate ? new Date(incidentDate) : null,
      isFilingComplaintAgainstSomeone: filingAgainstSomeone,
      isForKpMediation: kpMediationRequired,
      earliestMediationDate: scheduledMediationDate,
      firstMediationScheduledDate: kpMediationRequired ? scheduledMediationDate : null,
      dateOfMeeting: kpMediationRequired ? scheduledMediationDate : undefined,
      mediationTime: kpMediationRequired ? mediationTime : undefined,
      scheduledMediationNumber: kpMediationRequired ? parsedScheduledMediationNumber : undefined,
      category: category || '',
      subCategory: subCategory || '',
      status: kpMediationRequired ? 'ongoing' : 'ongoing-no-mediation',
      caseType: 'regular',
      notes: mediationNotes || '',
      eSignature,
      certificationAcknowledged: hasCertificationAcknowledgement,
      certificationAcknowledgedAt: hasCertificationAcknowledgement ? new Date() : null,
      adminCertificationAcknowledged: hasAdminCertificationAcknowledgement,
      adminCertificationAcknowledgedAt: hasAdminCertificationAcknowledgement ? new Date() : null,
      activityHistory: [{
        action: 'Blotter logged',
        status: kpMediationRequired ? 'ongoing' : 'ongoing-no-mediation',
        details: 'Created through Log a Blotter',
        actorName: [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(' ') || 'Admin',
        createdAt: new Date()
      }],
      createdBy: req.admin._id
    };

    if (selectedComplainant) {
      blotterData.complainantUser = selectedComplainant._id;
    }

    if (selectedDefendant) {
      blotterData.defendantUser = selectedDefendant._id;
    }

    if (normalizedAttachments.attachments.length > 0) {
      blotterData.attachments = normalizedAttachments.attachments;
    }

    if (subpoenaEnabled) {
      blotterData.subpoena = {
        subject: subpoenaSubject || '',
        body: subpoenaBody || '',
        complainantEmail: cleanComplainantEmail || undefined,
        defendantEmail: cleanDefendantEmail || selectedDefendant?.email || undefined
      };
    }

    const blotter = await Blotter.create(blotterData);

    if (selectedDefendant) {
      await createNotification({
        recipient: selectedDefendant._id,
        ...getReceivedNotification(blotter)
      });
    }

    if (selectedComplainant) {
      await createNotification({
        recipient: selectedComplainant._id,
        ...getReceivedNotification(blotter)
      });
    }

    let subpoenaEmailResult = null;
    if (subpoenaEnabled && sendSubpoenaEmail) {
      const recipients = [cleanComplainantEmail, cleanDefendantEmail].filter(Boolean);
      const recipientTypes = [
        ...(cleanComplainantEmail ? ['complainant'] : []),
        ...(cleanDefendantEmail ? ['defendant'] : [])
      ];

      if (recipients.length === 0) {
        subpoenaEmailResult = {
          success: false,
          message: 'No recipient email addresses provided for subpoena sending.'
        };
      } else {
        const transport = await getMailTransport();
        if (!transport) {
          subpoenaEmailResult = {
            success: false,
            message: 'SMTP is not configured. Please configure mail settings in the admin panel or set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM_EMAIL in server/.env.'
          };
        } else {
          const mailSettings = await getMailSettingsResponse();
          try {
            await transport.sendMail({
              from: mailSettings.fromEmail || mailSettings.user,
              to: recipients.join(', '),
              subject: subpoenaSubject || `Subpoena Notice - ${caseNumber}`,
              text: subpoenaBody || 'Please see subpoena details from BarangayConnect admin.',
              html: `<pre style="font-family: Arial, sans-serif; white-space: pre-wrap;">${(subpoenaBody || '').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</pre>`
            });

            const sentAt = new Date();
            const documentRecord = {
              filename: `${caseNumber}_subpoena.html`,
              resourceType: 'document',
              documentType: 'subpoena',
              subject: subpoenaSubject || `Subpoena Notice - ${caseNumber}`,
              body: subpoenaBody || '',
              sentTo: recipients,
              recipientTypes,
              sentAt,
              archiveStatus: 'unavailable'
            };

            // Archive a downloadable copy when Cloudinary is available.
            try {
              const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"><title>Subpoena - ${caseNumber}</title></head><body>${(subpoenaBody || '').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br/>')}</body></html>`;
              
              const uploadResult = await new Promise((resolve, reject) => {
                const uploadStream = cloudinary.uploader.upload_stream(
                  {
                    resource_type: 'raw',
                    folder: 'barangay-connect/documents',
                    public_id: `${caseNumber}_subpoena_${Date.now()}`,
                    format: 'html'
                  },
                  (error, result) => {
                    if (error) reject(error);
                    else resolve(result);
                  }
                );
                uploadStream.end(Buffer.from(htmlDoc, 'utf-8'));
              });

              if (uploadResult && uploadResult.secure_url) {
                blotter.attachments = Array.isArray(blotter.attachments) ? blotter.attachments : [];
                blotter.attachments.push({
                  filename: `${caseNumber}_subpoena.html`,
                  url: uploadResult.secure_url,
                  resourceType: 'document',
                  format: uploadResult.format || 'html',
                  size: uploadResult.bytes || uploadResult.size || 0,
                  uploadedAt: new Date()
                });
                Object.assign(documentRecord, {
                  url: uploadResult.secure_url,
                  format: uploadResult.format || 'html',
                  size: uploadResult.bytes || uploadResult.size || 0,
                  uploadedAt: new Date(),
                  archiveStatus: 'archived'
                });
              }
            } catch (uploadErr) {
              console.error('Failed to upload subpoena document to Cloudinary:', uploadErr);
            }
            blotter.generatedDocuments = Array.isArray(blotter.generatedDocuments) ? blotter.generatedDocuments : [];
            blotter.generatedDocuments.push(documentRecord);

            blotter.subpoena = {
              ...(blotter.subpoena || {}),
              sentAt,
              sentTo: recipients,
              recipientTypes,
              sendError: undefined
            };
            blotter.activityHistory = Array.isArray(blotter.activityHistory) ? blotter.activityHistory : [];
            blotter.activityHistory.push({
              action: 'Subpoena sent by email',
              status: blotter.status,
              details: `Sent to ${recipients.length} recipient(s).`,
              actorName: [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(' ') || 'Admin',
              createdAt: new Date()
            });
            await blotter.save();

            subpoenaEmailResult = {
              success: true,
              recipients,
              documentArchived: documentRecord.archiveStatus === 'archived'
            };
          } catch (mailError) {
            blotter.subpoena = {
              ...(blotter.subpoena || {}),
              sendError: mailError.message
            };
            await blotter.save();

            subpoenaEmailResult = {
              success: false,
              message: mailError.message
            };
          }
        }
      }
    }

    // Note: Complaint records are created separately through the complaint submission flow
    // Manual blotters are stored in the Blotter collection and can be linked to complaints later
    // This simplifies the process and avoids data consistency issues

    await blotter.populate('createdBy', 'firstName lastName');
    await blotter.populate('complainantUser', 'firstName middleName lastName email phoneNumber address isVerified verificationStatus');
    await blotter.populate('defendantUser', 'firstName middleName lastName email phoneNumber address isVerified verificationStatus');

    res.status(201).json({
      success: true,
      message: 'Manual blotter created successfully',
      data: {
        blotter,
        caseNumber: blotter.caseNumber,
        subpoenaEmailResult
      }
    });
  } catch (error) {
    console.error('Create manual blotter error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error while creating blotter',
      error: error.message
    });
  }
});

// @desc    Get mail settings
// @route   GET /api/admin/mail-settings
// @access  Private (Admin)
router.get('/mail-settings', async (req, res) => {
  try {
    const settings = await getMailSettingsResponse();
    res.json({
      success: true,
      data: settings
    });
  } catch (error) {
    console.error('Get mail settings error:', error);
    res.status(500).json({
      success: false,
      message: 'Error retrieving mail settings',
      error: error.message
    });
  }
});

// @desc    Save mail settings
// @route   POST /api/admin/mail-settings
// @access  Private (Admin)
router.post('/mail-settings', 
  authorize('admin'),
  [
    body('smtpHost').optional().trim().notEmpty(),
    body('smtpPort').optional().isInt({ min: 1, max: 65535 }),
    body('smtpSecure').optional().isBoolean(),
    body('smtpUser').optional().trim(),
    body('smtpPass').optional(),
    body('smtpFromEmail').optional().trim(),
    body('isActive').optional().isBoolean()
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'Validation error',
          errors: errors.array()
        });
      }

      const { smtpHost, smtpPort, smtpSecure, smtpUser, smtpPass, smtpFromEmail, isActive } = req.body;
      
      const result = await saveMailSettings({
        smtpHost,
        smtpPort: smtpPort ? Number(smtpPort) : undefined,
        smtpSecure,
        smtpUser,
        smtpPass,
        smtpFromEmail,
        isActive,
        updatedBy: req.admin._id
      });

      res.json({
        success: true,
        message: 'Mail settings saved successfully',
        data: {
          settings: await getMailSettingsResponse()
        }
      });
    } catch (error) {
      console.error('Save mail settings error:', error);
      res.status(500).json({
        success: false,
        message: 'Error saving mail settings',
        error: error.message
      });
    }
  }
);

// @desc    Test mail settings
// @route   POST /api/admin/mail-settings/test
// @access  Private (Admin)
router.post('/mail-settings/test',
  authorize('admin'),
  [
    body('to').isEmail().withMessage('A valid test recipient email is required')
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({
          success: false,
          message: 'Validation error',
          errors: errors.array()
        });
      }

      const result = await testMailSettings({ to: req.body.to });

      res.json(result);
    } catch (error) {
      console.error('Test mail settings error:', error);
      res.status(500).json({
        success: false,
        message: 'Error testing mail settings',
        error: error.message
      });
    }
  }
);

module.exports = router;
