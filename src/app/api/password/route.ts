import { NextRequest, NextResponse } from 'next/server';
import { getDb, pwCheck, pwHash } from '@/lib/db';
import { audit, fail, handleError, requireUser, textval } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const nextPassword = textval(d, 'new', 200);
    if (nextPassword.length < 12) fail('Use at least 12 characters');

    const db = await getDb();
    const u = await requireUser(req, db);
    if (!pwCheck(String(d.old ?? ''), u.hash)) {
      fail('Incorrect current password');
    }
    await db.collection('users').updateOne({ id: u.id }, { $set: { hash: pwHash(nextPassword) } });
    await db.collection('sessions').deleteMany({ user_id: u.id });
    await audit(db, u, 'password_changed', 'user', u.id);

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
