import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { DOC_TYPES } from '@/lib/constants';
import { FILES_DIR, getDb, nowIso, withTx } from '@/lib/db';
import {
  audit,
  docAccess,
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
    const db = getDb();
    const u = requireUser(req, db);
    const rows = db
      .prepare('SELECT d.*,u.name owner_name FROM documents d JOIN users u ON u.id=d.owner ORDER BY d.id DESC')
      .all() as Array<Record<string, unknown>>;

    return NextResponse.json(
      rows
        .filter((x) => docAccess(db, u, x))
        .map(({ storage: _s, ...rest }) => rest)
    );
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

    const storage = crypto.randomUUID().replaceAll('-', '');
    const dest = path.join(FILES_DIR, storage);

    const id = withTx((db) => {
      const u = requireUser(req, db);
      let org = u.org;
      let dept = u.dept;
      owner = owner || u.id;

      if (bill) {
        const b = getBill(db, u, bill);
        org = String(b.org);
        dept = String(b.dept);
        owner = Number(b.creator);
        if (b.status !== 'draft' || b.creator !== u.id || !DOC_TYPES.has(category)) {
          fail('Only submitter can attach documents while bill is draft', 403);
        }
      } else if (task) {
        const t = getTask(db, u, task);
        org = String(t.org);
        dept = String(t.dept);
        owner = Number(t.assignee);
        if (t.status === 'closed' || ![t.creator, t.owner, t.assignee].includes(u.id)) {
          fail('Cannot attach to assignment', 403);
        }
      } else if (payment) {
        const { payment: p, bill: b } = getPay(db, u, payment);
        org = String(b.org);
        dept = String(b.dept);
        owner = Number(p.owner);
        if (u.id !== p.owner || !['authorised', 'paid'].includes(String(p.status)) || u.role !== 'finance') {
          fail('Finance owner only', 403);
        }
      } else {
        need(u, 'drive_upload');
        const a = requireStaff(db, owner);
        org = a.org;
        dept = a.dept;
        if (owner !== u.id && (!['admin', 'chairman', 'ceo', 'hod'].includes(u.role) || !inScope(u, org, dept))) {
          fail('Cannot upload for this employee', 403);
        }
        if (!['private', 'department', 'institution'].includes(visibility)) {
          fail('Invalid visibility');
        }
      }

      fs.writeFileSync(dest, buf);
      try {
        const res = db
          .prepare(
            'INSERT INTO documents(org,dept,owner,uploader,title,category,visibility,filename,storage,size,mime,created,bill,task,payment) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)'
          )
          .run(
            org,
            dept,
            owner,
            u.id,
            title,
            category,
            visibility,
            name,
            storage,
            buf.length,
            'application/octet-stream',
            nowIso(),
            bill || null,
            task || null,
            payment || null
          );
        const newId = Number(res.lastInsertRowid);
        audit(db, u, 'upload', 'document', newId, title);
        return newId;
      } catch (err) {
        fs.rmSync(dest, { force: true });
        throw err;
      }
    });

    return NextResponse.json({ id });
  } catch (err) {
    return handleError(err);
  }
}
