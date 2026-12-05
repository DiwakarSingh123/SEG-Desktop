import { NextRequest, NextResponse } from 'next/server';
import { PERMS, ROLES } from '@/lib/constants';
import { getDb } from '@/lib/db';
import { audit, fail, handleError, requireUser, UserRow } from '@/lib/auth';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    const d = (await req.json()) as Record<string, unknown>;

    const db = await getDb();
    const u = await requireUser(req, db);
    if (u.role !== 'admin' || u.id === id) fail('Cannot modify this account', 403);
    const old = (await db.collection('users').findOne({ id })) as unknown as UserRow | null;
    if (!old) fail('Unknown user', 404);

    const active = d.active !== undefined ? (d.active ? 1 : 0) : old.active;
    const role = String(d.role ?? old.role);
    const name = String(d.name ?? old.name).trim() || String(old.name);
    const dept = String(d.dept ?? old.dept).trim() || String(old.dept);
    const perms = (d.permissions ?? JSON.parse(old.permissions || '{}')) as Record<string, unknown>;
    if (
      !ROLES.includes(role as (typeof ROLES)[number]) ||
      typeof perms !== 'object' ||
      perms === null ||
      Array.isArray(perms) ||
      Object.entries(perms).some(
        ([k, v]) => !PERMS.includes(k as (typeof PERMS)[number]) || typeof v !== 'boolean'
      )
    ) {
      fail('Invalid permissions');
    }

    if (!active || role !== old.role) {
      const [bCnt, pCnt, tCnt] = await Promise.all([
        db.collection('bills').countDocuments({ owner: id, status: { $in: ['pending', 'hold', 'draft'] } }),
        db.collection('payments').countDocuments({ owner: id, status: { $in: ['requested', 'authorised', 'hold'] } }),
        db.collection('tasks').countDocuments({ owner: id, status: { $ne: 'closed' } }),
      ]);
      if (bCnt + pCnt + tCnt > 0) {
        fail('Reassign or close open bucket items first');
      }
    }

    await db
      .collection('users')
      .updateOne({ id }, { $set: { active, role, permissions: JSON.stringify(perms), name, dept } });
    await db.collection('sessions').deleteMany({ user_id: id });
    await audit(db, u, 'update_access', 'user', id, JSON.stringify({ role, active, permissions: perms }));

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
