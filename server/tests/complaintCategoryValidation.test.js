const { validationResult } = require('express-validator');
const complaintsRouter = require('../routes/complaints');

const getSubmissionValidationErrors = async (body) => {
  const submissionRoute = complaintsRouter.stack.find(
    (layer) => layer.route?.path === '/' && layer.route.methods.post
  ).route;
  const validators = submissionRoute.stack.slice(1, -1);
  const req = { body };
  const res = {};

  for (const layer of validators) {
    await new Promise((resolve, reject) => {
      layer.handle(req, res, (error) => (error ? reject(error) : resolve()));
    });
  }

  return validationResult(req).array();
};

describe('POST /api/complaints category validation', () => {
  const payload = {
    title: 'Boundary dispute',
    description: 'A report from the mobile app.',
    category: 'Civil & Financial Disputes (Subject to KP Mediation)',
    priority: 'Medium',
    location: 'Barangay Hall',
    isAnonymous: true
  };

  test('accepts a mobile category supported by the Complaint model', async () => {
    await expect(getSubmissionValidationErrors(payload)).resolves.toEqual([]);
  });

  test('continues to reject categories outside the Complaint model enum', async () => {
    await expect(getSubmissionValidationErrors({
      ...payload,
      category: 'Unrecognized category'
    })).resolves.toEqual(expect.arrayContaining([
      expect.objectContaining({ msg: 'Invalid category' })
    ]));
  });
});
