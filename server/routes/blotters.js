const express = require('express');
const { body, validationResult } = require('express-validator');
const Blotter = require('../models/Blotter');
const DocumentTemplate = require('../models/DocumentTemplate');
const User = require('../models/User');
const { protectAdmin, protectUser } = require('../middleware/auth');
const { getMailTransport, getMailSettingsResponse } = require('../services/mailService');
const cloudinary = require('cloudinary').v2;
const {
  createNotification,
  createNotifications,
  getReceivedNotification,
  getStatusNotification,
  resolveBlotterRecipients
} = require('../services/notificationService');
const {
  buildScheduledEventsQuery,
  MEDIATION_TIME_SLOTS,
  findBookedMediationSlot,
  getMediationScheduleActivityLabel,
  getMediationNumberLabel,
  getMediationSlot,
  isWithinMediationWindow,
  normalizeMediationDate,
  resolveFirstMediationDateFromHistory,
  resolveFirstMediationScheduledDate
} = require('../utils/mediationSchedule');
const { appendBlotterNote } = require('../utils/blotterNotes');
const {
  isEligibleForRecordPurposeAction,
  isLegacyFilingPurposeCorrection
} = require('../utils/blotterFilingPurpose');
const {
  resolveDocumentRecipients,
  resolveCertificateRecipients,
  saveGeneratedDocumentDraft,
  recordGeneratedDocumentSend,
  markGeneratedDocumentPrinted
} = require('../utils/certificateEmail');

const router = express.Router();

const normalizeEmail = (value) => (value || '').trim().toLowerCase();
const formatAddress = (address) => {
  if (!address) {
    return '';
  }

  const parts = [
    address.street,
    address.purok,
    address.barangay,
    address.city,
    address.province,
    address.zipCode
  ].map((value) => (value || '').toString().trim()).filter(Boolean);

  return parts.join(', ');
};
const renderTemplate = (template = '', values = {}) => String(template).replace(/{{\s*([a-zA-Z0-9_]+)\s*}}/g, (_, key) => {
  const value = values[key];
  return value === undefined || value === null ? '' : String(value);
});

const escapeHtml = (value = '') => String(value)
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;');

const isHtmlTemplate = (value = '') => /<[^>]+>/.test(value);
const buildTemplateHtml = (templateBody = '', renderedBody = '') => {
  if (isHtmlTemplate(templateBody)) {
    return `<div style="position:relative;padding:12px;">${renderedBody}</div>`;
  }

  return `<pre style="font-family: Arial, sans-serif; white-space: pre-wrap;">${escapeHtml(renderedBody)}</pre>`;
};
const getActiveDocumentTemplate = async (documentType) => {
  if (typeof documentType !== 'string' || !/^[a-z0-9_-]{1,60}$/.test(documentType)) {
    return null;
  }

  const storedTemplate = await DocumentTemplate.findOne({ key: documentType });
  if (storedTemplate) {
    return storedTemplate.isActive === false ? null : storedTemplate;
  }

  const defaultTemplateNames = {
    subpoena: 'Subpoena Template',
    certificate_to_file_action: 'Certificate to File Action Template'
  };
  return defaultTemplateNames[documentType]
    ? { key: documentType, name: defaultTemplateNames[documentType], headerImageUrl: '' }
    : null;
};

// @desc    Get all blotters
// @route   GET /api/blotters
// @access  Private (Admin)
router.get('/', protectAdmin, async (req, res) => {
  try {
    const { filterType, priority } = req.query;

    let query = { isDeleted: false };

    console.log('Blotters filter - filterType:', filterType, 'priority:', priority);

    // Filter by type
    if (filterType && filterType !== 'all') {
      if (filterType === 'recently-deleted') {
        query = { isDeleted: true };
      } else if (filterType === 'new') {
        query.status = 'new';
        query.isAnonymous = { $ne: true }; // Exclude anonymous blotters
      } else if (filterType === 'anonymous') {
        query.status = 'new';
        query.isAnonymous = true;
      } else if (filterType === 'ongoing') {
        query.status = { $in: ['ongoing', 'ongoing-no-mediation', 'ongoing-2nd', 'ongoing-3rd'] };
      } else if (filterType === 'ongoing-new') {
        query.status = 'ongoing';
      } else if (filterType === 'ongoing-no-mediation') {
        query.status = 'ongoing-no-mediation';
      } else if (filterType === 'ongoing-2nd') {
        query.status = 'ongoing-2nd';
      } else if (filterType === 'ongoing-3rd') {
        query.status = 'ongoing-3rd';
      } else if (filterType === 'closed') {
        query.status = { $in: ['no-show', 'resolved', 'certificate-action', 'recorded'] };
      } else if (filterType === 'no-show') {
        query.status = 'no-show';
      } else if (filterType === 'resolved') {
        query.status = 'resolved';
      } else if (filterType === 'certificate-action') {
        query.status = 'certificate-action';
      } else if (filterType === 'record-purpose') {
        query.status = 'recorded';
        query.sourceComplaint = { $exists: true, $ne: null };
        query.filingPurposeRecorded = true;
        query.isForKpMediation = false;
      } else if (filterType === 'lupon') {
        query.status = 'lupon';
      }
    }

    // Filter by priority
    if (priority && ['Low', 'Medium', 'High', 'Urgent'].includes(priority)) {
      query.priority = priority;
    }

    console.log('Query object:', JSON.stringify(query));

    const sort = filterType === 'recently-deleted' ? { deletedAt: -1, createdAt: -1 } : { createdAt: -1 };

    let blotters = await Blotter.find(query)
      .populate('defendantUser', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .populate('complainantUser', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .populate({
        path: 'sourceComplaint',
        populate: {
          path: 'user',
          select: 'firstName lastName email phoneNumber address isVerified verificationStatus'
        }
      })
      .sort(sort);

    // Mask sensitive information for anonymous blotters
    blotters = blotters.map(blotter => {
      if (blotter.isAnonymous) {
        const blotterObj = blotter.toObject();
        // Don't modify the actual names but frontend will handle masking
        // Just ensure location is not displayed
        blotterObj.location = '';
        // Mask defendant email if present
        if (blotterObj.subpoena?.defendantEmail) {
          blotterObj.subpoena.defendantEmail = '[hidden]';
        }
        if (blotterObj.subpoena?.complainantEmail) {
          blotterObj.subpoena.complainantEmail = '[hidden]';
        }
        return blotterObj;
      }
      return blotter;
    });

    console.log(`[Blotters] filterType: ${filterType} | Found: ${blotters.length} blotters`);

    res.json({
      success: true,
      message: 'Blotters retrieved successfully',
      data: blotters
    });
  } catch (error) {
    console.error('Error fetching blotters:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch blotters',
      error: error.message
    });
  }
});

// @desc    Get blotters received by the current user
// @route   GET /api/blotters/received
// @access  Private (User)
router.get('/received', protectUser, async (req, res) => {
  try {
    const { status } = req.query;

    const query = {
      isDeleted: false,
      defendantUser: req.user._id
    };

    if (status && status !== 'All') {
      query.status = status;
    }

    const blotters = await Blotter.find(query)
      .populate('defendantUser', 'firstName lastName email phoneNumber address')
      .sort({ updatedAt: -1, createdAt: -1 });

    res.json({
      success: true,
      message: 'Received blotters retrieved successfully',
      data: {
        blotters
      }
    });
  } catch (error) {
    console.error('Error fetching received blotters:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch received blotters',
      error: error.message
    });
  }
});

// @desc    Get scheduled mediations and visits
// @route   GET /api/blotters/scheduled
// @access  Private (Admin)
router.get('/scheduled', protectAdmin, async (req, res) => {
  try {
    const { month, year } = req.query;
    const query = buildScheduledEventsQuery({ month, year });

    const blotters = await Blotter.find(query)
      .populate('defendantUser', 'firstName lastName email phoneNumber isVerified verificationStatus')
      .populate('complainantUser', 'firstName lastName email phoneNumber isVerified verificationStatus')
      .select('caseNumber complainant respondent complainantUser defendantUser isAnonymous dateOfMeeting mediationTime scheduledMediationNumber status description priority')
      .sort({ dateOfMeeting: 1 });

    // Transform for calendar display
    const events = blotters.map(blotter => ({
      _id: blotter._id,
      caseNumber: blotter.caseNumber,
      title: `${blotter.caseNumber} - ${getMediationNumberLabel(blotter.scheduledMediationNumber)}`,
      scheduleLabel: blotter.scheduledMediationNumber
        ? getMediationNumberLabel(blotter.scheduledMediationNumber)
        : blotter.status === 'ongoing-no-mediation' ? 'Visit' : 'Mediation',
      description: blotter.description,
      complainant: blotter.complainant,
      respondent: blotter.respondent,
      complainantUser: blotter.complainantUser,
      defendantUser: blotter.defendantUser,
      isAnonymous: blotter.isAnonymous,
      date: new Date(blotter.dateOfMeeting).toISOString().slice(0, 10),
      time: blotter.mediationTime,
      slot: getMediationSlot(blotter.mediationTime, blotter.dateOfMeeting),
      status: blotter.status,
      priority: blotter.priority,
      type: 'mediation'
    }));

    res.json({
      success: true,
      message: 'Scheduled mediations retrieved successfully',
      data: events
    });
  } catch (error) {
    console.error('Error fetching scheduled mediations:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch scheduled mediations',
      error: error.message
    });
  }
});

