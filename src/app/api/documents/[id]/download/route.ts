import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { getSignedDownloadUrl } from '@/lib/cloudinary';
import { getDb } from '@/lib/db';
import { docAccess, fail, handleError, requireUser } from '@/lib/auth';

const MIME_MAP: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    const db = await getDb();
    const u = await requireUser(req, db);
    const doc = (await db.collection('documents').findOne({ id }, { projection: { _id: 0 } })) as Record<
      string,
      unknown
    > | null;
    if (!doc || !(await docAccess(db, u, doc))) {
      fail('Document not found', 404);
    }

    let buf: Buffer | null = null;
    const fileUrl = String(doc.storage || '');
    if (fileUrl.startsWith('http')) {
      let remoteRes = await fetch(fileUrl);
      if (!remoteRes.ok && doc.public_id) {
        remoteRes = await fetch(getSignedDownloadUrl(String(doc.public_id)));
      }
      if (remoteRes.ok) {
        buf = Buffer.from(await remoteRes.arrayBuffer());
      }
    }

    if (!buf) {
      const blob = (await db.collection('file_blobs').findOne({ id })) as { data?: { buffer?: Buffer } | Buffer } | null;
      if (blob?.data) {
        buf = Buffer.isBuffer(blob.data) ? blob.data : Buffer.from(blob.data.buffer ?? (blob.data as unknown as Uint8Array));
      }
    }

    if (!buf) {
      fail('Document file unavailable', 404);
    }

    const filename = String(doc.filename).replace(/["\r\n]/g, '');
    const ext = path.extname(filename).toLowerCase();
    const contentType = MIME_MAP[ext] || String(doc.mime || 'application/octet-stream');

    return new NextResponse(new Uint8Array(buf), {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Content-Disposition': `inline; filename="${filename}"`,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
