import { NextRequest, NextResponse } from 'next/server';
import { deadlineIso, getDb, nextId, nowIso } from '@/lib/db';
import {
  audit,
  fail,
  getBill,
  getSla,
  handleError,
  inScope,
  parseMoney,
  requireUser,
  textval,
} from '@/lib/auth';
import {
  getEasebuzzConfig,
  initiateEasebuzzGateway,
  initiateEasebuzzWire,
  isEasebuzzConfigured,
} from '@/lib/easebuzz';

export async function POST(req: NextRequest) {
  try {
    if (!isEasebuzzConfigured()) {
      fail('Easebuzz credentials (EASEBUZZ_KEY, EASEBUZZ_SALT) are not configured in .env', 400);
    }

    const d = (await req.json()) as Record<string, unknown>;
    const db = await getDb();
    const u = await requireUser(req, db);
    if (u.role !== 'chairman') {
      fail('Only Chairman may complete payment via Easebuzz', 403);
    }

    const b = await getBill(db, u, Number(d.bill));
    if (!inScope(u, String(b.org), String(b.dept)) || b.status !== 'approved') {
      fail('Bill is not approved for payment', 403);
    }

    const amount = parseMoney(d.amount);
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

    const paymentMode = String(d.payment_mode || 'qr');
    if (!['qr', 'upi', 'bank'].includes(paymentMode)) {
      fail('Invalid payment method');
    }

    const vendor = (await db.collection('vendors').findOne({ id: Number(b.vendor) })) as Record<
      string,
      unknown
    > | null;
    const remarks = textval(d, 'remarks', 2000, false);

    const ts = nowIso();
    const pdue = deadlineIso(await getSla(db, 'payment'));
    const newId = await nextId(db, 'payments');
    const txnid = `ONEDESK-${newId}-${Date.now()}`;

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
      payment_mode: paymentMode,
      easebuzz_txnid: txnid,
      remarks,
      paid_at: '',
      release_date: '',
    });

    const { wireAccount } = getEasebuzzConfig();
    if (wireAccount) {
      try {
        const upiHandle = String(b.vendor_upi || vendor?.upi || '').trim();
        const acctNo = String(b.vendor_bank_account || vendor?.bank_account || '').trim();
        const ifsc = String(b.vendor_ifsc || vendor?.ifsc || '').trim();
        const beneName = String(b.vendor_account_name || vendor?.account_name || vendor?.name || 'Vendor').trim();

        if (paymentMode === 'bank' && (!acctNo || !ifsc)) {
          fail('Vendor bank account number and IFSC are required for bank transfer');
        }
        if ((paymentMode === 'upi' || paymentMode === 'qr') && !upiHandle) {
          fail('Vendor UPI ID is required for Easebuzz UPI/QR payout');
        }

        const wireRes = await initiateEasebuzzWire({
          unique_request_number: txnid,
          amount: amount / 100,
          payment_mode: paymentMode === 'bank' ? 'IMPS' : 'UPI',
          beneficiary_name: beneName,
          account_number: paymentMode === 'bank' ? acctNo : undefined,
          ifsc: paymentMode === 'bank' ? ifsc : undefined,
          upi_handle: paymentMode === 'bank' ? undefined : upiHandle,
        });

        await db.collection('payments').updateOne(
          { id: newId },
          {
            $set: {
              status: 'paid',
              utr: wireRes.utr,
              easebuzz_id: wireRes.transferId,
              paid_at: nowIso(),
              due: null,
              updated: nowIso(),
            },
          }
        );
        await audit(db, u, 'paid', 'payment', newId, JSON.stringify({ via: 'easebuzz_wire', utr: wireRes.utr }));
        return NextResponse.json({ mode: 'wire', paymentId: newId, utr: wireRes.utr });
      } catch (err) {
        await db.collection('payments').updateOne(
          { id: newId },
          { $set: { status: 'cancelled', due: null, updated: nowIso(), remarks: (err as Error).message } }
        );
        throw err;
      }
    }

    const origin = req.nextUrl.origin;
    const callbackUrl = `${origin}/api/payments/easebuzz/callback`;
    const gw = await initiateEasebuzzGateway({
      txnid,
      amount: (amount / 100).toFixed(2),
      productinfo: `BILL-${b.id}`,
      firstname: String(u.name || 'Chairman').slice(0, 50),
      email: process.env.EASEBUZZ_DEFAULT_EMAIL || 'finance@segonedesk.local',
      phone: String(vendor?.contact || '9999999999').replace(/\D/g, '').slice(-10) || '9999999999',
      surl: callbackUrl,
      furl: callbackUrl,
      show_payment_mode: paymentMode === 'bank' ? 'NB' : 'UPI',
    });

    await audit(db, u, 'easebuzz_initiated', 'payment', newId, JSON.stringify({ txnid, payment_mode: paymentMode }));
    return NextResponse.json({ mode: 'gateway', paymentId: newId, payUrl: gw.payUrl });
  } catch (err) {
    return handleError(err);
  }
}
