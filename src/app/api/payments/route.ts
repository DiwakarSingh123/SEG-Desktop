import { NextRequest, NextResponse } from 'next/server';
import { deadlineIso, getDb, nowIso, withTx } from '@/lib/db';
import {
  audit,
  canPay,
  enrich,
  fail,
  getBill,
  getSla,
  handleError,
  inScope,
  isValidYmd,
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
        `SELECT p.*,b.org,b.dept,b.title,b.invoice,b.approved,v.name vendor_name,o.name owner_name
        FROM payments p
        JOIN bills b ON b.id=p.bill
        JOIN vendors v ON v.id=b.vendor
        JOIN users o ON o.id=p.owner
        ORDER BY p.id DESC`
      )
      .all() as Array<Record<string, unknown>>;

    return NextResponse.json(rows.filter((p) => canPay(u, p, p)).map((p) => enrich(p)));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const id = withTx((db) => {
      const u = requireUser(req, db);
      const b = getBill(db, u, Number(d.bill));
      const amount = parseMoney(d.amount);

      if (
        !['chairman', 'finance', 'accounts', 'ceo'].includes(u.role) ||
        !inScope(u, String(b.org), String(b.dept)) ||
        b.status !== 'approved'
      ) {
        fail('Only authorised finance roles may prepare approved bills', 403);
      }

      const resRow = db
        .prepare(
          "SELECT COALESCE(SUM(amount),0) as total FROM payments WHERE bill=? AND status IN ('requested','authorised','hold','paid')"
        )
        .get(Number(b.id)) as { total: number };
      if (amount <= 0 || amount > Number(b.approved) - resRow.total) {
        fail('Payment exceeds uncommitted approved balance');
      }

      const chairman = requireStaff(db, d.chairman, String(b.org), 'chairman');
      const release = requireStaff(db, d.finance, String(b.org), 'finance');
      const status = u.role === 'chairman' ? 'authorised' : 'requested';
      const owner = status === 'authorised' ? release.id : chairman.id;
      const scheduled = textval(d, 'release_date', 10, false);
      if (scheduled && !isValidYmd(scheduled)) {
        fail('Invalid release date');
      }

      let pdue = deadlineIso(getSla(db, status === 'authorised' ? 'payment' : 'chairman'));
      if (status === 'authorised' && scheduled) {
        const schedIso = new Date(`${scheduled}T23:59:59+05:30`).toISOString().replace(/\.\d{3}Z$/, 'Z');
        if (schedIso > pdue) pdue = schedIso;
      }

      const ts = nowIso();
      const res = db
        .prepare(
          'INSERT INTO payments(bill,amount,status,owner,creator,bucket_since,due,created,updated,remarks,release_date) VALUES(?,?,?,?,?,?,?,?,?,?,?)'
        )
        .run(
          b.id as number,
          amount,
          status,
          owner,
          u.id,
          ts,
          pdue,
          ts,
          ts,
          textval(d, 'remarks', 2000, false),
          scheduled
        );
      const newId = Number(res.lastInsertRowid);
      audit(
        db,
        u,
        'create_' + status,
        'payment',
        newId,
        JSON.stringify({ bill: b.id, amount_paise: amount, finance: release.id })
      );
      return newId;
    });

    return NextResponse.json({ id });
  } catch (err) {
    return handleError(err);
  }
}
