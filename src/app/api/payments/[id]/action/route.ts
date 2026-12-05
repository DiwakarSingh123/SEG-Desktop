import { NextRequest, NextResponse } from 'next/server';
import { deadlineIso, getDb, nowIso } from '@/lib/db';
import {
  audit,
  fail,
  getPay,
  handleError,
  requireUser,
  textval,
} from '@/lib/auth';

function istTodayYmd(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    const d = (await req.json()) as Record<string, unknown>;
    const action = String(d.action ?? '');
    const remark = textval(d, 'remarks', 2000, false);

    const db = await getDb();
    const u = await requireUser(req, db);
    const { payment: p, bill: b } = await getPay(db, u, id);
    let status = String(p.status);
    let owner = Number(p.owner);
    let due: string | null = p.due ? String(p.due) : null;
    let bucket = String(p.bucket_since);
    let utr = String(p.utr ?? '');
    let paid = String(p.paid_at ?? '');
    let paymentMode = String(p.payment_mode ?? '');

    if (u.id !== owner) fail('Only current owner may act', 403);

    if (action === 'paid' && status === 'authorised' && u.role === 'chairman') {
      utr = textval(d, 'utr', 150);
      const rawMode = String(d.payment_mode ?? '').trim();
      if (rawMode && ['qr', 'upi', 'bank'].includes(rawMode)) {
        paymentMode = rawMode;
      }
      if (p.release_date && istTodayYmd() < String(p.release_date)) {
        fail('Payment is scheduled for a later date');
      }
      const dup = await db.collection('payments').findOne({ utr, status: 'paid' });
      if (dup) fail('UTR/reference already recorded');
      paid = nowIso();
      status = 'paid';
      due = null;
    } else if (action === 'hold' && status === 'authorised' && u.role === 'chairman' && remark) {
      status = 'hold';
    } else if (action === 'resume' && status === 'hold' && u.role === 'chairman' && remark) {
      status = 'authorised';
    } else if (action === 'cancel' && status === 'authorised' && u.role === 'chairman' && remark) {
      status = 'cancelled';
      due = null;
    } else {
      fail('Invalid payment action or missing reason');
    }

    await db.collection('payments').updateOne(
      { id },
      {
        $set: {
          status,
          owner,
          bucket_since: bucket,
          due,
          updated: nowIso(),
          utr,
          paid_at: paid,
          payment_mode: paymentMode,
          remarks: remark,
        },
      }
    );

    await audit(
      db,
      u,
      action,
      'payment',
      id,
      JSON.stringify({
        from: p.status,
        to: status,
        previous_owner: p.owner,
        bucket_since: p.bucket_since,
        previous_due: p.due,
        remarks: remark,
        utr,
      })
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
