import { NextRequest, NextResponse } from 'next/server';
import { deadlineIso, getDb, nowIso } from '@/lib/db';
import {
  audit,
  fail,
  getSla,
  getTask,
  handleError,
  parseDue,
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

    const db = await getDb();
    const u = await requireUser(req, db);
    const t = await getTask(db, u, id);
    let status = String(t.status);
    let owner = Number(t.owner);
    let due: string | null = t.due ? String(t.due) : null;
    let bucket = String(t.bucket_since);
    let progress = Number(t.progress);
    let assignee = Number(t.assignee);

    if (
      ['progress', 'submit'].includes(action) &&
      u.id === owner &&
      owner === assignee &&
      ['pending', 'in_progress'].includes(status)
    ) {
      if (action === 'progress') {
        const p = Number(d.progress);
        if (!Number.isInteger(p) || p < 0 || p > 99) {
          fail('Progress must be 0–99%; submit for completion');
        }
        progress = p;
        status = 'in_progress';
      } else {
        status = 'submitted';
        progress = 100;
        owner = Number(t.creator);
        bucket = nowIso();
        due = deadlineIso(await getSla(db, 'verify'));
      }
    } else if (['close', 'reopen'].includes(action) && u.id === owner && owner === Number(t.creator) && status === 'submitted') {
      if (action === 'close') {
        status = 'closed';
        due = null;
      } else {
        if (!remark) fail('Enter a reason');
        status = 'in_progress';
        owner = assignee;
        bucket = nowIso();
        due = parseDue(textval(d, 'due', 50));
        progress = 90;
      }
    } else if (action === 'extend' && u.id === Number(t.creator) && ['pending', 'in_progress'].includes(status) && remark) {
      const nextDue = parseDue(textval(d, 'due', 50));
      if (due && nextDue <= due) fail('New deadline must be later');
      due = nextDue;
    } else if (action === 'reassign' && u.id === Number(t.creator) && ['pending', 'in_progress'].includes(status) && remark) {
      const a = await requireStaff(db, d.assignee, String(t.org));
      if (a.dept !== t.dept || a.id === u.id) fail('Choose an employee in the same department');
      owner = a.id;
      assignee = a.id;
      bucket = nowIso();
    } else {
      fail('Invalid action for this assignment', 403);
    }

    await db.collection('tasks').updateOne(
      { id },
      {
        $set: {
          status,
          owner,
          assignee,
          bucket_since: bucket,
          due,
          progress,
          remarks: remark,
          updated: nowIso(),
        },
      }
    );

    await audit(
      db,
      u,
      action,
      'task',
      id,
      JSON.stringify({
        previous_owner: t.owner,
        bucket_since: t.bucket_since,
        previous_due: t.due,
        new_due: due,
        remarks: remark,
        progress,
      })
    );

    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
