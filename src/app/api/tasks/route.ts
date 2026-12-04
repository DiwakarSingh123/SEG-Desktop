import { NextRequest, NextResponse } from 'next/server';
import { getDb, nextId, nowIso } from '@/lib/db';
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
    const db = await getDb();
    const u = await requireUser(req, db);
    const [tasks, users] = await Promise.all([
      db.collection('tasks').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('users').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
    ]);
    const userMap = new Map(users.map((usr) => [Number(usr.id), String(usr.name)]));

    const result = tasks
      .filter((t) => canTask(u, t))
      .map((t) =>
        enrich({
          ...t,
          owner_name: userMap.get(Number(t.owner)) || '—',
          assignee_name: userMap.get(Number(t.assignee)) || '—',
          creator_name: userMap.get(Number(t.creator)) || '—',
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
    need(u, 'task_create');

    const a = await requireStaff(db, d.assignee);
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
    const newId = await nextId(db, 'tasks');
    await db.collection('tasks').insertOne({
      id: newId,
      org,
      dept,
      creator: u.id,
      owner: a.id,
      assignee: a.id,
      title: textval(d, 'title'),
      description: textval(d, 'description', 4000),
      kind,
      priority,
      status: 'pending',
      progress: 0,
      created: ts,
      bucket_since: ts,
      due,
      original_due: due,
      remarks: '',
      updated: ts,
    });
    await audit(db, u, 'assigned', 'task', newId);
    return NextResponse.json({ id: newId });
  } catch (err) {
    return handleError(err);
  }
}
