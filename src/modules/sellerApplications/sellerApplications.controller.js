import * as service from './sellerApplications.service.js';

export async function createApplication(req, res) {
  const { application, resubmitted } = await service.createApplication(req.auth.userId, req.body);
  res.status(resubmitted ? 200 : 201).json({
    success: true,
    data: application,
    message: resubmitted ? 'Seller application resubmitted' : 'Seller application submitted',
  });
}

export async function getMyApplication(req, res) {
  const application = await service.getMyApplication(req.auth.userId);
  res.json({ success: true, data: application });
}

export async function listApplications(req, res) {
  const { items, meta } = await service.listApplications(req.query);
  res.json({ success: true, data: items, meta });
}

export async function reviewApplication(req, res) {
  const application = await service.reviewApplication(req.params.id, req.auth.userId, req.body);
  res.json({ success: true, data: application, message: `Application ${application.status}` });
}
