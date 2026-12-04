import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { docAccess, fail, getBill, getPay, getTask, handleError, requireUser } from '@/lib/auth';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ kind: string; id: string }> }
) {
  try {
    const { kind, id: rawId } = await context.params;
    const id = Number(rawId);
    const db = await getDb();
    const u = await requireUser(req, db);

    if (kind === 'bill') {
      await getBill(db, u, id);
    } else if (kind === 'payment') {
      await getPay(db, u, id);
    } else if (kind === 'task') {
      await getTask(db, u, id);
    } else if (kind === 'document') {
      const doc = (await db.collection('documents').findOne({ id }, { projection: { _id: 0 } })) as Record<
        string,
        unknown
      > | null;
      if (!doc || !(await docAccess(db, u, doc))) fail('Not found', 404);
    } else {
      fail('Unknown record', 404);
    }

    const [events, users] = await Promise.all([
      db.collection('audit').find({ kind, ref: String(id) }, { projection: { _id: 0 } }).sort({ id: 1 }).toArray(),
      db.collection('users').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
    ]);
    const userMap = new Map(users.map((usr) => [Number(usr.id), String(usr.name)]));

    return NextResponse.json(
      events.map((a) => ({
        ...a,
        actor_name: userMap.get(Number(a.actor)) || '—',
      }))
    );
  } catch (err) {
    return handleError(err);
  }
}