// @desc    Get blotter by ID
// @route   GET /api/blotters/:id
// @access  Private (Admin)
router.get('/:id', protectAdmin, async (req, res) => {
  try {
    const blotter = await Blotter.findOne({ _id: req.params.id, isDeleted: false })
      .populate('defendantUser', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .populate('complainantUser', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .populate({
        path: 'sourceComplaint',
        populate: {
          path: 'user',
          select: 'firstName lastName email phoneNumber address isVerified verificationStatus'
        }
      });

    if (!blotter) {
      return res.status(404).json({
        success: false,
        message: 'Blotter not found'
      });
    }

    res.json({
      success: true,
      message: 'Blotter retrieved successfully',
      data: blotter
    });
  } catch (error) {
    console.error('Error fetching blotter:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch blotter',
      error: error.message
    });
  }
});

// @desc    Create a new blotter
// @route   POST /api/blotters
// @access  Private (Admin)
router.post('/', protectAdmin, [
  body('caseNumber').notEmpty().withMessage('Case number is required'),
  body('complainant').notEmpty().withMessage('Complainant name is required'),
  body('respondent').notEmpty().withMessage('Respondent name is required'),
  body('description').notEmpty().withMessage('Description is required'),
  body('status').isIn(['new', 'ongoing', 'ongoing-2nd', 'ongoing-3rd', 'no-show', 'resolved', 'certificate-action']).withMessage('Invalid status')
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

    const { caseNumber, complainant, respondent, description, status, caseType, mediationCount } = req.body;

    const blotter = new Blotter({
      caseNumber,
      complainant,
      respondent,
      description,
      status,
      caseType: caseType || 'regular',
      mediationCount: mediationCount || 0,
      activityHistory: [{
        action: 'Blotter logged',
        status,
        createdAt: new Date()
      }],
      createdBy: req.admin._id,
      activityHistory: [{
        action: 'Blotter created',
        status,
        details: 'Created through blotter management.',
        actorName: [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(' ') || 'Admin',
        createdAt: new Date()
      }],
      createdAt: new Date()
    });

    await blotter.save();

    if (blotter.defendantUser) {
      await createNotification({
        recipient: blotter.defendantUser,
        ...getReceivedNotification(blotter)
      });
    }

    res.status(201).json({
      success: true,
      message: 'Blotter created successfully',
      data: blotter
    });
  } catch (error) {
    console.error('Error creating blotter:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create blotter',
      error: error.message
    });
  }
});

