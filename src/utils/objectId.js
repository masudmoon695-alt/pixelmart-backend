import { ObjectId } from 'mongodb';
import { ApiError } from './ApiError.js';

export function toObjectId(id, label = 'ID') {
  if (!ObjectId.isValid(id) || String(new ObjectId(id)) !== String(id)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
  return new ObjectId(id);
}

export function isValidObjectId(id) {
  return ObjectId.isValid(id) && String(new ObjectId(id)) === String(id);
}

// Better Auth's MongoDB adapter generates user `_id` as a 24-char hex STRING,
// not an ObjectId. Keep all user references as strings so $lookup and queries match.
export function toUserId(id, label = 'user ID') {
  const value = String(id ?? '');
  if (!isValidObjectId(value)) {
    throw new ApiError(400, `Invalid ${label}`);
  }
  return value;
}
