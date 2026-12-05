import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_HOURS } from '@/lib/constants';
import { getDb, pwCheck } from '@/lib/db';
import { audit, fail, handleError, safeUser, UserRow } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const username = String(d.username ?? '').trim().slice(0, 100);
    const password = String(d.password ?? '').slice(0, 500);
    const key = crypto.createHash('sha256').update(username.toLowerCase()).digest('hex');

    const db = await getDb();
    const nowSec = Date.now() / 1000;
    const attempt = (await db.collection('login_attempts').findOne({ key })) as
      | { key: string; count: number; until: number }
      | null;

    if (attempt && attempt.until > nowSec && attempt.count >= 8) {
      fail('Too many attempts; try again later', 429);
    }

    const u = (await db
      .collection('users')
      .findOne({ username, active: 1 }, { collation: { locale: 'en', strength: 2 } })) as unknown as
      | UserRow
      | null;

    if (!u || !pwCheck(password, u.hash)) {
      const count = attempt && attempt.until > nowSec ? attempt.count + 1 : 1;
      await db
        .collection('login_attempts')
        .updateOne({ key }, { $set: { key, count, until: nowSec + 900 } }, { upsert: true });
      fail('Invalid credentials', 401);
    }

    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    await Promise.all([
      attempt ? db.collection('login_attempts').deleteOne({ key }) : Promise.resolve(),
      db.collection('sessions').deleteMany({ expires: { $lt: nowSec } }),
      db.collection('sessions').insertOne({
        token: tokenHash,
        user_id: u.id,
        expires: nowSec + SESSION_HOURS * 3600,
      }),
      audit(db, u, 'login', 'user', u.id),
    ]);

    const res = NextResponse.json(safeUser(u));
    res.cookies.set('seg_session', token, {
      maxAge: SESSION_HOURS * 3600,
      httpOnly: true,
      secure: process.env.COOKIE_SECURE === '1' || process.env.VERCEL === '1',
      sameSite: 'strict',
      path: '/',
    });
    return res;
  } catch (err) {
    return handleError(err);
  }
}