// @desc    Update blotter
// @route   PUT /api/blotters/:id
// @access  Private (Admin)
router.put('/:id', protectAdmin, async (req, res) => {
  try {
    const {
      caseNumber,
      complainant,
      respondent,
      description,
      status,
      isForKpMediation,
      mediationCount,
      documentation,
      mediationDate,
      mediationTime,
      scheduledMediationNumber,
      rescheduleMediation,
      pangkatMembers,
      defendantId,
      defendantAccountNotFound,
      defendantAccountResolution,
      manualDefendantEntry,
      defendantFirstName,
      defendantLastName,
      defendantAddress,
      defendantPhoneNumber,
      defendantRelationship,
      subpoenaEnabled,
      documentType,
      subpoenaSubject,
      subpoenaBody,
      complainantEmail,
      defendantEmail,
      sendSubpoenaEmail
    } = req.body;

    if (status === 'lupon') {
      const memberNames = pangkatMembers && typeof pangkatMembers === 'object'
        ? [pangkatMembers.member1, pangkatMembers.member2, pangkatMembers.member3]
        : [];

      if (memberNames.some((name) => typeof name !== 'string' || !name.trim())) {
        return res.status(400).json({
          success: false,
          message: 'Please provide all three Pangkat Tagapagkasundo member names.'
        });
      }
    }

    if (rescheduleMediation !== undefined && typeof rescheduleMediation !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'Reschedule indicator must be a boolean'
      });
    }

    let blotter = await Blotter.findOne({ _id: req.params.id, isDeleted: false });

    if (!blotter) {
      return res.status(404).json({
        success: false,
        message: 'Blotter not found'
      });
    }

    if (status === 'recorded') {
      if (!isEligibleForRecordPurposeAction(blotter)) {
        return res.status(400).json({
          success: false,
          message: 'Only new app blotters confirmed as record-purpose cases can be recorded'
        });
      }

      if (typeof documentation !== 'string' || !documentation.trim()) {
        return res.status(400).json({
          success: false,
          message: 'Documentation is required to record this blotter'
        });
      }
    }

    if (defendantAccountNotFound !== undefined && typeof defendantAccountNotFound !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'Defendant account status must be a boolean'
      });
    }
    if (manualDefendantEntry !== undefined && typeof manualDefendantEntry !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'Manual defendant entry indicator must be a boolean'
      });
    }
    if (isForKpMediation !== undefined && typeof isForKpMediation !== 'boolean') {
      return res.status(400).json({
        success: false,
        message: 'Filing purpose must be a boolean'
      });
    }
    const validDefendantAccountResolutions = [
      'no-matching-account',
      'complainant-supplied-info',
      'manually-entered'
    ];
    if (
      defendantAccountResolution !== undefined
      && defendantAccountResolution !== null
      && !validDefendantAccountResolutions.includes(defendantAccountResolution)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Select a valid defendant account resolution'
      });
    }
    if (
      defendantAccountResolution
      && defendantAccountNotFound !== undefined
      && defendantAccountNotFound !== (defendantAccountResolution === 'no-matching-account')
    ) {
      return res.status(400).json({
        success: false,
        message: 'Defendant account resolution values cannot conflict'
      });
    }

    const correctLegacyFilingPurpose = isLegacyFilingPurposeCorrection({
      blotter,
      status,
      requestedPurpose: isForKpMediation
    });
    if (isForKpMediation !== undefined && !correctLegacyFilingPurpose) {
      return res.status(400).json({
        success: false,
        message: 'Filing purpose can only be corrected for a new app blotter when it matches the selected action.'
      });
    }

    const effectiveFilingPurpose = correctLegacyFilingPurpose
      ? isForKpMediation
      : blotter.isForKpMediation;
    if (
      blotter.status === 'new'
      && ((effectiveFilingPurpose && status === 'ongoing-no-mediation')
        || (!effectiveFilingPurpose && status === 'ongoing'))
    ) {
      return res.status(400).json({
        success: false,
        message: effectiveFilingPurpose
          ? 'This blotter must be scheduled for mediation.'
          : 'This blotter must be scheduled for a visit.'
      });
    }
    if (correctLegacyFilingPurpose) {
      blotter.isForKpMediation = isForKpMediation;
      blotter.filingPurposeRecorded = true;
    }

    let selectedDefendant = null;
    const previousDefendantUser = blotter.defendantUser ? blotter.defendantUser.toString() : null;
    const previousDefendantAccountResolution = blotter.defendantAccountResolution
      || (blotter.defendantAccountNotFound ? 'no-matching-account' : null);
    const previousStatus = blotter.status;
    if (defendantId) {
      selectedDefendant = await User.findOne({
        _id: defendantId,
        $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
      });

      if (!selectedDefendant) {
        return res.status(404).json({
          success: false,
          message: 'Defendant account not found'
        });
      }
    }

    const selectedAccountResolution = defendantAccountResolution
      || (defendantAccountNotFound === true ? 'no-matching-account' : null);
    const hasConfirmedNoLinkedDefendant = validDefendantAccountResolutions.includes(selectedAccountResolution);
    const manualDefendantDetails = {
      firstName: typeof defendantFirstName === 'string' ? defendantFirstName.trim() : '',
      lastName: typeof defendantLastName === 'string' ? defendantLastName.trim() : '',
      address: typeof defendantAddress === 'string' ? defendantAddress.trim() : '',
      phoneNumber: typeof defendantPhoneNumber === 'string' ? defendantPhoneNumber.trim() : '',
      relationship: typeof defendantRelationship === 'string' ? defendantRelationship.trim() : ''
    };
    if (manualDefendantEntry === true) {
      if (
        blotter.status !== 'new'
        || !blotter.isForKpMediation
        || status !== 'ongoing'
        || Boolean(defendantId)
        || Boolean(blotter.defendantUser)
        || selectedAccountResolution !== 'manually-entered'
      ) {
        return res.status(400).json({
          success: false,
          message: 'Manual defendant details can only be saved for a new mediation blotter without an attached account'
        });
      }
      if (
        !manualDefendantDetails.firstName
        || !manualDefendantDetails.lastName
        || !manualDefendantDetails.address
        || !manualDefendantDetails.relationship
      ) {
        return res.status(400).json({
          success: false,
          message: 'Enter the defendant’s first name, last name, address, and relationship'
        });
      }
      if (
        manualDefendantDetails.firstName.length > 100
        || manualDefendantDetails.lastName.length > 100
        || manualDefendantDetails.address.length > 500
        || manualDefendantDetails.phoneNumber.length > 40
        || manualDefendantDetails.relationship.length > 150
      ) {
        return res.status(400).json({
          success: false,
          message: 'One or more defendant details exceed the allowed length'
        });
      }
    } else if (selectedAccountResolution === 'manually-entered') {
      return res.status(400).json({
        success: false,
        message: 'Select manual defendant entry and provide the defendant details'
      });
    }
    if (
      hasConfirmedNoLinkedDefendant
      && (
        blotter.status !== 'new'
        || !blotter.isForKpMediation
        || status !== 'ongoing'
        || Boolean(defendantId)
        || Boolean(blotter.defendantUser)
      )
    ) {
      return res.status(400).json({
        success: false,
        message: 'A defendant account resolution can only be selected for a new mediation blotter without an attached account'
      });
    }

    if (
      status === 'ongoing'
      && !(selectedDefendant || blotter.defendantUser || hasConfirmedNoLinkedDefendant)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Please attach a defendant account before scheduling 1st mediation'
      });
    }

    const nextStatus = status || blotter.status;
    const isMediationStatus = ['ongoing', 'ongoing-2nd', 'ongoing-3rd', 'lupon'].includes(nextStatus);
    const hasRequestedMeetingDate = mediationDate !== undefined && mediationDate !== null && mediationDate !== '';
    const requestedMeetingDate = hasRequestedMeetingDate
      ? normalizeMediationDate(mediationDate)
      : normalizeMediationDate(blotter.dateOfMeeting);
    const requestedTimeSlot = mediationTime || blotter.mediationTime;
    const isSchedulingUpdate = mediationDate !== undefined || mediationTime !== undefined || status !== undefined;
    const parsedScheduledMediationNumber = scheduledMediationNumber === undefined
      || scheduledMediationNumber === null
      || scheduledMediationNumber === ''
      ? null
      : Number(scheduledMediationNumber);
    const hasSubmittedMediationNumber = scheduledMediationNumber !== undefined
      && scheduledMediationNumber !== null
      && scheduledMediationNumber !== '';

    if (
      hasSubmittedMediationNumber
      && (!Number.isSafeInteger(parsedScheduledMediationNumber) || parsedScheduledMediationNumber < 1)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Mediation schedule must be a positive whole number'
      });
    }

    if (hasRequestedMeetingDate && !requestedMeetingDate) {
      return res.status(400).json({
        success: false,
        message: 'Mediation date must be valid'
      });
    }

    if (
      isMediationStatus
      && isSchedulingUpdate
      && requestedMeetingDate
      && !MEDIATION_TIME_SLOTS.includes(requestedTimeSlot)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Select an available 9:00 AM or 1:00 PM mediation slot'
      });
    }

    if (
      isMediationStatus
      && hasRequestedMeetingDate
      && !hasSubmittedMediationNumber
    ) {
      return res.status(400).json({
        success: false,
        message: 'Select which mediation schedule is being set'
      });
    }

    const nextScheduledMediationNumber = nextStatus === 'ongoing-no-mediation'
      ? null
      : hasSubmittedMediationNumber
        ? parsedScheduledMediationNumber
        : blotter.scheduledMediationNumber;
    const resolvedFirstMediationScheduledDate = resolveFirstMediationScheduledDate({
      firstMediationScheduledDate: blotter.firstMediationScheduledDate,
      currentScheduledMediationNumber: blotter.scheduledMediationNumber,
      currentDateOfMeeting: blotter.dateOfMeeting,
      nextScheduledMediationNumber,
      nextDateOfMeeting: hasRequestedMeetingDate ? requestedMeetingDate : blotter.dateOfMeeting
    }) || resolveFirstMediationDateFromHistory(blotter.activityHistory);
    const firstMediationScheduledDate = resolvedFirstMediationScheduledDate
      || (
        !blotter.firstMediationScheduledDate
        && !blotter.scheduledMediationNumber
        && !blotter.dateOfMeeting
        && requestedMeetingDate
          ? requestedMeetingDate
          : null
      );

    const isMediationSchedulingAction = hasRequestedMeetingDate
      || rescheduleMediation === true
      || (hasSubmittedMediationNumber && parsedScheduledMediationNumber !== blotter.scheduledMediationNumber)
      || (status && status !== previousStatus && isMediationStatus && status !== 'lupon');
    const mediationNumberToValidate = hasSubmittedMediationNumber
      ? parsedScheduledMediationNumber
      : blotter.scheduledMediationNumber;

    if (
      isMediationSchedulingAction
      && isMediationStatus
      && nextStatus !== 'lupon'
    ) {
      if (!hasRequestedMeetingDate || !requestedMeetingDate) {
        return res.status(400).json({
          success: false,
          message: 'Select a mediation date'
        });
      }

      if (!hasSubmittedMediationNumber) {
        return res.status(400).json({
          success: false,
          message: 'Select which mediation schedule is being set'
        });
      }

      if (!MEDIATION_TIME_SLOTS.includes(mediationTime)) {
        return res.status(400).json({
          success: false,
          message: 'Select an available 9:00 AM or 1:00 PM mediation slot'
        });
      }
    }

    if (
      isMediationSchedulingAction
      && isMediationStatus
      && nextStatus !== 'lupon'
      && mediationNumberToValidate > 1
    ) {
      if (!requestedMeetingDate) {
        return res.status(400).json({
          success: false,
          message: 'Select a mediation date within 15 days of the 1st mediation'
        });
      }

      if (!firstMediationScheduledDate) {
        return res.status(400).json({
          success: false,
          message: 'The 1st mediation date is missing; schedule or reschedule the 1st mediation before continuing'
        });
      }

      if (!isWithinMediationWindow(firstMediationScheduledDate, requestedMeetingDate)) {
        return res.status(400).json({
          success: false,
          message: 'Mediation dates must be on or after the 1st mediation and within 15 days of it'
        });
      }
    }

    if (isMediationStatus && isSchedulingUpdate && requestedMeetingDate && requestedTimeSlot) {
      const conflictingBlotter = await findBookedMediationSlot(
        Blotter,
        requestedMeetingDate,
        requestedTimeSlot,
        blotter._id
      );

      if (conflictingBlotter) {
        const timeLabel = requestedTimeSlot === '09:00' ? '9:00 AM' : '1:00 PM';
        return res.status(409).json({
          success: false,
          message: `The ${timeLabel} mediation slot is already booked for this date. Please choose another slot or date.`,
          data: { caseNumber: conflictingBlotter.caseNumber }
        });
      }
    }

    // Update fields
    blotter.activityHistory = Array.isArray(blotter.activityHistory) ? blotter.activityHistory : [];
    const actorName = [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(' ') || 'Admin';
    const updatedFields = [
      [caseNumber, blotter.caseNumber, 'case number'],
      [complainant, blotter.complainant, 'complainant'],
      [respondent, blotter.respondent, 'respondent'],
      [description, blotter.description, 'incident description']
    ]
      .filter(([nextValue, currentValue]) => nextValue && nextValue !== currentValue)
      .map(([, , label]) => label);
    if (mediationCount !== undefined && mediationCount !== blotter.mediationCount) {
      updatedFields.push('mediation count');
    }
    if (updatedFields.length > 0) {
      blotter.activityHistory.push({
        action: 'Blotter details updated',
        status: blotter.status,
        details: `Updated: ${updatedFields.join(', ')}.`,
        actorName,
        createdAt: new Date()
      });
    }
    blotter.firstMediationScheduledDate = firstMediationScheduledDate;
    if (caseNumber) blotter.caseNumber = caseNumber;
    if (complainant) blotter.complainant = complainant;
    if (respondent) blotter.respondent = respondent;
    if (description) blotter.description = description;
    if (status) {
      blotter.status = status;
      const statusActions = {
        new: 'Blotter submitted',
        ongoing: 'Mediation scheduled',
        'ongoing-no-mediation': 'Visit scheduled',
        'ongoing-2nd': '2nd Mediation scheduled',
        'ongoing-3rd': '3rd Mediation scheduled',
        resolved: 'Marked as resolved',
        'no-show': 'Marked as No Show',
        'certificate-action': 'Certificate to File Action',
        recorded: 'Recorded for Record Purposes',
        lupon: 'Endorsed to Pangkat Tagapagkasundo'
      };
      if (previousStatus !== status) {
        blotter.activityHistory.push({
          action: isMediationStatus && parsedScheduledMediationNumber > 0
            ? `${getMediationNumberLabel(parsedScheduledMediationNumber)} scheduled`
            : statusActions[status] || 'Blotter status updated',
          status,
          actorName,
          createdAt: new Date()
        });
      }
      if (status === 'lupon') {
        blotter.pangkatMembers = {
          member1: pangkatMembers.member1.trim(),
          member2: pangkatMembers.member2.trim(),
          member3: pangkatMembers.member3.trim()
        };
      }
      // Update mediation count if moving to 2nd mediation
      if (status === 'ongoing-2nd') {
        blotter.mediationCount = (blotter.mediationCount || 0) + 1;
      }
    }
    if (mediationCount !== undefined) blotter.mediationCount = mediationCount;
    if (typeof documentation === 'string' && documentation.trim()) {
      const savedAt = new Date();
      appendBlotterNote(blotter, documentation, savedAt);
      blotter.activityHistory.push({
        action: 'Documentation updated',
        status: blotter.status,
        details: 'Admin documentation was saved to Notes History.',
        actorName,
        createdAt: savedAt
      });
    }

    if (mediationDate || mediationTime || parsedScheduledMediationNumber) {
      if (mediationDate) {
        blotter.dateOfMeeting = requestedMeetingDate;
      }
      if (status !== 'lupon' || rescheduleMediation) {
        const activityMediationNumber = rescheduleMediation
          ? blotter.scheduledMediationNumber || parsedScheduledMediationNumber
          : parsedScheduledMediationNumber;
        const mediationDescription = activityMediationNumber
          ? rescheduleMediation
            ? `${nextStatus === 'ongoing-no-mediation' ? 'Meeting' : 'Mediation'}: ${getMediationNumberLabel(activityMediationNumber)}`
            : getMediationNumberLabel(activityMediationNumber)
          : '';
        blotter.activityHistory.push({
          action: getMediationScheduleActivityLabel(rescheduleMediation),
          status: blotter.status,
          details: [
            mediationDescription,
            requestedMeetingDate
              ? `${rescheduleMediation ? 'Rescheduled to' : 'Date'}: ${requestedMeetingDate.toISOString().slice(0, 10)}`
              : '',
            mediationTime ? `Time: ${mediationTime}` : ''
          ].filter(Boolean).join(' · '),
          actorName,
          createdAt: new Date()
        });
      }
    }

    if (mediationTime) {
      blotter.mediationTime = mediationTime;
    }
    if (nextStatus === 'ongoing-no-mediation') {
      blotter.scheduledMediationNumber = undefined;
    } else if (parsedScheduledMediationNumber) {
      blotter.scheduledMediationNumber = parsedScheduledMediationNumber;
    }

    if (selectedDefendant) {
      blotter.defendantUser = selectedDefendant._id;
      blotter.defendantAccountNotFound = false;
      blotter.defendantAccountResolution = null;
      if (String(previousDefendantUser || '') !== String(selectedDefendant._id)) {
        blotter.activityHistory.push({
          action: previousDefendantUser ? 'Defendant changed' : 'Defendant attached',
          status: blotter.status,
          actorName,
          createdAt: new Date()
        });
      }
      const defendantFullName = `${selectedDefendant.firstName || ''} ${selectedDefendant.lastName || ''}`.trim();
      if (defendantFullName) {
        blotter.respondent = defendantFullName;
        blotter.respondentName = defendantFullName;
      }
      blotter.respondentFirstName = selectedDefendant.firstName || '';
      blotter.respondentLastName = selectedDefendant.lastName || '';
      blotter.respondentAddress = formatAddress(selectedDefendant.address);
      blotter.respondentContactNumber = selectedDefendant.phoneNumber || '';
      blotter.respondentIdentificationDescription = '';
      blotter.isDefendantManuallyEntered = false;
      blotter.isDefendantIdentityUnknown = false;
    } else if (hasConfirmedNoLinkedDefendant) {
      blotter.defendantAccountResolution = selectedAccountResolution;
      blotter.defendantAccountNotFound = selectedAccountResolution === 'no-matching-account';
      if (manualDefendantEntry === true) {
        const manualDefendantName = `${manualDefendantDetails.firstName} ${manualDefendantDetails.lastName}`;
        const manualDetailsChanged = (
          blotter.respondentFirstName !== manualDefendantDetails.firstName
          || blotter.respondentLastName !== manualDefendantDetails.lastName
          || blotter.respondentAddress !== manualDefendantDetails.address
          || blotter.respondentContactNumber !== manualDefendantDetails.phoneNumber
          || blotter.respondentRelationship !== manualDefendantDetails.relationship
        );
        blotter.respondent = manualDefendantName;
        blotter.respondentName = manualDefendantName;
        blotter.respondentFirstName = manualDefendantDetails.firstName;
        blotter.respondentLastName = manualDefendantDetails.lastName;
        blotter.respondentAddress = manualDefendantDetails.address;
        blotter.respondentContactNumber = manualDefendantDetails.phoneNumber;
        blotter.respondentRelationship = manualDefendantDetails.relationship;
        blotter.respondentIdentificationDescription = '';
        blotter.isDefendantManuallyEntered = true;
        blotter.isDefendantIdentityUnknown = false;
        if (previousDefendantAccountResolution !== selectedAccountResolution || manualDetailsChanged) {
          blotter.activityHistory.push({
            action: previousDefendantAccountResolution === selectedAccountResolution
              ? 'Manual defendant information updated'
              : 'Defendant information entered manually',
            status: blotter.status,
            details: 'Defendant details were recorded without linking an account.',
            actorName,
            createdAt: new Date()
          });
        }
      } else if (previousDefendantAccountResolution !== selectedAccountResolution) {
        const isNoMatch = selectedAccountResolution === 'no-matching-account';
        blotter.activityHistory.push({
          action: isNoMatch
            ? 'No matching defendant account found'
            : 'Complainant-supplied respondent information used',
          status: blotter.status,
          details: isNoMatch
            ? 'Mediation was scheduled without linking a defendant account because no matching account was found.'
            : 'Mediation was scheduled using complainant-supplied respondent details without linking a defendant account.',
          actorName,
          createdAt: new Date()
        });
      }
      if (manualDefendantEntry !== true) {
        blotter.isDefendantManuallyEntered = false;
        blotter.isDefendantIdentityUnknown = false;
      }
    }

    const hasDocumentPayload =
      subpoenaEnabled || subpoenaSubject || subpoenaBody || complainantEmail || defendantEmail;

    if (hasDocumentPayload) {
      if (
        (subpoenaSubject !== undefined && subpoenaSubject !== null && typeof subpoenaSubject !== 'string')
        || (subpoenaBody !== undefined && subpoenaBody !== null && typeof subpoenaBody !== 'string')
      ) {
        return res.status(400).json({
          success: false,
          message: 'Document subject and content must be text.'
        });
      }
      if (
        typeof subpoenaBody === 'string'
        && subpoenaBody.trim()
        && (
          subpoenaBody.length > 50000
          || (typeof subpoenaSubject === 'string' && subpoenaSubject.length > 200)
        )
      ) {
        return res.status(400).json({
          success: false,
          message: 'The document subject or content exceeds the allowed length.'
        });
      }

      const savedDocumentType = status === 'certificate-action'
        ? 'certificate_to_file_action'
        : documentType || 'subpoena';
      const documentTemplate = typeof subpoenaBody === 'string' && subpoenaBody.trim()
        ? await getActiveDocumentTemplate(savedDocumentType)
        : null;
      if (typeof subpoenaBody === 'string' && subpoenaBody.trim() && !documentTemplate) {
        return res.status(400).json({
          success: false,
          message: 'Select an active document template before saving its content.'
        });
      }

      const cleanComplainantEmail = complainantEmail === undefined
        ? blotter.subpoena?.complainantEmail
        : normalizeEmail(complainantEmail);
      const cleanDefendantEmail = defendantEmail === undefined
        ? blotter.subpoena?.defendantEmail || selectedDefendant?.email || ''
        : normalizeEmail(defendantEmail);
      const isCertificateDocumentUpdate = savedDocumentType === 'certificate_to_file_action';
      const isLegacyDocument = ['subpoena', 'certificate_to_file_action'].includes(savedDocumentType);
      const documentName = documentTemplate?.name || 'Document';

      blotter.activityHistory.push({
        action: isCertificateDocumentUpdate
          ? 'Certificate to File Action updated'
          : savedDocumentType === 'subpoena'
            ? 'Subpoena details updated'
            : `${documentName} content updated`,
        status: blotter.status,
        details: isCertificateDocumentUpdate
          ? 'Certificate content was saved separately from case documentation.'
          : savedDocumentType === 'subpoena'
            ? 'Subpoena delivery details were updated.'
            : 'Generated document content was saved separately from case documentation.',
        actorName,
        createdAt: new Date()
      });

      if (isLegacyDocument) {
        blotter.subpoena = {
          ...(blotter.subpoena || {}),
          subject: subpoenaSubject || blotter.subpoena?.subject || '',
          body: subpoenaBody || blotter.subpoena?.body || '',
          complainantEmail: cleanComplainantEmail || undefined,
          defendantEmail: cleanDefendantEmail || undefined
        };
      }

      if (typeof subpoenaBody === 'string' && subpoenaBody.trim()) {
        saveGeneratedDocumentDraft(blotter, {
          filename: `${blotter.caseNumber}_${savedDocumentType}.html`,
          documentType: savedDocumentType,
          subject: subpoenaSubject || (isLegacyDocument ? blotter.subpoena.subject : ''),
          body: subpoenaBody,
          generatedAt: new Date()
        });
      }
    }
    
    blotter.updatedAt = new Date();
    blotter.updatedBy = req.admin ? req.admin._id : undefined;

    // Track resolution if moving to resolved or closed status
    if (status === 'resolved' || status === 'no-show' || status === 'certificate-action' || status === 'recorded' || status === 'lupon') {
      blotter.resolvedAt = new Date();
      if (status === 'resolved' && documentation) {
        blotter.resolution = documentation;
      }
    }

    let subpoenaEmailResult = null;
    if (sendSubpoenaEmail) {
      if (!selectedDefendant && blotter.defendantUser) {
        selectedDefendant = await User.findOne({
          _id: blotter.defendantUser,
          $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
        });
      }

      const recipients = [
        normalizeEmail(complainantEmail || blotter.subpoena?.complainantEmail),
        normalizeEmail(defendantEmail || blotter.subpoena?.defendantEmail || selectedDefendant?.email)
      ].filter(Boolean);
      const complainantRecipient = normalizeEmail(complainantEmail || blotter.subpoena?.complainantEmail);
      const defendantRecipient = normalizeEmail(defendantEmail || blotter.subpoena?.defendantEmail || selectedDefendant?.email);
      const recipientTypes = [
        ...(recipients.includes(complainantRecipient) ? ['complainant'] : []),
        ...(recipients.includes(defendantRecipient) ? ['defendant'] : [])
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
            message: 'SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM_EMAIL in server/.env.'
          };
          blotter.subpoena = {
            ...(blotter.subpoena || {}),
            sendError: subpoenaEmailResult.message
          };
        } else {
          try {
            const templateValues = {
              caseNumber: blotter.caseNumber,
              complainantName: blotter.complainant,
              defendantName: selectedDefendant ? `${selectedDefendant.firstName || ''} ${selectedDefendant.lastName || ''}`.trim() : (blotter.respondent || 'Defendant'),
              scheduleDate: blotter.dateOfMeeting ? new Date(blotter.dateOfMeeting).toLocaleDateString() : '',
              scheduleTime: blotter.mediationTime || '',
              today: new Date().toLocaleDateString(),
              logoHtml: ''
            };

            const rawBodyTemplate = subpoenaBody || blotter.subpoena?.body || 'Please see subpoena details from BarangayConnect admin.';
            const renderedBody = renderTemplate(rawBodyTemplate, templateValues);

            const mailSettings = await getMailSettingsResponse();

            await transport.sendMail({
              from: mailSettings.smtpFromEmail || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER,
              to: recipients.join(', '),
              subject: subpoenaSubject || blotter.subpoena?.subject || `Subpoena Notice - ${blotter.caseNumber}`,
              text: isHtmlTemplate(rawBodyTemplate) ? renderedBody.replace(/<[^>]*>/g, ' ') : renderedBody,
              html: buildTemplateHtml(rawBodyTemplate, renderedBody)
            });

            const sentAt = new Date();
            const documentRecord = {
              filename: `${blotter.caseNumber}_subpoena.html`,
              resourceType: 'document',
              documentType: 'subpoena',
              subject: subpoenaSubject || blotter.subpoena?.subject || `Subpoena Notice - ${blotter.caseNumber}`,
              body: renderedBody,
              sentTo: recipients,
              recipientTypes,
              sentAt,
              archiveStatus: 'unavailable'
            };

            // Archive a downloadable copy when Cloudinary is available.
            try {
              const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"><title>Subpoena - ${blotter.caseNumber}</title></head><body><div style="position:relative;padding:12px;">${renderedBody}</div></body></html>`;
              const uploadResult = await new Promise((resolve, reject) => {
                const uploadStream = cloudinary.uploader.upload_stream(
                  {
                    resource_type: 'raw',
                    folder: 'barangay-connect/documents',
                    public_id: `${blotter.caseNumber}_subpoena_${Date.now()}`,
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
                  filename: `${blotter.caseNumber}_subpoena.html`,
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
              console.error('Error uploading subpoena document:', uploadErr);
            }
            recordGeneratedDocumentSend(blotter, documentRecord, rawBodyTemplate);

            blotter.subpoena = {
              ...(blotter.subpoena || {}),
              sentAt,
              sentTo: recipients,
              recipientTypes,
              sendError: undefined
            };
            blotter.activityHistory.push({
              action: 'Subpoena sent by email',
              status: blotter.status,
              details: `Sent to ${recipients.length} recipient(s).`,
              actorName,
              createdAt: new Date()
            });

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

            subpoenaEmailResult = {
              success: false,
              message: mailError.message
            };
          }
        }
      }
    }

    await blotter.save();
    blotter = await Blotter.findById(blotter._id)
      .populate('defendantUser', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .populate('complainantUser', 'firstName lastName email phoneNumber address isVerified verificationStatus')
      .populate({
        path: 'sourceComplaint',
        populate: {
          path: 'user',
          select: 'firstName lastName email phoneNumber address isVerified verificationStatus'
        }
      });

    try {
      const recipients = await resolveBlotterRecipients(blotter);
      if (recipients.length > 0 && (previousStatus !== blotter.status || rescheduleMediation)) {
        await createNotifications(recipients, {
          ...getStatusNotification(blotter, { rescheduled: rescheduleMediation }),
          metadata: {
            blotterId: blotter._id,
            caseNumber: blotter.caseNumber,
            status: blotter.status,
            dateOfMeeting: blotter.dateOfMeeting || null,
            mediationTime: blotter.mediationTime || null,
            scheduledMediationNumber: blotter.scheduledMediationNumber || null,
            rescheduled: rescheduleMediation === true
          }
        });
      }

      if (selectedDefendant && selectedDefendant._id.toString() !== previousDefendantUser) {
        await createNotification({
          recipient: selectedDefendant._id,
          ...getReceivedNotification(blotter)
        });
      }
    } catch (notificationError) {
      console.error('Error sending blotter notifications:', notificationError);
    }

    res.json({
      success: true,
      message: 'Blotter updated successfully',
      data: {
        blotter,
        subpoenaEmailResult
      }
    });
  } catch (error) {
    console.error('Error updating blotter:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to update blotter',
      error: error.message
    });
  }
});

