import { NextRequest, NextResponse } from 'next/server';
import { getDb, nowIso } from '@/lib/db';
import { verifyEasebuzzGatewayHash } from '@/lib/easebuzz';

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const params: Record<string, string> = {};
  for (const [k, v] of form.entries()) {
    params[k] = String(v);
  }

  const txnid = params.txnid || '';
  const status = params.status || '';
  const origin = req.nextUrl.origin;

  if (!verifyEasebuzzGatewayHash(params)) {
    return NextResponse.redirect(`${origin}/?page=payments&easebuzz=failed&reason=Invalid+signature`, 303);
  }

  const db = await getDb();
  const payment = (await db.collection('payments').findOne({ easebuzz_txnid: txnid })) as Record<
    string,
    unknown
  > | null;

  if (!payment) {
    return NextResponse.redirect(`${origin}/?page=payments&easebuzz=failed&reason=Payment+not+found`, 303);
  }

  if (status === 'success') {
    const utr = params.bank_ref_num || params.easepayid || txnid;
    await db.collection('payments').updateOne(
      { id: payment.id },
      {
        $set: {
          status: 'paid',
          utr,
          easebuzz_id: params.easepayid || '',
          paid_at: nowIso(),
          due: null,
          updated: nowIso(),
        },
      }
    );
    return NextResponse.redirect(`${origin}/?page=payments&easebuzz=success`, 303);
  }

  await db.collection('payments').updateOne(
    { id: payment.id },
    {
      $set: {
        status: 'cancelled',
        due: null,
        updated: nowIso(),
        remarks: params.error_Message || `Easebuzz status: ${status}`,
      },
    }
  );
  const reason = encodeURIComponent(params.error_Message || status || 'Payment failed');
  return NextResponse.redirect(`${origin}/?page=payments&easebuzz=failed&reason=${reason}`, 303);
}
