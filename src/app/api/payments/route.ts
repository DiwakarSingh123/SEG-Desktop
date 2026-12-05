import { NextRequest, NextResponse } from 'next/server';
import { deadlineIso, getDb, nextId, nowIso } from '@/lib/db';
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
  requireUser,
  textval,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const u = await requireUser(req, db);

    const [payments, bills, vendors, users] = await Promise.all([
      db.collection('payments').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('bills').find({}, { projection: { _id: 0 } }).toArray(),
      db.collection('vendors').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      db.collection('users').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
    ]);

    const billMap = new Map(bills.map((b) => [Number(b.id), b]));
    const vendorMap = new Map(vendors.map((v) => [Number(v.id), String(v.name)]));
    const userMap = new Map(users.map((usr) => [Number(usr.id), String(usr.name)]));

    const result = [];
    for (const p of payments) {
      const b = billMap.get(Number(p.bill));
      if (!b) continue;
      if (canPay(u, b, p)) {
        result.push(
          enrich({
            ...p,
            org: b.org,
            dept: b.dept,
            title: b.title,
            invoice: b.invoice,
            approved: b.approved,
            vendor_name: vendorMap.get(Number(b.vendor)) || '—',
            owner_name: userMap.get(Number(p.owner)) || '—',
          })
        );
      }
    }

    return NextResponse.json(result);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const db = await getDb();
    const u = await requireUser(req, db);
    const b = await getBill(db, u, Number(d.bill));
    const amount = parseMoney(d.amount);

    if (
      !['chairman', 'ceo'].includes(u.role) ||
      !inScope(u, String(b.org), String(b.dept)) ||
      b.status !== 'approved'
    ) {
      fail('Only Chairman or CEO may prepare approved bills for payment', 403);
    }

    const existingPays = await db
      .collection('payments')
      .find(
        { bill: Number(b.id), status: { $in: ['requested', 'authorised', 'hold', 'paid'] } },
        { projection: { amount: 1 } }
      )
      .toArray();
    const reserved = existingPays.reduce((s, p) => s + Number(p.amount || 0), 0);

    if (amount <= 0 || amount > Number(b.approved) - reserved) {
      fail('Payment exceeds uncommitted approved balance');
    }

    const scheduled = textval(d, 'release_date', 10, false);
    if (scheduled && !isValidYmd(scheduled)) {
      fail('Invalid release date');
    }

    const ts = nowIso();
    const pdue = deadlineIso(await getSla(db, 'payment'));
    const newId = await nextId(db, 'payments');
    await db.collection('payments').insertOne({
      id: newId,
      bill: Number(b.id),
      amount,
      status: 'authorised',
      owner: u.id,
      creator: u.id,
      bucket_since: ts,
      due: pdue,
      created: ts,
      updated: ts,
      utr: '',
      remarks: textval(d, 'remarks', 2000, false),
      paid_at: '',
      release_date: scheduled,
    });
    await audit(
      db,
      u,
      'create_authorised',
      'payment',
      newId,
      JSON.stringify({ bill: b.id, amount_paise: amount })
    );

    return NextResponse.json({ id: newId });
  } catch (err) {
    return handleError(err);
  }
}