router.post('/:id/generated-documents/print', protectAdmin, async (req, res) => {
  try {
    const { documentType, subject, body } = req.body;
    if (!await getActiveDocumentTemplate(documentType)) {
      return res.status(400).json({
        success: false,
        message: 'Select an active document template.'
      });
    }
    if (typeof body !== 'string' || !body.trim() || body.length > 50000) {
      return res.status(400).json({
        success: false,
        message: 'Document content is required and must not exceed 50000 characters.'
      });
    }
    if (typeof subject === 'string' && subject.length > 200) {
      return res.status(400).json({
        success: false,
        message: 'Document subject must not exceed 200 characters.'
      });
    }

    const blotter = await Blotter.findOne({ _id: req.params.id, isDeleted: false });
    if (!blotter) {
      return res.status(404).json({
        success: false,
        message: 'Blotter not found'
      });
    }

    const printedAt = new Date();
    const document = markGeneratedDocumentPrinted(blotter, {
      documentType,
      subject: typeof subject === 'string' ? subject : '',
      body,
      printedAt
    });
    if (!document) {
      return res.status(409).json({
        success: false,
        message: 'Unable to save the printed document record.'
      });
    }

    await blotter.save();
    res.json({
      success: true,
      message: 'Document print status recorded.',
      data: { document }
    });
  } catch (error) {
    console.error('Error recording generated document print:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to record generated document print status.',
      error: error.message
    });
  }
});

