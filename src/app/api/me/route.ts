import { NextRequest, NextResponse } from 'next/server';
import { handleError, requireUser, safeUser } from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const u = await requireUser(req);
    return NextResponse.json(safeUser(u));
  } catch (err) {
    return handleError(err);
  }
}
