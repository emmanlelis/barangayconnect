const mongoose = require('mongoose');

const blotterSchema = new mongoose.Schema({
  caseNumber: {
    type: String,
    required: [true, 'Case number is required'],
    unique: true,
    trim: true,
    index: true
  },
  title: {
    type: String,
    trim: true,
    default: ''
  },
  complainant: {
    type: String,
    required: [true, 'Complainant name is required'],
    trim: true
  },
  complainantUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  respondent: {
    type: String,
    required: [true, 'Respondent name is required'],
    trim: true
  },
  description: {
    type: String,
    required: [true, 'Description is required'],
    trim: true,
    maxlength: [10000, 'Chronological narrative cannot exceed 10000 characters']
  },
  location: {
    type: String,
    trim: true
  },
  incidentDate: {
    type: Date,
    default: null
  },
  isForKpMediation: {
    type: Boolean,
    default: false
  },
  filingPurposeRecorded: {
    type: Boolean,
    default: false
  },
  earliestMediationDate: {
    type: Date,
    default: null
  },
  firstMediationScheduledDate: {
    type: Date,
    default: null
  },
  category: {
    type: String,
    trim: true,
    default: ''
  },
  subCategory: {
    type: String,
    trim: true,
    default: ''
  },
  isFilingComplaintAgainstSomeone: {
    type: Boolean,
    default: false
  },
  respondentName: {
    type: String,
    trim: true,
    default: ''
  },
  respondentFirstName: {
    type: String,
    trim: true,
    default: ''
  },
  respondentLastName: {
    type: String,
    trim: true,
    default: ''
  },
  respondentRelationship: {
    type: String,
    trim: true,
    default: ''
  },
  respondentContactNumber: {
    type: String,
    trim: true,
    maxlength: [40, 'Respondent contact number cannot exceed 40 characters'],
    default: ''
  },
  respondentEmail: {
    type: String,
    trim: true,
    lowercase: true,
    maxlength: [254, 'Respondent email cannot exceed 254 characters'],
    default: ''
  },
  respondentAddress: {
    type: String,
    trim: true,
    default: ''
  },
  respondentIdentificationDescription: {
    type: String,
    trim: true,
    maxlength: [2000, 'Identifying description cannot exceed 2000 characters'],
    default: ''
  },
  isDefendantManuallyEntered: {
    type: Boolean,
    default: false
  },
  isDefendantIdentityUnknown: {
    type: Boolean,
    default: false
  },
  status: {
    type: String,
    enum: [
      'new',
      'ongoing',
      'ongoing-no-mediation',
      'ongoing-2nd',
      'ongoing-3rd',
      'no-show',
      'resolved',
      'certificate-action',
      'recorded',
      'lupon'
    ],
    default: 'new',
    index: true
  },
  caseType: {
    type: String,
    enum: ['regular', 'lupon'],
    default: 'regular'
  },
  isAnonymous: {
    type: Boolean,
    default: false,
    index: true
  },
  priority: {
    type: String,
    enum: ['Low', 'Medium', 'High', 'Urgent'],
    default: 'Medium',
    index: true
  },
  mediationCount: {
    type: Number,
    default: 0,
    min: 0
  },
  sourceComplaint: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Complaint'
  },
  dateOfMeeting: {
    type: Date
  },
  mediationTime: {
    type: String,
    trim: true
  },
  scheduledMediationNumber: {
    type: Number,
    min: 1
  },
  resolution: {
    type: String,
    trim: true,
    maxlength: [2000, 'Resolution cannot exceed 2000 characters']
  },
  notes: {
    type: String,
    trim: true
  },
  notesHistory: [{
    content: {
      type: String,
      trim: true,
      required: true
    },
    savedAt: {
      type: Date,
      default: Date.now
    }
  }],
  attachments: [
    {
      filename: String,
      url: String,
      resourceType: {
        type: String,
        enum: ['image', 'video', 'document'],
        default: 'image'
      },
      format: String,
      size: Number,
      uploadedAt: {
        type: Date,
        default: Date.now
      }
    }
  ],
  evidenceIdUrl: {
    type: String,
    default: ''
  },
  eSignature: {
    type: String,
    maxlength: [50000, 'eSignature data is too large'],
    default: ''
  },
  certificationAcknowledged: {
    type: Boolean,
    default: false
  },
  certificationAcknowledgedAt: {
    type: Date,
    default: null
  },
  adminCertificationAcknowledged: {
    type: Boolean,
    default: false
  },
  adminCertificationAcknowledgedAt: {
    type: Date,
    default: null
  },
  generatedDocuments: [
    {
      filename: String,
      url: String,
      resourceType: {
        type: String,
        enum: ['document'],
        default: 'document'
      },
      documentType: String,
      subject: String,
      body: String,
      sentTo: [String],
      recipientTypes: [{
        type: String,
        enum: ['complainant', 'defendant']
      }],
      generatedAt: Date,
      sentAt: Date,
      printedAt: Date,
      printCount: {
        type: Number,
        default: 0
      },
      archiveStatus: {
        type: String,
        enum: ['archived', 'unavailable']
      },
      format: String,
      size: Number,
      uploadedAt: {
        type: Date,
        default: Date.now
      }
    }
  ],
  defendantUser: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  defendantAccountNotFound: {
    type: Boolean,
    default: false
  },
  defendantAccountResolution: {
    type: String,
    enum: ['no-matching-account', 'complainant-supplied-info', 'manually-entered'],
    default: null
  },
  createdBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin'
  },
  updatedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin'
  },
  createdAt: {
    type: Date,
    default: Date.now
  },
  updatedAt: {
    type: Date,
    default: Date.now
  },
  resolvedAt: {
    type: Date
  },
  activityHistory: [{
    action: { type: String, required: true, trim: true },
    status: { type: String, trim: true, default: '' },
    details: { type: String, trim: true, default: '' },
    actorName: { type: String, trim: true, default: '' },
    createdAt: { type: Date, default: Date.now }
  }],
  pangkatMembers: {
    member1: { type: String, trim: true, default: '' },
    member2: { type: String, trim: true, default: '' },
    member3: { type: String, trim: true, default: '' }
  },
  isDeleted: {
    type: Boolean,
    default: false,
    index: true
  },
  deletedAt: {
    type: Date
  },
  deletedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Admin'
  },
  subpoena: {
    subject: {
      type: String,
      trim: true,
      maxlength: [200, 'Subpoena subject cannot exceed 200 characters']
    },
    body: {
      type: String,
      trim: true,
      maxlength: [50000, 'Subpoena body cannot exceed 50000 characters']
    },
    complainantEmail: {
      type: String,
      trim: true,
      lowercase: true
    },
    defendantEmail: {
      type: String,
      trim: true,
      lowercase: true
    },
    sentAt: {
      type: Date
    },
    sentTo: [String],
    recipientTypes: [{
      type: String,
      enum: ['complainant', 'defendant']
    }],
    sendError: {
      type: String,
      trim: true
    }
  }
});

// Index for efficient queries
blotterSchema.index({ status: 1, createdAt: -1 });
blotterSchema.index({ complainant: 1 });
blotterSchema.index({ respondent: 1 });
// Auto-remove soft-deleted blotters 31 days after deletion timestamp.
blotterSchema.index(
  { deletedAt: 1 },
  {
    expireAfterSeconds: 31 * 24 * 60 * 60,
    partialFilterExpression: { isDeleted: true }
  }
);

module.exports = mongoose.model('Blotter', blotterSchema);