// @desc    Send an active document template by email for an existing blotter
// @route   POST /api/blotters/generated-document-email
// @access  Private (Admin)
router.post('/generated-document-email', protectAdmin, async (req, res) => {
  try {
    const {
      caseNumber,
      documentType,
      subject,
      body,
      recipientTypes,
      complainantEmail,
      defendantEmail
    } = req.body;

    if (!caseNumber || typeof subject !== 'string' || !subject.trim() || typeof body !== 'string' || !body.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Case number, document subject, and content are required.'
      });
    }
    if (subject.length > 200 || body.length > 50000) {
      return res.status(400).json({
        success: false,
        message: 'The document subject or content exceeds the allowed length.'
      });
    }

    const documentTemplate = await getActiveDocumentTemplate(documentType);
    if (!documentTemplate) {
      return res.status(400).json({
        success: false,
        message: 'Select an active document template.'
      });
    }

    const blotter = await Blotter.findOne({
      caseNumber,
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
    })
      .populate('complainantUser', 'firstName lastName email phoneNumber address')
      .populate('defendantUser', 'firstName lastName email phoneNumber address');
    if (!blotter) {
      return res.status(404).json({
        success: false,
        message: 'Blotter not found with the provided case number.'
      });
    }

    const resolvedComplainantEmail = typeof complainantEmail === 'string'
      ? complainantEmail
      : blotter.complainantUser?.email || blotter.subpoena?.complainantEmail || '';
    const resolvedDefendantEmail = typeof defendantEmail === 'string'
      ? defendantEmail
      : blotter.defendantUser?.email || blotter.respondentEmail || blotter.subpoena?.defendantEmail || '';
    const recipientsResult = resolveDocumentRecipients({
      recipientTypes,
      complainantEmail: resolvedComplainantEmail,
      defendantEmail: resolvedDefendantEmail
    });
    if (recipientsResult.error) {
      return res.status(400).json({
        success: false,
        message: recipientsResult.error
      });
    }

    const transport = await getMailTransport();
    if (!transport) {
      return res.status(500).json({
        success: false,
        message: 'SMTP is not configured. Configure mail settings before sending this document.'
      });
    }

    const defendantName = [blotter.defendantUser?.firstName, blotter.defendantUser?.lastName]
      .filter(Boolean)
      .join(' ') || blotter.respondent || 'Defendant';
    const mediationNumber = Number(blotter.scheduledMediationNumber) || 1;
    const templateValues = {
      caseNumber: blotter.caseNumber,
      complainantName: blotter.complainant || 'Complainant',
      defendantName,
      complainantAddress: formatAddress(blotter.complainantUser?.address) || blotter.complainantAddress || '',
      defendantAddress: formatAddress(blotter.defendantUser?.address)
        || blotter.defendantAddress
        || blotter.respondentAddress
        || '',
      complainantEmail: recipientsResult.recipientTypes.includes('complainant')
        ? normalizeEmail(resolvedComplainantEmail)
        : blotter.complainantUser?.email || '',
      defendantEmail: recipientsResult.recipientTypes.includes('defendant')
        ? normalizeEmail(resolvedDefendantEmail)
        : blotter.defendantUser?.email || blotter.respondentEmail || '',
      complainantPhone: blotter.complainantUser?.phoneNumber || blotter.complainantContactNumber || '',
      defendantPhone: blotter.defendantUser?.phoneNumber || blotter.respondentContactNumber || '',
      scheduleDate: blotter.dateOfMeeting ? new Date(blotter.dateOfMeeting).toLocaleDateString() : '',
      scheduleTime: blotter.mediationTime || '',
      mediationNumber,
      mediationNumberLabel: getMediationNumberLabel(mediationNumber),
      today: new Date().toLocaleDateString(),
      todayDate: new Date().toLocaleDateString(),
      remarks: '',
      logoHtml: documentTemplate.headerImageUrl
        ? `<img src="${escapeHtml(documentTemplate.headerImageUrl)}" alt="${escapeHtml(documentTemplate.headerImageAlt || documentTemplate.name || 'Document logo')}" style="max-height:90px;max-width:260px;object-fit:contain;display:inline-block;" />`
        : ''
    };
    const renderedSubject = renderTemplate(subject.trim(), templateValues);
    const renderedBody = renderTemplate(body, templateValues);
    const mailSettings = await getMailSettingsResponse();
    const documentName = documentTemplate.name || 'Document';
    const documentHtml = buildTemplateHtml(body, renderedBody);

    await transport.sendMail({
      from: mailSettings.smtpFromEmail || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER,
      to: recipientsResult.recipients[0],
      bcc: recipientsResult.recipients.slice(1),
      subject: renderedSubject,
      text: `${documentName}\n${renderedSubject}\nCase Number: ${blotter.caseNumber}\n\n${renderedBody.replace(/<[^>]*>/g, ' ')}`,
      html: `<div style="font-family:Arial,sans-serif;line-height:1.5;">
        <h2>${escapeHtml(documentName)}</h2>
        <h3>${escapeHtml(renderedSubject)}</h3>
        <p>Case Number: ${escapeHtml(blotter.caseNumber)}</p>
        <div>${documentHtml}</div>
      </div>`
    });

    const sentAt = new Date();
    const safeCaseNumber = String(blotter.caseNumber).replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = `${safeCaseNumber}_${documentType}.html`;
    const documentRecord = {
      filename,
      resourceType: 'document',
      documentType,
      subject: renderedSubject,
      body: renderedBody,
      sentTo: recipientsResult.recipients,
      recipientTypes: recipientsResult.recipientTypes,
      sentAt,
      archiveStatus: 'unavailable'
    };
    const archiveBody = isHtmlTemplate(body)
      ? renderedBody
      : `<pre style="font-family:Arial,sans-serif;white-space:pre-wrap;">${escapeHtml(renderedBody)}</pre>`;
    const archiveHtml = `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(renderedSubject)}</title>
          <style>
            body { color: #111; font-family: Arial, sans-serif; line-height: 1.5; margin: 32px; }
            .document-body .ql-editor {
              box-sizing: border-box;
              position: relative;
              min-height: 280px;
              padding: 12px 15px;
              overflow: visible;
              line-height: 1.42;
              white-space: pre-wrap;
              word-wrap: break-word;
              font-family: Helvetica, Arial, sans-serif;
              font-size: 13px;
            }
            .document-body .document-signature-overlay { position: absolute; display: block; z-index: 5; }
            .document-body .document-signature-overlay img { display: block; width: 100%; height: auto; }
          </style>
        </head>
        <body>
          <h2>${escapeHtml(documentName)}</h2>
          <h3>${escapeHtml(renderedSubject)}</h3>
          <p>Case Number: ${escapeHtml(blotter.caseNumber)}</p>
          <div class="document-body"><div class="ql-editor">${archiveBody}</div></div>
        </body>
      </html>`;

    try {
      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'raw',
            folder: 'barangay-connect/documents',
            public_id: `${safeCaseNumber}_${documentType}_${sentAt.getTime()}`,
            format: 'html'
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(Buffer.from(archiveHtml, 'utf-8'));
      });

      if (uploadResult?.secure_url) {
        documentRecord.url = uploadResult.secure_url;
        documentRecord.format = uploadResult.format || 'html';
        documentRecord.size = uploadResult.bytes || uploadResult.size || 0;
        documentRecord.uploadedAt = sentAt;
        documentRecord.archiveStatus = 'archived';
        blotter.attachments = Array.isArray(blotter.attachments) ? blotter.attachments : [];
        blotter.attachments.push({
          filename,
          url: documentRecord.url,
          resourceType: 'document',
          format: documentRecord.format,
          size: documentRecord.size,
          uploadedAt: sentAt
        });
      } else {
        console.warn('Generated document email sent without a downloadable archive:', blotter.caseNumber, documentType);
      }
    } catch (archiveError) {
      console.error('Error archiving generated document email:', archiveError);
    }

    const sentDocument = recordGeneratedDocumentSend(blotter, documentRecord, body);
    if (documentType === 'subpoena' || documentType === 'certificate_to_file_action') {
      blotter.subpoena = {
        ...(blotter.subpoena || {}),
        subject: renderedSubject,
        body: renderedBody,
        sentAt,
        sentTo: recipientsResult.recipients,
        recipientTypes: recipientsResult.recipientTypes,
        complainantEmail: recipientsResult.recipientTypes.includes('complainant')
          ? normalizeEmail(resolvedComplainantEmail)
          : blotter.subpoena?.complainantEmail,
        defendantEmail: recipientsResult.recipientTypes.includes('defendant')
          ? normalizeEmail(resolvedDefendantEmail)
          : blotter.subpoena?.defendantEmail
      };
    }

    const activityEntry = {
      action: `${documentName} sent by email`,
      status: blotter.status,
      details: `Sent to ${recipientsResult.recipientLabels.join(' and ')}.`,
      actorName: [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(' ') || 'Admin',
      createdAt: sentAt
    };
    blotter.activityHistory = Array.isArray(blotter.activityHistory) ? blotter.activityHistory : [];
    blotter.activityHistory.push(activityEntry);
    await blotter.save();

    res.json({
      success: true,
      message: documentRecord.archiveStatus === 'archived'
        ? `${documentName} sent successfully to ${recipientsResult.recipientLabels.join(' and ')}.`
        : `${documentName} sent and recorded to ${recipientsResult.recipientLabels.join(' and ')}, but the downloadable archive could not be uploaded.`,
      data: {
        recipients: recipientsResult.recipients,
        recipientTypes: recipientsResult.recipientTypes,
        sentAt,
        documentArchived: documentRecord.archiveStatus === 'archived',
        document: sentDocument,
        activity: activityEntry
      }
    });
  } catch (error) {
    console.error('Error sending generated document email:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send generated document email.',
      error: error.message
    });
  }
});

