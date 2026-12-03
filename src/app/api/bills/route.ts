import { NextRequest, NextResponse } from 'next/server';
import { REQUIRED_DOCS } from '@/lib/constants';
import { deadlineIso, getDb, nowIso, withTx } from '@/lib/db';
import {
  audit,
  canBill,
  enrich,
  fail,
  handleError,
  inScope,
  isValidYmd,
  need,
  parseMoney,
  requireStaff,
  requireUser,
  textval,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const u = requireUser(req, db);
    const rows = db
      .prepare(
        `SELECT b.*,v.name vendor_name,o.name owner_name,u.name creator_name,
        COALESCE((SELECT SUM(amount) FROM payments WHERE bill=b.id AND status='paid'),0) paid,
        COALESCE((SELECT SUM(amount) FROM payments WHERE bill=b.id AND status IN ('requested','authorised','hold')),0) reserved
        FROM bills b
        JOIN vendors v ON v.id=b.vendor
        JOIN users o ON o.id=b.owner
        JOIN users u ON u.id=b.creator
        ORDER BY b.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return NextResponse.json(rows.filter((b) => canBill(u, b)).map((b) => enrich(b)));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const id = withTx((db) => {
      const u = requireUser(req, db);
      need(u, 'bill_create');
      const org = textval(d, 'org');
      const dept = textval(d, 'dept');
      const cat = textval(d, 'category');
      if (!inScope(u, org, dept) || !(cat in REQUIRED_DOCS)) {
        fail('Invalid institution, department or category');
      }
      const vendorId = Number(d.vendor);
      const v = db.prepare('SELECT * FROM vendors WHERE id=? AND org=?').get(vendorId, org) as
        | { id: number }
        | undefined;
      if (!v) fail('Select a vendor from this institution');

      const gross = parseMoney(d.gross);
      const ded = parseMoney(d.deductions ?? 0);
      const requested = parseMoney(d.requested ?? 0);
      if (gross <= 0 || ded >= gross || requested > gross - ded) {
        fail('Invalid gross, deductions or recommended payment');
      }

      const route = (d.route ?? {}) as Record<string, unknown>;
      const roles = [
        'hod',
        ...(cat === 'purchase' ? ['gate', 'store'] : []),
        'accounts',
        ...(route.ceo ? ['ceo'] : []),
        'chairman',
      ];
      const routing: Array<{ role: string; id: number }> = [];
      for (const r of roles) {
        const x = requireStaff(db, route[r], org, r);
        if (r === 'hod' && x.dept !== dept) {
          fail('HOD must belong to the department');
        }
        if (x.id === u.id || routing.some((i) => i.id === x.id)) {
          fail('Use independent reviewers; submitter cannot approve own bill');
        }
        routing.push({ role: r, id: x.id });
      }

      const invoiceDate = textval(d, 'invoice_date', 10);
      const received = textval(d, 'received', 10);
      if (!isValidYmd(invoiceDate)) fail('Invalid invoice_date');
      if (!isValidYmd(received)) fail('Invalid received');

      const ts = nowIso();
      try {
        const res = db
          .prepare(
            `INSERT INTO bills(org,dept,creator,vendor,invoice,invoice_date,received,category,title,description,gross,deductions,requested,stage,status,owner,bucket_since,due,created,updated,route)
            VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
          )
          .run(
            org,
            dept,
            u.id,
            v.id,
            textval(d, 'invoice', 100),
            invoiceDate,
            received,
            cat,
            textval(d, 'title'),
            textval(d, 'description', 4000),
            gross,
            ded,
            requested,
            'submission',
            'draft',
            u.id,
            ts,
            deadlineIso(2),
            ts,
            ts,
            JSON.stringify(routing)
          );
        const newId = Number(res.lastInsertRowid);
        audit(db, u, 'draft_created', 'bill', newId);
        return newId;
      } catch (err: unknown) {
        if (String(err).includes('UNIQUE')) fail('Duplicate vendor invoice in this institution');
        throw err;
      }
    });
    return NextResponse.json({ id });
  } catch (err) {
    return handleError(err);
  }
}
