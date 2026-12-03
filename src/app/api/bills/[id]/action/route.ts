import { NextRequest, NextResponse } from 'next/server';
import { REQUIRED_DOCS } from '@/lib/constants';
import { deadlineIso, nowIso, withTx } from '@/lib/db';
import {
  audit,
  fail,
  getBill,
  getSla,
  handleError,
  parseMoney,
  requireStaff,
  requireUser,
  textval,
} from '@/lib/auth';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);
    const d = (await req.json()) as Record<string, unknown>;
    const action = String(d.action ?? '');
    const remark = textval(d, 'remarks', 2000, false);

    withTx((db) => {
      const u = requireUser(req, db);
      const b = getBill(db, u, id);
      const route = JSON.parse(String(b.route)) as Array<{ role: string; id: number }>;
      let index = Number(b.route_index);
      let status = String(b.status);
      let stage = String(b.stage);
      let owner = Number(b.owner);
      let old = String(b.bucket_since);
      let due: string | null = b.due ? String(b.due) : null;
      let approved = Number(b.approved);
      let requested = Number(b.requested);

      if (owner !== u.id || u.role === 'auditor') {
        fail('Only the current bucket owner can act', 403);
      }

      if (action === 'submit' && status === 'draft') {
        const docs = db.prepare('SELECT category FROM documents WHERE bill=?').all(id) as Array<{
          category: string;
        }>;
        const have = new Set(docs.map((x) => x.category));
        const missing = REQUIRED_DOCS[String(b.category)].filter((c) => !have.has(c)).sort();
        if (missing.length) fail('Missing documents: ' + missing.join(', '));
        for (const step of route) {
          requireStaff(db, step.id, String(b.org), step.role);
        }
        status = 'pending';
        stage = route[0].role;
        owner = route[0].id;
        due = deadlineIso(getSla(db, stage));
        old = nowIso();
        index = 0;
      } else if (
        ['approve', 'hold', 'reject', 'return'].includes(action) &&
        status === 'pending' &&
        u.role === stage
      ) {
        if (action === 'approve') {
          if (stage === 'chairman') {
            const net = Number(b.gross) - Number(b.deductions);
            approved = parseMoney(d.approved ?? (net / 100).toFixed(2));
            requested = parseMoney(d.requested ?? (Number(b.requested) / 100).toFixed(2));
            if (approved <= 0 || approved > net || requested > approved) {
              fail('Invalid approved or recommended amount');
            }
            status = 'approved';
            stage = 'approved';
            due = null;
          } else {
            index += 1;
            const step = route[index];
            requireStaff(db, step.id, String(b.org), step.role);
            stage = step.role;
            owner = step.id;
            due = deadlineIso(getSla(db, stage));
            old = nowIso();
          }
        } else {
          if (!remark) fail('Enter a reason');
          if (action === 'hold') {
            status = 'hold';
          } else if (action === 'reject') {
            status = 'rejected';
            due = null;
          } else {
            status = 'draft';
            stage = 'submission';
            owner = Number(b.creator);
            due = deadlineIso(2);
            old = nowIso();
            index = 0;
          }
        }
      } else if (action === 'resume' && status === 'hold' && u.role === stage) {
        status = 'pending';
      } else {
        fail('Action is not valid for the current stage');
      }

      db.prepare(
        'UPDATE bills SET status=?,stage=?,owner=?,bucket_since=?,due=?,route_index=?,approved=?,requested=?,updated=?,remarks=? WHERE id=?'
      ).run(status, stage, owner, old, due, index, approved, requested, nowIso(), remark, id);

      audit(
        db,
        u,
        action,
        'bill',
        id,
        JSON.stringify({
          from: b.stage,
          to: stage,
          previous_owner: b.owner,
          bucket_since: b.bucket_since,
          previous_due: b.due,
          approved_paise: approved,
          remarks: remark,
        })
      );
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
