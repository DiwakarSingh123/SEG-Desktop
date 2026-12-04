import { v2 as cloudinary } from 'cloudinary';

let configured = false;

function ensureCloudinary() {
  if (configured) return;
  const cloud_name = process.env.CLOUDINARY_CLOUD_NAME;
  const api_key = process.env.CLOUDINARY_API_KEY;
  const api_secret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud_name || !api_key || !api_secret) {
    throw new Error('Cloudinary credentials are not configured');
  }
  cloudinary.config({ cloud_name, api_key, api_secret, secure: true });
  configured = true;
}

export async function uploadToCloudinary(
  buffer: Buffer,
  filename: string
): Promise<{ url: string; publicId: string }> {
  ensureCloudinary();
  const safeName = filename.replace(/[^A-Za-z0-9._-]/g, '_');
  const publicId = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}_${safeName}`;

  const result = await new Promise<{ secure_url: string; public_id: string }>((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        folder: 'seg-onedesk',
        public_id: publicId,
        resource_type: 'raw',
      },
      (err, res) => {
        if (err || !res) {
          const msg =
            err instanceof Error
              ? err.message
              : typeof err === 'object' && err !== null && 'message' in err
                ? String((err as { message: unknown }).message)
                : 'Cloudinary upload failed';
          return reject(new Error(msg));
        }
        resolve({ secure_url: res.secure_url, public_id: res.public_id });
      }
    );
    stream.end(buffer);
  });

  return { url: result.secure_url, publicId: result.public_id };
}

export async function deleteFromCloudinary(publicId: string): Promise<void> {
  try {
    ensureCloudinary();
    await cloudinary.uploader.destroy(publicId, { resource_type: 'raw' });
  } catch {
    // ignore cleanup failure
  }
}

export function getSignedDownloadUrl(publicId: string): string {
  ensureCloudinary();
  return cloudinary.utils.private_download_url(publicId, '', {
    resource_type: 'raw',
    type: 'upload',
    expires_at: Math.floor(Date.now() / 1000) + 300,
  });
}
