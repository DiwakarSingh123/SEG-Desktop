import { NextRequest, NextResponse } from 'next/server';
import { INSTITUTION_CODES, REQUIRED_DOCS } from '@/lib/constants';
import { deadlineIso, getDb, nextId, nowIso } from '@/lib/db';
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
    const db = await getDb();
    const u = await requireUser(req, db);

    const [bills, vendors, users, payments] = await Promise.all([
      db.collection('bills').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('vendors').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      db.collection('users').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      db.collection('payments').find({}, { projection: { _id: 0, bill: 1, amount: 1, status: 1 } }).toArray(),
    ]);

    const vendorMap = new Map(vendors.map((v) => [Number(v.id), String(v.name)]));
    const userMap = new Map(users.map((usr) => [Number(usr.id), String(usr.name)]));

    const paidMap = new Map<number, number>();
    const reservedMap = new Map<number, number>();
    for (const p of payments) {
      const bid = Number(p.bill);
      const amt = Number(p.amount || 0);
      if (p.status === 'paid') {
        paidMap.set(bid, (paidMap.get(bid) ?? 0) + amt);
      } else if (['requested', 'authorised', 'hold'].includes(String(p.status))) {
        reservedMap.set(bid, (reservedMap.get(bid) ?? 0) + amt);
      }
    }

    const result = bills
      .filter((b) => canBill(u, b))
      .map((b) =>
        enrich({
          ...b,
          vendor_name: vendorMap.get(Number(b.vendor)) || '—',
          owner_name: userMap.get(Number(b.owner)) || '—',
          creator_name: userMap.get(Number(b.creator)) || '—',
          paid: paidMap.get(Number(b.id)) ?? 0,
          reserved: reservedMap.get(Number(b.id)) ?? 0,
        })
      );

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
    need(u, 'bill_create');

    const org = textval(d, 'org');
    const dept = textval(d, 'dept');
    const cat = textval(d, 'category');
    if (!INSTITUTION_CODES.has(org) || !(cat in REQUIRED_DOCS)) {
      fail('Invalid institution, department or category');
    }

    const vendorId = Number(d.vendor);
    const v = await db.collection('vendors').findOne({ id: vendorId, org });
    if (!v) fail('Select a vendor from this institution');

    const gross = parseMoney(d.gross);
    const ded = parseMoney(d.deductions ?? 0);
    const requested = parseMoney(d.requested ?? 0);
    if (gross <= 0 || ded >= gross || requested > gross - ded) {
      fail('Invalid gross, deductions or recommended payment');
    }

    const route = (d.route ?? {}) as Record<string, unknown>;
    const roles = ['ceo', 'chairman'];
    const routing: Array<{ role: string; id: number }> = [];
    for (const r of roles) {
      const x = await requireStaff(db, route[r], org, r);
      if (x.id === u.id || routing.some((i) => i.id === x.id)) {
        fail('Use independent reviewers; submitter cannot approve own bill');
      }
      routing.push({ role: r, id: x.id });
    }

    const invoiceDate = textval(d, 'invoice_date', 10);
    const received = textval(d, 'received', 10);
    if (!isValidYmd(invoiceDate)) fail('Invalid invoice_date');
    if (!isValidYmd(received)) fail('Invalid received');

    const invoice = textval(d, 'invoice', 100);
    const dup = await db
      .collection('bills')
      .findOne({ org, vendor: Number(v.id), invoice }, { collation: { locale: 'en', strength: 2 } });
    if (dup) fail('Duplicate vendor invoice in this institution');

    const ts = nowIso();
    const newId = await nextId(db, 'bills');
    await db.collection('bills').insertOne({
      id: newId,
      org,
      dept,
      creator: u.id,
      vendor: Number(v.id),
      invoice,
      invoice_date: invoiceDate,
      received,
      category: cat,
      title: textval(d, 'title'),
      description: textval(d, 'description', 4000),
      gross,
      deductions: ded,
      requested,
      approved: 0,
      stage: 'submission',
      status: 'draft',
      owner: u.id,
      bucket_since: ts,
      due: deadlineIso(2),
      created: ts,
      updated: ts,
      remarks: '',
      vendor_account_name: textval(d, 'vendor_account_name', 200, false),
      vendor_bank_account: textval(d, 'vendor_bank_account', 30, false),
      vendor_ifsc: textval(d, 'vendor_ifsc', 15, false),
      vendor_upi: textval(d, 'vendor_upi', 100, false),
      route: JSON.stringify(routing),
      route_index: 0,
    });
    await audit(db, u, 'draft_created', 'bill', newId);
    return NextResponse.json({ id: newId });
  } catch (err) {
    return handleError(err);
  }
}
