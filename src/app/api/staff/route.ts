import { NextRequest, NextResponse } from 'next/server';
import { GLOBAL_ROLES, ROLES } from '@/lib/constants';
import { getDb, nextId, nowIso, pwHash } from '@/lib/db';
import { audit, fail, handleError, requireUser, textval } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const u = await requireUser(req, db);
    const rows = (await db
      .collection('users')
      .find({}, { projection: { _id: 0, hash: 0, created: 0 } })
      .sort({ name: 1 })
      .toArray()) as Array<Record<string, unknown>>;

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
    const db = await getDb();
    const u = await requireUser(req, db);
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

    const exists = await db
      .collection('users')
      .findOne({ username }, { collation: { locale: 'en', strength: 2 } });
    if (exists) fail('Username already exists');

    const newId = await nextId(db, 'users');
    await db.collection('users').insertOne({
      id: newId,
      username,
      name: textval(d, 'name'),
      role,
      org: textval(d, 'org'),
      dept: textval(d, 'dept'),
      hash: pwHash(p),
      active: 1,
      permissions: '{}',
      created: nowIso(),
    });
    await audit(db, u, 'create', 'user', newId);
    return NextResponse.json({ id: newId });
  } catch (err) {
    return handleError(err);
  }
}
