import { NextRequest, NextResponse } from 'next/server';
import { getDb, nowIso } from '@/lib/db';
import { audit, fail, getBill, handleError, parseMoney, requireUser, textval } from '@/lib/auth';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    const d = (await req.json()) as Record<string, unknown>;

    const db = await getDb();
    const u = await requireUser(req, db);
    const b = await getBill(db, u, id);
    if (b.status !== 'draft' || b.creator !== u.id) {
      fail('Only submitter may edit a draft', 403);
    }
    const gross = parseMoney(d.gross);
    const ded = parseMoney(d.deductions ?? 0);
    const requested = parseMoney(d.requested ?? 0);
    if (gross <= 0 || ded >= gross || requested > gross - ded) {
      fail('Invalid bill amounts');
    }

    await db.collection('bills').updateOne(
      { id },
      {
        $set: {
          title: textval(d, 'title'),
          description: textval(d, 'description', 4000),
          gross,
          deductions: ded,
          requested,
          updated: nowIso(),
        },
      }
    );

    await audit(
      db,
      u,
      'draft_edited',
      'bill',
      id,
      JSON.stringify({
        old_gross_paise: b.gross,
        gross_paise: gross,
        old_deductions_paise: b.deductions,
        deductions_paise: ded,
        old_requested_paise: b.requested,
        requested_paise: requested,
        old_title: b.title,
        old_description: b.description,
      })
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
