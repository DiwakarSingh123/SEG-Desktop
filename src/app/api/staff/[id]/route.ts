import { NextRequest, NextResponse } from 'next/server';
import { PERMS, ROLES } from '@/lib/constants';
import { withTx } from '@/lib/db';
import { audit, fail, handleError, requireUser, UserRow } from '@/lib/auth';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    const d = (await req.json()) as Record<string, unknown>;

    withTx((db) => {
      const u = requireUser(req, db);
      if (u.role !== 'admin' || u.id === id) fail('Cannot modify this account', 403);
      const old = db.prepare('SELECT * FROM users WHERE id=?').get(id) as UserRow | undefined;
      if (!old) fail('Unknown user', 404);

      const active = d.active !== undefined ? (d.active ? 1 : 0) : old.active;
      const role = String(d.role ?? old.role);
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
        const bCnt = (
          db.prepare("SELECT count(*) as c FROM bills WHERE owner=? AND status IN ('pending','hold','draft')").get(id) as {
            c: number;
          }
        ).c;
        const pCnt = (
          db
            .prepare("SELECT count(*) as c FROM payments WHERE owner=? AND status IN ('requested','authorised','hold')")
            .get(id) as { c: number }
        ).c;
        const tCnt = (
          db.prepare("SELECT count(*) as c FROM tasks WHERE owner=? AND status!='closed'").get(id) as { c: number }
        ).c;
        if (bCnt + pCnt + tCnt > 0) {
          fail('Reassign or close open bucket items first');
        }
      }

      db.prepare('UPDATE users SET active=?,role=?,permissions=? WHERE id=?').run(
        active,
        role,
        JSON.stringify(perms),
        id
      );
      db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);
      audit(
        db,
        u,
        'update_access',
        'user',
        id,
        JSON.stringify({ role, active, permissions: perms })
      );
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
