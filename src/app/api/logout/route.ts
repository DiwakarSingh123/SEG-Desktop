import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { handleError } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const token = req.cookies.get('seg_session')?.value || '';
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const db = await getDb();
    await db.collection('sessions').deleteOne({ token: tokenHash });
    const res = NextResponse.json({ ok: true });
    res.cookies.delete('seg_session');
    return res;
  } catch (err) {
    return handleError(err);
  }
}
