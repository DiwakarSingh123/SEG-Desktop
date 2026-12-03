import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_SLA, PERMS, REQUIRED_DOCS, ROLES } from '@/lib/constants';
import { getDb, withTx } from '@/lib/db';
import { audit, fail, handleError, requireUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    requireUser(req, db);
    const row = db.prepare('SELECT value FROM settings WHERE key=?').get('sla') as { value: string };
    return NextResponse.json({
      sla: JSON.parse(row.value),
      roles: ROLES,
      permissions: PERMS,
      required: REQUIRED_DOCS,
    });
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    withTx((db) => {
      const u = requireUser(req, db);
      if (u.role !== 'admin') fail('Administrator only', 403);
      const sla = (d.sla ?? {}) as Record<string, unknown>;
      const defaultKeys = Object.keys(DEFAULT_SLA).sort();
      const inputKeys = Object.keys(sla).sort();
      if (
        defaultKeys.length !== inputKeys.length ||
        defaultKeys.some((k, i) => k !== inputKeys[i]) ||
        Object.values(sla).some((x) => typeof x !== 'number' || !Number.isInteger(x) || x < 1 || x > 365)
      ) {
        fail('SLA must be between 1 and 365 calendar days');
      }
      db.prepare('UPDATE settings SET value=? WHERE key=?').run(JSON.stringify(sla), 'sla');
      audit(db, u, 'change_sla', 'settings', 'sla', JSON.stringify(sla));
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
