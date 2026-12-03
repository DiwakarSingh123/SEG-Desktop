import { NextRequest, NextResponse } from 'next/server';
import { pwCheck, pwHash, withTx } from '@/lib/db';
import { audit, fail, handleError, requireUser, textval } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const nextPassword = textval(d, 'new', 200);
    if (nextPassword.length < 12) fail('Use at least 12 characters');

    withTx((db) => {
      const u = requireUser(req, db);
      if (!pwCheck(String(d.old ?? ''), u.hash)) {
        fail('Incorrect current password');
      }
      db.prepare('UPDATE users SET hash=? WHERE id=?').run(pwHash(nextPassword), u.id);
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(u.id);
      audit(db, u, 'password_changed', 'user', u.id);
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
