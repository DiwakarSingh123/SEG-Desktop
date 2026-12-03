import { NextRequest, NextResponse } from 'next/server';
import { getDb, nowIso, withTx } from '@/lib/db';
import { audit, fail, handleError, inScope, need, requireUser, textval } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const u = requireUser(req, db);
    const rows = db
      .prepare('SELECT id,name,org,gstin,contact FROM vendors ORDER BY name')
      .all() as Array<Record<string, unknown>>;
    return NextResponse.json(rows.filter((x) => inScope(u, String(x.org))));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const id = withTx((db) => {
      const u = requireUser(req, db);
      need(u, 'vendor_manage');
      const org = textval(d, 'org');
      if (!inScope(u, org)) fail('Outside your institution', 403);
      try {
        const res = db
          .prepare('INSERT INTO vendors(name,org,gstin,contact,bank_ref,created) VALUES(?,?,?,?,?,?)')
          .run(textval(d, 'name'), org, textval(d, 'gstin', 30, false), textval(d, 'contact', 200, false), '', nowIso());
        const newId = Number(res.lastInsertRowid);
        audit(db, u, 'create', 'vendor', newId);
        return newId;
      } catch (err: unknown) {
        if (String(err).includes('UNIQUE')) fail('Vendor already exists');
        throw err;
      }
    });
    return NextResponse.json({ id });
  } catch (err) {
    return handleError(err);
  }
}
