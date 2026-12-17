const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const Complaint = require('../models/Complaint');
const Blotter = require('../models/Blotter');

jest.mock('../services/notificationService', () => ({
  createNotification: jest.fn().mockResolvedValue(undefined),
  getSubmissionNotification: jest.fn(() => ({ type: 'complaint_submitted' })),
  getStatusNotification: jest.fn()
}));

process.env.JWT_SECRET = 'complaint-submission-test-secret';
const app = express();
app.use(express.json());
app.use('/api/complaints', require('../routes/complaints'));

describe('mobile complaint submission persistence', () => {
  let server;
  let baseUrl;
  let token;
  let user;
  let complaint;
  let attachments;

  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/complaints`;
  });

  afterAll(async () => {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  beforeEach(() => {
    user = {
      _id: new mongoose.Types.ObjectId(),
      firstName: 'Test',
      lastName: 'Resident',
      isActive: true,
      isVerified: true,
      verificationStatus: 'verified'
    };
    token = jwt.sign({ id: user._id.toString() }, process.env.JWT_SECRET);
    attachments = [{
      filename: 'evidence.jpg',
      url: 'https://media.example/evidence.jpg',
      resourceType: 'image',
      size: 128
    }];
    complaint = {
      _id: new mongoose.Types.ObjectId(),
      title: 'Boundary dispute',
      description: 'A report from the mobile app.',
      category: 'Civil & Financial Disputes (Subject to KP Mediation)',
      priority: 'Medium',
      status: 'Pending',
      progress: 0,
      location: 'Barangay Hall',
      isAnonymous: false,
      images: [],
      createdAt: new Date(),
      user,
      toObject: () => ({ title: 'Boundary dispute' }),
      populate: jest.fn().mockResolvedValue(undefined)
    };

    jest.spyOn(User, 'findById').mockResolvedValue(user);
    jest.spyOn(Complaint, 'create').mockResolvedValue(complaint);
    jest.spyOn(Blotter, 'findOne').mockReturnValue({
      sort: jest.fn().mockResolvedValue(null)
    });
    jest.spyOn(Blotter, 'create').mockResolvedValue({
      _id: new mongoose.Types.ObjectId(),
      caseNumber: 'BL-2026-001',
      status: 'new'
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('persists attachments, submitted ID, and eSignature on both records', async () => {
    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: 'Boundary dispute',
        description: 'A report from the mobile app.',
        category: 'Civil & Financial Disputes (Subject to KP Mediation)',
        subCategory: 'Land / Boundary Dispute',
        priority: 'Medium',
        location: 'Barangay Hall',
        incidentDate: '2026-12-01',
        isForKpMediation: true,
        earliestMediationDate: '2026-12-20',
        isAnonymous: false,
        images: [],
        attachments,
        evidenceIdUrl: 'https://media.example/id.jpg',
        eSignature: 'data:image/png;base64,signature',
        certificationAcknowledged: true
      })
    });

    expect(response.status).toBe(201);
    expect(Complaint.create).toHaveBeenCalledWith(expect.objectContaining({
      attachments,
      evidenceIdUrl: 'https://media.example/id.jpg',
      eSignature: 'data:image/png;base64,signature',
      certificationAcknowledged: true,
      subCategory: 'Land / Boundary Dispute',
      incidentDate: '2026-12-01',
      isForKpMediation: true,
      earliestMediationDate: '2026-12-20'
    }));
    expect(Blotter.create).toHaveBeenCalledWith(expect.objectContaining({
      attachments,
      evidenceIdUrl: 'https://media.example/id.jpg',
      eSignature: 'data:image/png;base64,signature',
      certificationAcknowledged: true,
      title: 'Boundary dispute',
      category: 'Civil & Financial Disputes (Subject to KP Mediation)',
      subCategory: 'Land / Boundary Dispute',
      incidentDate: '2026-12-01',
      isForKpMediation: true,
      filingPurposeRecorded: true,
      earliestMediationDate: '2026-12-20'
    }));
  });

  test('preserves the record-only selection on both records', async () => {
    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        title: 'Noise report',
        description: 'A record-only report.',
        category: 'Community, Public Order & Administrative Reports (Usually "For Record Only" or Ordinance Enforcement)',
        priority: 'Medium',
        location: 'Barangay Hall',
        isForKpMediation: false,
        earliestMediationDate: '',
        isAnonymous: false
      })
    });

    expect(response.status).toBe(201);
    expect(Complaint.create).toHaveBeenCalledWith(expect.objectContaining({
      isForKpMediation: false,
      earliestMediationDate: null
    }));
    expect(Blotter.create).toHaveBeenCalledWith(expect.objectContaining({
      isForKpMediation: false,
      filingPurposeRecorded: true,
      earliestMediationDate: null
    }));
  });
});
