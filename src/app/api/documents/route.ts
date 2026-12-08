import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { DOC_TYPES } from '@/lib/constants';
import { deleteFromCloudinary, uploadToCloudinary } from '@/lib/cloudinary';
import { getDb, nextId, nowIso } from '@/lib/db';
import {
  audit,
  canAccessDoc,
  fail,
  getBill,
  getPay,
  getTask,
  handleError,
  inScope,
  need,
  requireStaff,
  requireUser,
} from '@/lib/auth';

const ALLOWED_EXT = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.docx', '.xlsx', '.txt', '.csv']);
const MAX_SIZE = 20 * 1024 * 1024;

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const u = await requireUser(req, db);
    const [docs, users, bills, tasks, payments] = await Promise.all([
      db.collection('documents').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('users').find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray(),
      db.collection('bills').find({}, { projection: { _id: 0, id: 1, creator: 1, owner: 1, org: 1, dept: 1 } }).toArray(),
      db.collection('tasks').find({}, { projection: { _id: 0, id: 1, creator: 1, owner: 1, assignee: 1, org: 1, dept: 1 } }).toArray(),
      db.collection('payments').find({}, { projection: { _id: 0, id: 1, bill: 1, owner: 1 } }).toArray(),
    ]);
    const userMap = new Map(users.map((usr) => [Number(usr.id), String(usr.name)]));
    const billMap = new Map(bills.map((b) => [Number(b.id), b as Record<string, unknown>]));
    const taskMap = new Map(tasks.map((t) => [Number(t.id), t as Record<string, unknown>]));
    const paymentMap = new Map(payments.map((p) => [Number(p.id), p as Record<string, unknown>]));

    const allowed: Array<Record<string, unknown>> = [];
    for (const x of docs) {
      if (canAccessDoc(u, x, billMap, taskMap, paymentMap)) {
        const { storage: _s, ...rest } = x;
        allowed.push({
          ...rest,
          owner_name: userMap.get(Number(x.owner)) || '—',
        });
      }
    }
    return NextResponse.json(allowed);
  } catch (err) {
    return handleError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) fail('File is required');

    const title = String(form.get('title') ?? '');
    const category = String(form.get('category') ?? '');
    const visibility = String(form.get('visibility') ?? 'private');
    let owner = Number(form.get('owner') ?? 0) || 0;
    const bill = Number(form.get('bill') ?? 0) || 0;
    const task = Number(form.get('task') ?? 0) || 0;
    const payment = Number(form.get('payment') ?? 0) || 0;

    if ((bill ? 1 : 0) + (task ? 1 : 0) + (payment ? 1 : 0) > 1) {
      fail('Link to only one record');
    }
    if (!title.trim() || title.length > 500 || category.length > 100 || !category.trim()) {
      fail('Invalid title or category');
    }

    const name = path.basename(file.name || 'file');
    const ext = path.extname(name).toLowerCase();
    if (!ALLOWED_EXT.has(ext)) {
      fail('Unsupported file type; use PDF, image, Office or text');
    }

    const buf = Buffer.from(await file.arrayBuffer());
    if (!buf.length || buf.length > MAX_SIZE) {
      fail('File must be 1 byte to 20 MB');
    }

    const db = await getDb();
    const u = await requireUser(req, db);
    let org = u.org;
    let dept = u.dept;
    owner = owner || u.id;

    if (bill) {
      const b = await getBill(db, u, bill);
      org = String(b.org);
      dept = String(b.dept);
      owner = Number(b.creator);
      if (
        (b.status !== 'draft' && b.status !== 'pending') ||
        b.creator !== u.id ||
        !DOC_TYPES.has(category)
      ) {
        fail('Only submitter can attach documents while bill is in draft or pending', 403);
      }
    } else if (task) {
      const t = await getTask(db, u, task);
      org = String(t.org);
      dept = String(t.dept);
      owner = Number(t.assignee);
      if (t.status === 'closed' || ![t.creator, t.owner, t.assignee].includes(u.id)) {
        fail('Cannot attach to assignment', 403);
      }
    } else if (payment) {
      const { payment: p, bill: b } = await getPay(db, u, payment);
      org = String(b.org);
      dept = String(b.dept);
      owner = Number(p.owner);
      if (u.id !== p.owner || !['authorised', 'paid'].includes(String(p.status)) || u.role !== 'finance') {
        fail('Finance owner only', 403);
      }
    } else {
      need(u, 'drive_upload');
      const a = await requireStaff(db, owner);
      org = a.org;
      dept = a.dept;
      if (owner !== u.id && (!['admin', 'chairman', 'ceo', 'hod'].includes(u.role) || !inScope(u, org, dept))) {
        fail('Cannot upload for this employee', 403);
      }
      if (!['private', 'department', 'institution'].includes(visibility)) {
        fail('Invalid visibility');
      }
    }

    const uploaded = await uploadToCloudinary(buf, name);
    try {
      const newId = await nextId(db, 'documents');
      await db.collection('documents').insertOne({
        id: newId,
        org,
        dept,
        owner,
        uploader: u.id,
        title,
        category,
        visibility,
        filename: name,
        storage: uploaded.url,
        public_id: uploaded.publicId,
        size: buf.length,
        mime: file.type || 'application/octet-stream',
        created: nowIso(),
        bill: bill || null,
        task: task || null,
        payment: payment || null,
      });
      await audit(db, u, 'upload', 'document', newId, title);
      return NextResponse.json({ id: newId });
    } catch (err) {
      await deleteFromCloudinary(uploaded.publicId);
      throw err;
    }
  } catch (err) {
    return handleError(err);
  }
}
