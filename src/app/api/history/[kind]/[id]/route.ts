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
    const db = getDb();
    const u = requireUser(req, db);

    if (kind === 'bill') {
      getBill(db, u, id);
    } else if (kind === 'payment') {
      getPay(db, u, id);
    } else if (kind === 'task') {
      getTask(db, u, id);
    } else if (kind === 'document') {
      const doc = db.prepare('SELECT * FROM documents WHERE id=?').get(id) as Record<string, unknown> | undefined;
      if (!doc || !docAccess(db, u, doc)) fail('Not found', 404);
    } else {
      fail('Unknown record', 404);
    }

    const rows = db
      .prepare('SELECT a.*,u.name actor_name FROM audit a JOIN users u ON a.actor=u.id WHERE kind=? AND ref=? ORDER BY a.id')
      .all(kind, String(id));
    return NextResponse.json(rows);
  } catch (err) {
    return handleError(err);
  }
}
