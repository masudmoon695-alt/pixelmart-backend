import * as service from './users.service.js';

export async function getMe(req, res) {
  const user = await service.getMe(req.auth.userId);
  res.json({ success: true, data: user });
}

export async function updateMe(req, res) {
  const user = await service.updateMe(req.auth.userId, req.body);
  res.json({ success: true, data: user, message: 'Profile updated' });
}

export async function listUsers(req, res) {
  const query = req.validated?.query || req.query;
  const { items, meta } = await service.listUsers(query);
  res.json({ success: true, data: items, meta });
}

export async function getUserById(req, res) {
  const user = await service.getUserById(req.params.id);
  res.json({ success: true, data: user });
}

export async function updateUserRole(req, res) {
  const user = await service.updateUserRole(req.params.id, req.body.role, req.auth.userId);
  res.json({ success: true, data: user, message: 'User role updated' });
}

export async function updateUserStatus(req, res) {
  const user = await service.updateUserStatus(req.params.id, req.body.status, req.auth.userId);
  res.json({ success: true, data: user, message: 'User status updated' });
}
