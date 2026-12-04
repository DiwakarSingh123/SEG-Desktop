import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { audit, fail, handleError, requireUser } from '@/lib/auth';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);

    const db = await getDb();
    const u = await requireUser(req, db);
    if (u.role !== 'admin' || u.id === id) fail('Cannot delete this account', 403);

    const target = await db.collection('users').findOne({ id });
    if (!target) fail('Unknown user', 404);

    await Promise.all([
      db.collection('sessions').deleteMany({ user_id: id }),
      db.collection('users').deleteOne({ id }),
    ]);

    await audit(db, u, 'delete', 'user', id, JSON.stringify({ username: target.username, name: target.name }));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
