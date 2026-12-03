import { NextRequest, NextResponse } from 'next/server';
import { getDb, nowIso, withTx } from '@/lib/db';
import {
  audit,
  canTask,
  enrich,
  fail,
  handleError,
  inScope,
  need,
  parseDue,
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
        'SELECT t.*,o.name owner_name,a.name assignee_name,v.name creator_name FROM tasks t JOIN users o ON o.id=t.owner JOIN users a ON a.id=t.assignee JOIN users v ON v.id=t.creator ORDER BY t.id DESC'
      )
      .all() as Array<Record<string, unknown>>;

    return NextResponse.json(rows.filter((t) => canTask(u, t)).map((t) => enrich(t)));
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const d = (await req.json()) as Record<string, unknown>;
    const id = withTx((db) => {
      const u = requireUser(req, db);
      need(u, 'task_create');
      const a = requireStaff(db, d.assignee);
      const org = a.org;
      const dept = a.dept;
      if (!inScope(u, org, dept)) fail('Outside your scope', 403);
      if (a.id === u.id) fail('Choose a different accountable employee');

      const due = parseDue(textval(d, 'due', 50));
      const kind = textval(d, 'kind');
      const priority = textval(d, 'priority');
      if (
        due <= nowIso() ||
        !['assignment', 'meeting_point', 'document_request', 'project'].includes(kind) ||
        !['normal', 'high', 'urgent'].includes(priority)
      ) {
        fail('Invalid deadline, type or priority');
      }

      const ts = nowIso();
      const res = db
        .prepare(
          'INSERT INTO tasks(org,dept,creator,owner,assignee,title,description,kind,priority,status,created,bucket_since,due,original_due,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
        )
        .run(
          org,
          dept,
          u.id,
          a.id,
          a.id,
          textval(d, 'title'),
          textval(d, 'description', 4000),
          kind,
          priority,
          'pending',
          ts,
          ts,
          due,
          due,
          ts
        );
      const newId = Number(res.lastInsertRowid);
      audit(db, u, 'assigned', 'task', newId);
      return newId;
    });
    return NextResponse.json({ id });
  } catch (err) {
    return handleError(err);
  }
}
