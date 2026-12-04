import { NextRequest, NextResponse } from 'next/server';
import { getSignedDownloadUrl } from '@/lib/cloudinary';
import { getDb } from '@/lib/db';
import { docAccess, fail, handleError, requireUser } from '@/lib/auth';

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

    const fileUrl = String(doc.storage || '');
    if (!fileUrl.startsWith('http')) {
      fail('Document file unavailable', 404);
    }

    let remoteRes = await fetch(fileUrl);
    if (!remoteRes.ok && doc.public_id) {
      const signedUrl = getSignedDownloadUrl(String(doc.public_id));
      remoteRes = await fetch(signedUrl);
    }
    if (!remoteRes.ok) {
      fail('Document file unavailable', 404);
    }
    const buf = Buffer.from(await remoteRes.arrayBuffer());
    const filename = String(doc.filename).replace(/["\r\n]/g, '');

    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename="${filename}"`,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
