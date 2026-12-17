const express = require('express');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Notification = require('../models/Notification');
const Complaint = require('../models/Complaint');
const Blotter = require('../models/Blotter');
const { buildManualBlotterFilter } = require('../utils/manualBlotterFilter');

process.env.JWT_SECRET = 'user-stats-test-secret';
const app = express();
app.use('/api/users', require('../routes/users'));

describe('user blotter statistics', () => {
  let server;
  let baseUrl;
  let token;
  const userId = '507f1f77bcf86cd799439011';

  beforeAll(async () => {
    server = app.listen(0);
    await new Promise((resolve) => server.once('listening', resolve));
    baseUrl = `http://127.0.0.1:${server.address().port}/api/users/stats`;
  });

  afterAll(async () => {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  beforeEach(() => {
    token = jwt.sign({ id: userId }, process.env.JWT_SECRET);
    jest.spyOn(User, 'findById').mockResolvedValue({
      _id: userId,
      isActive: true
    });
    jest.spyOn(Notification, 'countDocuments').mockResolvedValue(0);
    jest.spyOn(Complaint, 'countDocuments').mockImplementation((query) => (
      query.status ? Promise.resolve(0) : Promise.resolve(1)
    ));
    jest.spyOn(Blotter, 'countDocuments').mockImplementation((query) => {
      if (query.defendantUser) return Promise.resolve(0);
      if (query.status?.$in?.includes('ongoing')) return Promise.resolve(1);
      if (query.sourceComplaint === null) return Promise.resolve(0);
      if (query.complainantUser) return Promise.resolve(1);
      return Promise.resolve(0);
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  test('counts one mirrored app complaint and blotter as one submitted case', async () => {
    const response = await fetch(baseUrl, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const result = await response.json();

    expect(response.status).toBe(200);
    expect(result.data.statistics).toMatchObject({
      totalComplaints: 1,
      totalBlotters: 1,
      manualBlotters: 0,
      inProgressBlotters: 1
    });
    expect(Blotter.countDocuments).toHaveBeenCalledWith(buildManualBlotterFilter(userId));
  });
});
