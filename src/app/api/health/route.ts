import { NextResponse } from 'next/server';
import { getDb } from '@/lib/db';
import { handleError } from '@/lib/auth';

export async function GET() {
  try {
    const db = await getDb();
    await db.command({ ping: 1 });
    return NextResponse.json({ status: 'ok' });
  } catch (err) {
    return handleError(err);
  }
}
