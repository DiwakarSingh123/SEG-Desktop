import { NextRequest, NextResponse } from 'next/server';
import { deadlineIso, nowIso, withTx } from '@/lib/db';
import {
  audit,
  fail,
  getPay,
  getSla,
  handleError,
  requireStaff,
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

    withTx((db) => {
      const u = requireUser(req, db);
      const { payment: p, bill: b } = getPay(db, u, id);
      let status = String(p.status);
      let owner = Number(p.owner);
      let due: string | null = p.due ? String(p.due) : null;
      let bucket = String(p.bucket_since);
      let utr = String(p.utr ?? '');
      let paid = String(p.paid_at ?? '');

      if (u.id !== owner) fail('Only current owner may act', 403);

      if (action === 'authorise' && status === 'requested' && u.role === 'chairman') {
        const release = requireStaff(db, d.finance, String(b.org), 'finance');
        owner = release.id;
        status = 'authorised';
        bucket = nowIso();
        due = deadlineIso(getSla(db, 'payment'));
        if (p.release_date) {
          const schedIso = new Date(`${p.release_date}T23:59:59+05:30`)
            .toISOString()
            .replace(/\.\d{3}Z$/, 'Z');
          if (schedIso > due) due = schedIso;
        }
      } else if (action === 'paid' && status === 'authorised' && u.role === 'finance') {
        utr = textval(d, 'utr', 150);
        if (p.release_date && istTodayYmd() < String(p.release_date)) {
          fail('Payment is scheduled for a later date');
        }
        const dup = db.prepare("SELECT id FROM payments WHERE utr=? AND status='paid'").get(utr);
        if (dup) fail('UTR/reference already recorded');
        paid = nowIso();
        status = 'paid';
        due = null;
      } else if (action === 'hold' && status === 'authorised' && u.role === 'finance' && remark) {
        status = 'hold';
      } else if (action === 'resume' && status === 'hold' && u.role === 'finance' && remark) {
        status = 'authorised';
      } else if (action === 'cancel' && status === 'requested' && u.role === 'chairman' && remark) {
        status = 'cancelled';
        due = null;
      } else {
        fail('Invalid payment action or missing reason');
      }

      db.prepare(
        'UPDATE payments SET status=?,owner=?,bucket_since=?,due=?,updated=?,utr=?,paid_at=?,remarks=? WHERE id=?'
      ).run(status, owner, bucket, due, nowIso(), utr, paid, remark, id);

      audit(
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
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