// @desc    Send subpoena email for an existing blotter
// @route   POST /api/blotters/subpoena-email
// @access  Private (Admin)
router.post('/subpoena-email', protectAdmin, async (req, res) => {
  try {
    const {
      caseNumber,
      subject,
      body,
      complainantEmail,
      defendantEmail,
      recipientType
    } = req.body;

    if (recipientType !== undefined && recipientType !== 'defendant') {
      return res.status(400).json({
        success: false,
        message: 'Recipient type must be defendant when specified'
      });
    }

    if (!caseNumber) {
      return res.status(400).json({
        success: false,
        message: 'Case number is required'
      });
    }

    // Find the blotter by case number
    const blotter = await Blotter.findOne({ 
      caseNumber: caseNumber, 
      isDeleted: false 
    }).populate('defendantUser');

    if (!blotter) {
      return res.status(404).json({
        success: false,
        message: 'Blotter not found with the provided case number'
      });
    }

    const recipients = recipientType === 'defendant'
      ? [normalizeEmail(defendantEmail || blotter.defendantUser?.email || blotter.respondentEmail || blotter.subpoena?.defendantEmail)].filter(Boolean)
      : [
          normalizeEmail(complainantEmail || blotter.complainantEmail || blotter.subpoena?.complainantEmail),
          normalizeEmail(defendantEmail || blotter.defendantUser?.email || blotter.subpoena?.defendantEmail)
        ].filter(Boolean);
    const complainantRecipient = normalizeEmail(
      complainantEmail || blotter.complainantEmail || blotter.subpoena?.complainantEmail
    );
    const defendantRecipient = normalizeEmail(
      defendantEmail || blotter.defendantUser?.email || blotter.respondentEmail || blotter.subpoena?.defendantEmail
    );
    const recipientTypes = recipientType === 'defendant'
      ? ['defendant']
      : [
          ...(recipients.includes(complainantRecipient) ? ['complainant'] : []),
          ...(recipients.includes(defendantRecipient) ? ['defendant'] : [])
        ];

    if (recipients.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No recipient email addresses provided for subpoena sending.'
      });
    }

    const transport = await getMailTransport();
    if (!transport) {
      return res.status(500).json({
        success: false,
        message: 'SMTP is not configured. Set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, and SMTP_FROM_EMAIL in server/.env.'
      });
    }

    const selectedDefendant = blotter.defendantUser;
    const templateValues = {
      caseNumber: blotter.caseNumber,
      complainantName: blotter.complainant,
      defendantName: selectedDefendant ? `${selectedDefendant.firstName || ''} ${selectedDefendant.lastName || ''}`.trim() : (blotter.respondent || 'Defendant'),
      complainantAddress: blotter.complainantAddress || '',
      defendantAddress: blotter.defendantAddress || '',
      scheduleDate: blotter.dateOfMeeting ? new Date(blotter.dateOfMeeting).toLocaleDateString() : '',
      scheduleTime: blotter.mediationTime || '',
      today: new Date().toLocaleDateString(),
      todayDate: new Date().toLocaleDateString(),
      logoHtml: ''
    };

    const rawBodyTemplate = body || blotter.subpoena?.body || 'Please see subpoena details from BarangayConnect admin.';
    const renderedBody = renderTemplate(rawBodyTemplate, templateValues);

    const mailSettings = await getMailSettingsResponse();

    await transport.sendMail({
      from: mailSettings.smtpFromEmail || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER,
      to: recipients.join(', '),
      subject: subject || blotter.subpoena?.subject || `Subpoena Notice - ${blotter.caseNumber}`,
      text: isHtmlTemplate(rawBodyTemplate) ? renderedBody.replace(/<[^>]*>/g, ' ') : renderedBody,
      html: buildTemplateHtml(rawBodyTemplate, renderedBody)
    });

    const sentAt = new Date();
    const documentRecord = {
      filename: `${blotter.caseNumber}_subpoena.html`,
      resourceType: 'document',
      documentType: 'subpoena',
      subject: subject || blotter.subpoena?.subject || `Subpoena Notice - ${blotter.caseNumber}`,
      body: renderedBody,
      sentTo: recipients,
      recipientTypes,
      sentAt,
      archiveStatus: 'unavailable'
    };

    // Archive a downloadable copy when Cloudinary is available.
    try {
      console.log('🔄 Starting document upload for case:', blotter.caseNumber);
      const htmlDoc = `<!doctype html><html><head><meta charset="utf-8"><title>Subpoena - ${blotter.caseNumber}</title></head><body>${renderedBody}</body></html>`;
      
      // Upload HTML as a buffer using upload_stream
      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'raw',
            folder: 'barangay-connect/documents',
            public_id: `${blotter.caseNumber}_subpoena_${Date.now()}`,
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
        console.log('✅ Cloudinary upload result:', uploadResult.secure_url);
        blotter.attachments = Array.isArray(blotter.attachments) ? blotter.attachments : [];
        const docAttachment = {
          filename: `${blotter.caseNumber}_subpoena.html`,
          url: uploadResult.secure_url,
          resourceType: 'document',
          format: uploadResult.format || 'html',
          size: uploadResult.bytes || uploadResult.size || 0,
          uploadedAt: new Date()
        };
        blotter.attachments.push(docAttachment);
        Object.assign(documentRecord, {
          url: docAttachment.url,
          format: docAttachment.format,
          size: docAttachment.size,
          uploadedAt: docAttachment.uploadedAt,
          archiveStatus: 'archived'
        });
        console.log('📎 Attachment pushed to blotter. Total attachments:', blotter.attachments.length);
      } else {
        console.warn('⚠️ No secure_url in upload result:', uploadResult);
      }
    } catch (err) {
      console.error('❌ Error uploading subpoena document:', err.message || err);
    }
    recordGeneratedDocumentSend(blotter, documentRecord, rawBodyTemplate);

    // Update blotter with subpoena info
    blotter.subpoena = {
      ...(blotter.subpoena || {}),
      subject: subject || blotter.subpoena?.subject,
      body: body || blotter.subpoena?.body,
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
    
    console.log('✅ Blotter saved. Final attachments count:', blotter.attachments.length);
    console.log('📄 Final blotter attachments:', blotter.attachments.map(a => ({ filename: a.filename, resourceType: a.resourceType })));

    res.json({
      success: true,
      message: documentRecord.archiveStatus === 'archived'
        ? 'Subpoena email sent successfully'
        : 'Subpoena email sent and recorded, but the downloadable archive could not be uploaded',
      data: {
        recipients,
        sentAt,
        documentArchived: documentRecord.archiveStatus === 'archived'
      }
    });
  } catch (error) {
    console.error('Error sending subpoena email:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send subpoena email',
      error: error.message
    });
  }
});

