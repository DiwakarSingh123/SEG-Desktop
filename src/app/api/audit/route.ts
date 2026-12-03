import { NextRequest, NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { fail, handleError, requireUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = getDb();
    const u = requireUser(req, db);
    if (!['admin', 'chairman', 'ceo'].includes(u.role)) {
      fail('Permission denied', 403);
    }
    const rows = db
      .prepare('SELECT a.*,u.name actor_name FROM audit a JOIN users u ON a.actor=u.id ORDER BY a.id DESC LIMIT 1000')
      .all();
    return NextResponse.json(rows);
  } catch (err) {
    return handleError(err);
  }
}
