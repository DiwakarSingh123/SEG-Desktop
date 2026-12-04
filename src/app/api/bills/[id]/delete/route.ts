import { NextRequest, NextResponse } from 'next/server';
import { deleteFromCloudinary } from '@/lib/cloudinary';
import { getDb } from '@/lib/db';
import { audit, fail, handleError, requireUser } from '@/lib/auth';

export async function POST(req: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id: rawId } = await context.params;
    const id = Number(rawId);

    const db = await getDb();
    const u = await requireUser(req, db);
    if (u.role !== 'admin') fail('Administrator only', 403);

    const bill = await db.collection('bills').findOne({ id });
    if (!bill) fail('Bill not found', 404);

    const docs = await db.collection('documents').find({ bill: id }).toArray();
    for (const d of docs) {
      if (d.public_id) await deleteFromCloudinary(String(d.public_id));
      await db.collection('file_blobs').deleteOne({ id: Number(d.id) });
    }

    await Promise.all([
      db.collection('documents').deleteMany({ bill: id }),
      db.collection('payments').deleteMany({ bill: id }),
      db.collection('bills').deleteOne({ id }),
    ]);

    await audit(db, u, 'delete', 'bill', id, JSON.stringify({ title: bill.title, invoice: bill.invoice }));
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleError(err);
  }
}
