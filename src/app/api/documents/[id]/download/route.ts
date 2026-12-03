import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { FILES_DIR, getDb } from '@/lib/db';
import { docAccess, fail, handleError, requireUser } from '@/lib/auth';

export async function GET(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    const db = getDb();
    const u = requireUser(req, db);
    const doc = db.prepare('SELECT * FROM documents WHERE id=?').get(id) as Record<string, unknown> | undefined;
    if (!doc || !docAccess(db, u, doc)) {
      fail('Document not found', 404);
    }

    const filePath = path.join(FILES_DIR, String(doc.storage));
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      fail('Document file unavailable', 404);
    }

    const data = fs.readFileSync(filePath);
    const filename = String(doc.filename).replace(/["\r\n]/g, '');
    return new NextResponse(data, {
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
