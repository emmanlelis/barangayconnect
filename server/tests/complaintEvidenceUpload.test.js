const { Writable } = require('node:stream');
const express = require('express');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const User = require('../models/User');
const cloudinary = require('cloudinary').v2;
const { handleComplaintEvidenceUploadError } = require('../middleware/upload');

jest.mock('cloudinary', () => ({
  v2: {
    config: jest.fn(),
    uploader: {
      upload_chunked_stream: jest.fn(),
      upload_stream: jest.fn(),
      destroy: jest.fn()
    }
  }
}));

jest.mock('multer-storage-cloudinary', () => ({
  CloudinaryStorage: class {
    constructor() {
      return {};
    }
  }
}));

process.env.JWT_SECRET = 'complaint-evidence-test-secret';
User.findById = jest.fn();

const app = express();
app.use('/api/upload', require('../routes/upload'));

describe('complaint evidence upload route', () => {
  let server;
  let baseUrl;
  let uploadOptions;
  let token;

  beforeEach((done) => {
    uploadOptions = null;
    User.findById.mockResolvedValue({ _id: 'test-user', isActive: true });
    cloudinary.uploader.upload_chunked_stream.mockImplementation((options, callback) => {
      uploadOptions = options;
      return new Writable({
        write(_chunk, _encoding, next) {
          next();
        },
        final(next) {
          callback(null, {
            done: true,
            secure_url: 'https://media.example/incident.mp4',
            public_id: 'attachments/incident',
            bytes: 5,
            format: 'mp4',
            resource_type: 'video'
          });
          next();
        }
      });
    });

    token = jwt.sign({ id: 'test-user' }, process.env.JWT_SECRET);
    server = app.listen(0, () => {
      baseUrl = `http://127.0.0.1:${server.address().port}/api/upload/complaint-evidence`;
      done();
    });
  });

  afterEach((done) => {
    server.close(done);
  });

  test('requires authentication', async () => {
    const response = await fetch(baseUrl, { method: 'POST' });

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({
      success: false,
      message: 'Access denied. No token provided.'
    });
  });

  test('uploads video evidence in chunks and returns the attachment format the app expects', async () => {
    const formData = new FormData();
    formData.append('attachments', new Blob(['video'], { type: 'video/mp4' }), 'incident.mp4');

    const response = await fetch(baseUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: formData
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      success: true,
      data: {
        count: 1,
        attachments: [{
          filename: 'incident.mp4',
          url: 'https://media.example/incident.mp4',
          resourceType: 'video',
          size: 5
        }]
      }
    });
    expect(uploadOptions).toMatchObject({
      resource_type: 'video',
      chunk_size: 20 * 1024 * 1024
    });
  });

  test('returns the correct size warning for oversized photos and videos', () => {
    const res = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn()
    };

    const imageSizeError = new multer.MulterError('LIMIT_FILE_SIZE', 'attachments');
    imageSizeError.evidenceMediaType = 'image';
    handleComplaintEvidenceUploadError(imageSizeError, {}, res, jest.fn());
    expect(res.json).toHaveBeenLastCalledWith({
      success: false,
      message: 'Photos must be 50 MB or smaller.'
    });

    const videoSizeError = new multer.MulterError('LIMIT_FILE_SIZE', 'attachments');
    handleComplaintEvidenceUploadError(videoSizeError, {}, res, jest.fn());
    expect(res.json).toHaveBeenLastCalledWith({
      success: false,
      message: 'Videos must be 500 MB or smaller.'
    });
  });
});
