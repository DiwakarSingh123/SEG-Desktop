import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_SLA, PERMS, REQUIRED_DOCS, ROLES } from '@/lib/constants';
import { getDb } from '@/lib/db';
import { audit, fail, handleError, requireUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    await requireUser(req, db);
    const row = (await db.collection('settings').findOne({ key: 'sla' })) as { value?: string } | null;
    return NextResponse.json({
      sla: row?.value ? JSON.parse(row.value) : DEFAULT_SLA,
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
    const db = await getDb();
    const u = await requireUser(req, db);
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
    await db
      .collection('settings')
      .updateOne({ key: 'sla' }, { $set: { value: JSON.stringify(sla) } }, { upsert: true });
    await audit(db, u, 'change_sla', 'settings', 'sla', JSON.stringify(sla));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
