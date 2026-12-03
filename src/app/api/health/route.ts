import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { handleError } from '@/lib/auth';

export async function GET() {
  try {
    const db = getDb();
    db.prepare('SELECT 1').get();
    return NextResponse.json({ status: 'ok' });
  } catch (err) {
    return handleError(err);
  }
}