// @desc    Send a Certificate to File Action by email
// @route   POST /api/blotters/certificate-email
// @access  Private (Admin)
router.post('/certificate-email', protectAdmin, async (req, res) => {
  try {
    const {
      caseNumber,
      subject,
      body,
      recipientTypes,
      complainantEmail,
      defendantEmail
    } = req.body;

    if (!caseNumber || typeof subject !== 'string' || !subject.trim() || typeof body !== 'string' || !body.trim()) {
      return res.status(400).json({
        success: false,
        message: 'Case number, certificate subject, and certificate content are required.'
      });
    }

    if (subject.length > 200 || body.length > 50000) {
      return res.status(400).json({
        success: false,
        message: 'The certificate subject or content exceeds the allowed length.'
      });
    }

    const blotter = await Blotter.findOne({
      caseNumber,
      $or: [{ isDeleted: false }, { isDeleted: { $exists: false } }]
    })
      .populate('complainantUser', 'firstName lastName email')
      .populate('defendantUser', 'firstName lastName email');

    if (!blotter) {
      return res.status(404).json({
        success: false,
        message: 'Blotter not found with the provided case number.'
      });
    }

    if (!['lupon', 'certificate-action'].includes(blotter.status)) {
      return res.status(400).json({
        success: false,
        message: 'A Certificate to File Action can only be sent for a case endorsed to Pangkat Tagapagkasundo.'
      });
    }

    const recipientsResult = resolveCertificateRecipients({
      recipientTypes,
      complainantEmail: typeof complainantEmail === 'string'
        ? complainantEmail
        : blotter.complainantUser?.email || blotter.subpoena?.complainantEmail,
      defendantEmail: typeof defendantEmail === 'string'
        ? defendantEmail
        : blotter.defendantUser?.email || blotter.respondentEmail || blotter.subpoena?.defendantEmail
    });
    if (recipientsResult.error) {
      return res.status(400).json({
        success: false,
        message: recipientsResult.error
      });
    }

    const transport = await getMailTransport();
    if (!transport) {
      return res.status(500).json({
        success: false,
        message: 'SMTP is not configured. Configure mail settings before sending the certificate.'
      });
    }

    const templateValues = {
      caseNumber: blotter.caseNumber,
      complainantName: blotter.complainant,
      defendantName: [blotter.defendantUser?.firstName, blotter.defendantUser?.lastName]
        .filter(Boolean)
        .join(' ') || blotter.respondent || 'Defendant',
      today: new Date().toLocaleDateString(),
      todayDate: new Date().toLocaleDateString()
    };
    const renderedBody = renderTemplate(body, templateValues);
    const renderedSubject = renderTemplate(subject.trim(), templateValues);
    const mailSettings = await getMailSettingsResponse();
    const certificateText = isHtmlTemplate(renderedBody) ? renderedBody.replace(/<[^>]*>/g, ' ') : renderedBody;
    const certificateHtml = buildTemplateHtml(renderedBody, renderedBody);

    await transport.sendMail({
      from: mailSettings.smtpFromEmail || process.env.SMTP_FROM_EMAIL || process.env.SMTP_USER,
      to: recipientsResult.recipients[0],
      bcc: recipientsResult.recipients.slice(1),
      subject: renderedSubject,
      text: `Certificate to File Action\n${renderedSubject}\nCase Number: ${blotter.caseNumber}\n\n${certificateText}`,
      html: `<div style="font-family:Arial,sans-serif;line-height:1.5;">
        <h2>Certificate to File Action</h2>
        <h3>${escapeHtml(renderedSubject)}</h3>
        <p>Case Number: ${escapeHtml(blotter.caseNumber)}</p>
        <div>${certificateHtml}</div>
      </div>`
    });

    const sentAt = new Date();
    const documentRecord = {
      filename: `${blotter.caseNumber}_certificate_to_file_action.html`,
      resourceType: 'document',
      documentType: 'certificate_to_file_action',
      subject: renderedSubject,
      body: renderedBody,
      sentTo: recipientsResult.recipients,
      recipientTypes: recipientsResult.recipientTypes,
      sentAt,
      archiveStatus: 'unavailable'
    };
    const archiveHtml = `<!doctype html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>${escapeHtml(renderedSubject)}</title>
          <style>
            body { color: #111; font-family: Arial, sans-serif; line-height: 1.5; margin: 32px; }
            .document-body .ql-editor {
              box-sizing: border-box;
              position: relative;
              min-height: 280px;
              padding: 12px 15px;
              overflow: visible;
              line-height: 1.42;
              white-space: pre-wrap;
              word-wrap: break-word;
              font-family: Helvetica, Arial, sans-serif;
              font-size: 13px;
            }
            .document-body .document-signature-overlay { position: absolute; display: block; z-index: 5; }
            .document-body .document-signature-overlay img { display: block; width: 100%; height: auto; }
          </style>
        </head>
        <body>
          <h2>Certificate to File Action</h2>
          <h3>${escapeHtml(renderedSubject)}</h3>
          <p>Case Number: ${escapeHtml(blotter.caseNumber)}</p>
          <div class="document-body"><div class="ql-editor">${renderedBody}</div></div>
        </body>
      </html>`;

    try {
      const uploadResult = await new Promise((resolve, reject) => {
        const uploadStream = cloudinary.uploader.upload_stream(
          {
            resource_type: 'raw',
            folder: 'barangay-connect/documents',
            public_id: `${blotter.caseNumber}_certificate_to_file_action_${sentAt.getTime()}`,
            format: 'html'
          },
          (error, result) => {
            if (error) reject(error);
            else resolve(result);
          }
        );
        uploadStream.end(Buffer.from(archiveHtml, 'utf-8'));
      });

      if (uploadResult?.secure_url) {
        documentRecord.url = uploadResult.secure_url;
        documentRecord.format = uploadResult.format || 'html';
        documentRecord.size = uploadResult.bytes || uploadResult.size || 0;
        documentRecord.uploadedAt = sentAt;
        documentRecord.archiveStatus = 'archived';
        blotter.attachments = Array.isArray(blotter.attachments) ? blotter.attachments : [];
        blotter.attachments.push({
          filename: documentRecord.filename,
          url: documentRecord.url,
          resourceType: 'document',
          format: documentRecord.format,
          size: documentRecord.size,
          uploadedAt: sentAt
        });
      } else {
        console.warn('Certificate email sent without a downloadable archive:', blotter.caseNumber);
      }
    } catch (archiveError) {
      console.error('Error archiving Certificate to File Action:', archiveError);
    }

    recordGeneratedDocumentSend(blotter, documentRecord, body);
    blotter.subpoena = {
      ...(blotter.subpoena || {}),
      subject: renderedSubject,
      body: renderedBody,
      complainantEmail: recipientsResult.recipientTypes.includes('complainant')
        ? normalizeEmail(complainantEmail)
        : blotter.subpoena?.complainantEmail,
      defendantEmail: recipientsResult.recipientTypes.includes('defendant')
        ? normalizeEmail(defendantEmail)
        : blotter.subpoena?.defendantEmail
    };
    const activityEntry = {
      action: 'Certificate to File Action sent by email',
      status: blotter.status,
      details: `Sent to ${recipientsResult.recipientLabels.join(' and ')}.`,
      actorName: [req.admin?.firstName, req.admin?.lastName].filter(Boolean).join(' ') || 'Admin',
      createdAt: sentAt
    };
    blotter.activityHistory = Array.isArray(blotter.activityHistory) ? blotter.activityHistory : [];
    blotter.activityHistory.push(activityEntry);
    await blotter.save();

    res.json({
      success: true,
      message: documentRecord.archiveStatus === 'archived'
        ? `Certificate email sent successfully to ${recipientsResult.recipientLabels.join(' and ')}.`
        : `Certificate email sent and recorded to ${recipientsResult.recipientLabels.join(' and ')}, but the downloadable archive could not be uploaded.`,
      data: {
        recipients: recipientsResult.recipients,
        sentAt,
        documentArchived: documentRecord.archiveStatus === 'archived',
        document: blotter.generatedDocuments[blotter.generatedDocuments.length - 1],
        activity: activityEntry
      }
    });
  } catch (error) {
    console.error('Error sending Certificate to File Action email:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to send Certificate to File Action email.',
      error: error.message
    });
  }
});

// @desc    Delete blotter
// @route   DELETE /api/blotters/:id
// @access  Private (Admin)
router.delete('/:id', protectAdmin, async (req, res) => {
  try {
    const blotter = await Blotter.findOne({ _id: req.params.id, isDeleted: false });

    if (!blotter) {
      return res.status(404).json({
        success: false,
        message: 'Blotter not found'
      });
    }

    blotter.isDeleted = true;
    blotter.deletedAt = new Date();
    blotter.deletedBy = req.admin ? req.admin._id : undefined;
    blotter.updatedAt = new Date();

    await blotter.save();

    res.json({
      success: true,
      message: 'Blotter moved to Recently Deleted',
      data: blotter
    });
  } catch (error) {
    console.error('Error deleting blotter:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete blotter',
      error: error.message
    });
  }
});

module.exports = router;
