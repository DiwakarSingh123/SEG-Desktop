import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { SESSION_HOURS } from '@/lib/constants';
import { pwCheck, withTx } from '@/lib/db';
import { audit, fail, handleError, safeUser, UserRow } from '@/lib/auth';

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const username = String(d.username ?? '').slice(0, 100);
    const password = String(d.password ?? '').slice(0, 500);
    const key = crypto.createHash('sha256').update(username.toLowerCase()).digest('hex');

    const result = withTx((db) => {
      const nowSec = Date.now() / 1000;
      const attempt = db.prepare('SELECT * FROM login_attempts WHERE key=?').get(key) as
        | { key: string; count: number; until: number }
        | undefined;
      if (attempt && attempt.until > nowSec && attempt.count >= 8) {
        fail('Too many attempts; try again later', 429);
      }

      const u = db.prepare('SELECT * FROM users WHERE username=? AND active=1').get(username) as
        | UserRow
        | undefined;
      if (!u || !pwCheck(password, u.hash)) {
        const count = attempt && attempt.until > nowSec ? attempt.count + 1 : 1;
        db.prepare('INSERT OR REPLACE INTO login_attempts VALUES(?,?,?)').run(key, count, nowSec + 900);
        return { error: true as const };
      }

      db.prepare('DELETE FROM login_attempts WHERE key=?').run(key);
      db.prepare('DELETE FROM sessions WHERE expires<?').run(nowSec);
      const token = crypto.randomBytes(32).toString('base64url');
      const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(
        tokenHash,
        u.id,
        nowSec + SESSION_HOURS * 3600
      );
      audit(db, u, 'login', 'user', u.id);
      return { error: false as const, user: u, token };
    });

    if (result.error) {
      fail('Invalid credentials', 401);
    }

    const res = NextResponse.json(safeUser(result.user));
    res.cookies.set('seg_session', result.token, {
      maxAge: SESSION_HOURS * 3600,
      httpOnly: true,
      secure: process.env.COOKIE_SECURE === '1',
      sameSite: 'strict',
      path: '/',
    });
    return res;
  } catch (err) {
    return handleError(err);
  }
}
