import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { fail, handleError, requireUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const u = await requireUser(req, db);
    if (!['admin', 'chairman', 'ceo'].includes(u.role)) {
      fail('Permission denied', 403);
    }
    const [events, users] = await Promise.all([
      db.collection('audit').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).limit(1000).toArray(),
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
