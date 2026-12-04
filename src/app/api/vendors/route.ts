import { NextRequest, NextResponse } from 'next/server';
import { getDb, nextId, nowIso } from '@/lib/db';
import { audit, fail, handleError, inScope, need, requireUser, textval } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const u = await requireUser(req, db);
    const rows = (await db
      .collection('vendors')
      .find({}, { projection: { _id: 0, bank_ref: 0, created: 0 } })
      .sort({ name: 1 })
      .toArray()) as Array<Record<string, unknown>>;
    return NextResponse.json(rows.filter((x) => inScope(u, String(x.org))));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const db = await getDb();
    const u = await requireUser(req, db);
    need(u, 'vendor_manage');
    const org = textval(d, 'org');
    if (!inScope(u, org)) fail('Outside your institution', 403);

    const name = textval(d, 'name');
    const exists = await db.collection('vendors').findOne({ name, org });
    if (exists) fail('Vendor already exists');

    const newId = await nextId(db, 'vendors');
    await db.collection('vendors').insertOne({
      id: newId,
      name,
      org,
      gstin: textval(d, 'gstin', 30, false),
      contact: textval(d, 'contact', 200, false),
      bank_ref: '',
      created: nowIso(),
    });
    await audit(db, u, 'create', 'vendor', newId);
    return NextResponse.json({ id: newId });
  } catch (err) {
    return handleError(err);
  }
}
