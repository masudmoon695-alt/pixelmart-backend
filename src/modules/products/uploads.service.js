import crypto from 'node:crypto';
import { getCloudinary } from '../../config/cloudinary.js';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

const ALLOWED_TYPES = {
  zip: { extension: 'zip', mime: 'application/zip', formats: ['zip'] },
  pdf: { extension: 'pdf', mime: 'application/pdf', formats: ['pdf'] },
};
const ALLOWED_IMAGE_TYPES = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;

function createSafePublicId(fileName) {
  const safeBase = String(fileName)
    .replace(/\.[^/.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'file';
  return `${safeBase}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
}

export function createImageUploadSignature({ userId, fileName, mimeType, fileSize }) {
  if (!ALLOWED_IMAGE_TYPES[mimeType]) {
    throw new ApiError(400, 'Unsupported image type. Allowed: JPEG, PNG, WEBP');
  }
  if (!Number.isInteger(fileSize) || fileSize <= 0 || fileSize > MAX_IMAGE_BYTES) {
    throw new ApiError(400, 'Image size must be between 1 byte and 10 MB');
  }

  const cloudinary = getCloudinary();
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `pixelmart/images/${userId}`;
  const publicId = createSafePublicId(fileName);
  const paramsToSign = {
    allowed_formats: 'jpg,png,webp',
    folder,
    public_id: publicId,
    timestamp,
    type: 'upload',
  };
  const signature = cloudinary.utils.api_sign_request(paramsToSign, env.CLOUDINARY_API_SECRET);

  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    timestamp,
    signature,
    folder,
    publicId,
    resourceType: 'image',
    type: 'upload',
    allowedFormats: paramsToSign.allowed_formats,
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/image/upload`,
    maxBytes: MAX_IMAGE_BYTES,
  };
}

export function createUploadSignature({ sellerId, fileName, fileType, fileSize }) {
  const typeConfig = ALLOWED_TYPES[fileType];
  if (!typeConfig) {
    throw new ApiError(400, 'Unsupported file type. Allowed: zip, pdf');
  }
  if (!Number.isInteger(fileSize) || fileSize <= 0 || fileSize > 10 * 1024 * 1024) {
    throw new ApiError(400, 'File size must be between 1 byte and 10 MB');
  }

  const cloudinary = getCloudinary();
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `pixelmart/products/${sellerId}`;
  const publicId = createSafePublicId(fileName);

  // Parameters that will be signed. Client must send the same params.
  const paramsToSign = {
    folder,
    public_id: publicId,
    timestamp,
    type: 'authenticated',
    // resource_type is part of the upload URL, not the signature for Cloudinary's API sign request,
    // but including common params is safe; Cloudinary signs whatever is passed.
  };

  const signature = cloudinary.utils.api_sign_request(paramsToSign, env.CLOUDINARY_API_SECRET);

  return {
    cloudName: env.CLOUDINARY_CLOUD_NAME,
    apiKey: env.CLOUDINARY_API_KEY,
    timestamp,
    signature,
    folder,
    publicId,
    resourceType: 'raw',
    type: 'authenticated',
    uploadUrl: `https://api.cloudinary.com/v1_1/${env.CLOUDINARY_CLOUD_NAME}/raw/upload`,
    maxBytes: 10 * 1024 * 1024,
    allowedFormats: typeConfig.formats,
  };
}

export async function verifyUploadedAsset({ publicId, expectedSellerId, fileType }) {
  const cloudinary = getCloudinary();
  try {
    const result = await cloudinary.api.resource(publicId, {
      resource_type: 'raw',
      type: 'authenticated',
    });

    const expectedPrefix = `pixelmart/products/${expectedSellerId}/`;
    if (!String(result.public_id || '').startsWith(expectedPrefix)) {
      throw new ApiError(403, 'Uploaded file does not belong to this seller');
    }

    const bytes = Number(result.bytes || 0);
    if (!bytes || bytes > 10 * 1024 * 1024) {
      throw new ApiError(400, 'Uploaded file exceeds the 10 MB limit');
    }

    const format = String(result.format || '').toLowerCase();
    const allowed = ALLOWED_TYPES[fileType];
    if (allowed && format && !allowed.formats.includes(format)) {
      throw new ApiError(400, `Uploaded file format does not match expected type (${fileType})`);
    }

    return {
      publicId: result.public_id,
      bytes,
      format,
      resourceType: result.resource_type,
      type: result.type,
      originalFilename: result.original_filename || null,
      secureUrl: result.secure_url || null,
    };
  } catch (err) {
    if (err instanceof ApiError) throw err;
    const msg = err?.error?.message || err?.message || 'Failed to verify uploaded asset';
    if (err?.error?.http_code === 404 || err?.http_code === 404) {
      throw new ApiError(400, 'Uploaded file was not found in Cloudinary. Upload the file before creating the product.');
    }
    throw new ApiError(400, `Could not verify uploaded file: ${msg}`);
  }
}
