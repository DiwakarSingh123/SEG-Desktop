import { NextRequest, NextResponse } from 'next/server';
import { GLOBAL_ROLES, ROLES } from '@/lib/constants';
import { getDb, nowIso, pwHash, withTx } from '@/lib/db';
import { audit, fail, handleError, requireUser, textval } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const u = requireUser(req, db);
    const rows = db
      .prepare('SELECT id,username,name,role,org,dept,active,permissions FROM users ORDER BY name')
      .all() as Array<Record<string, unknown>>;

    const filtered = rows
      .filter(
        (x) =>
          (GLOBAL_ROLES.has(u.role) || x.org === u.org || GLOBAL_ROLES.has(String(x.role))) &&
          (x.active || u.role === 'admin')
      )
      .map((x) => {
        if (GLOBAL_ROLES.has(u.role)) return x;
        const { permissions: _p, username: _u, ...rest } = x;
        return rest;
      });

    return NextResponse.json(filtered);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const id = withTx((db) => {
      const u = requireUser(req, db);
      if (u.role !== 'admin') fail('Administrator only', 403);
      const role = textval(d, 'role');
      const p = textval(d, 'password', 200);
      const username = textval(d, 'username', 100);
      if (
        !ROLES.includes(role as (typeof ROLES)[number]) ||
        p.length < 12 ||
        !/^[A-Za-z0-9_.@-]+$/.test(username)
      ) {
        fail('Invalid role, username or password (minimum 12 characters)');
      }
      try {
        const res = db
          .prepare('INSERT INTO users(username,name,role,org,dept,hash,created) VALUES(?,?,?,?,?,?,?)')
          .run(username, textval(d, 'name'), role, textval(d, 'org'), textval(d, 'dept'), pwHash(p), nowIso());
        const newId = Number(res.lastInsertRowid);
        audit(db, u, 'create', 'user', newId);
        return newId;
      } catch (err: unknown) {
        if (String(err).includes('UNIQUE')) fail('Username already exists');
        throw err;
      }
    });
    return NextResponse.json({ id });
  } catch (err) {
    return handleError(err);
  }
}
