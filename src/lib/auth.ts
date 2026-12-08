import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { Db } from 'mongodb';
import { GLOBAL_ROLES, ROLE_PERMS } from './constants';
import { getDb, nextId, nowIso } from './db';

export class ApiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export function fail(msg: string, status = 400): never {
  throw new ApiError(msg, status);
}

export function handleError(err: unknown) {
  if (err instanceof ApiError) {
    return NextResponse.json({ detail: err.message }, { status: err.status });
  }
  console.error(err);
  const msg = err instanceof Error && err.message ? err.message : 'Internal server error';
  return NextResponse.json({ detail: msg }, { status: 500 });
}

export interface UserRow {
  id: number;
  username: string;
  name: string;
  role: string;
  org: string;
  dept: string;
  hash: string;
  active: number;
  permissions: string;
  created: string;
}

export async function requireUser(req: NextRequest, dbArg?: Db): Promise<UserRow> {
  const token = req.cookies.get('seg_session')?.value || '';
  if (!token) fail('Please sign in', 401);

  const db = dbArg ?? (await getDb());
  const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
  const nowSec = Date.now() / 1000;
  const session = await db.collection('sessions').findOne({
    token: tokenHash,
    expires: { $gt: nowSec },
  });
  if (!session) fail('Please sign in', 401);

  const user = (await db.collection('users').findOne({
    id: session.user_id,
    active: 1,
  })) as unknown as UserRow | null;
  if (!user) fail('Please sign in', 401);
  return user;
}

export function safeUser(u: UserRow) {
  return {
    id: u.id,
    username: u.username,
    name: u.name,
    role: u.role,
    org: u.org,
    dept: u.dept,
    active: u.active,
    permissions: u.permissions,
  };
}

export function hasPermission(u: Pick<UserRow, 'role' | 'permissions'>, perm: string): boolean {
  const overrides = JSON.parse(u.permissions || '{}') as Record<string, boolean>;
  if (Object.prototype.hasOwnProperty.call(overrides, perm)) {
    return Boolean(overrides[perm]);
  }
  return ROLE_PERMS[u.role]?.has(perm) ?? false;
}

export function need(u: UserRow, perm: string) {
  if (
    !hasPermission(u, perm) ||
    (u.role === 'auditor' && ['bill_create', 'task_create', 'drive_upload', 'vendor_manage'].includes(perm))
  ) {
    fail('Permission denied', 403);
  }
}

export function inScope(u: UserRow, org: string, dept?: string | null): boolean {
  if (GLOBAL_ROLES.has(u.role)) return true;
  if (u.org !== org) return false;
  if (!dept) return true;
  if (['finance', 'accounts', 'purchase', 'store', 'gate', 'auditor'].includes(u.role)) return true;
  if (u.role === 'hod') return u.dept === dept;
  return u.dept === dept;
}

export function canBill(u: UserRow, b: Record<string, unknown>): boolean {
  return (
    u.id === b.creator ||
    u.id === b.owner ||
    (hasPermission(u, 'bill_view') && inScope(u, String(b.org), String(b.dept)))
  );
}

export async function getBill(db: Db, u: UserRow, id: number): Promise<Record<string, unknown>> {
  const b = (await db.collection('bills').findOne({ id }, { projection: { _id: 0 } })) as Record<
    string,
    unknown
  > | null;
  if (!b || !canBill(u, b)) fail('Bill not found', 404);
  return b;
}

export function canTask(u: UserRow, t: Record<string, unknown>): boolean {
  return (
    u.id === t.creator ||
    u.id === t.owner ||
    u.id === t.assignee ||
    (hasPermission(u, 'task_view') && inScope(u, String(t.org), String(t.dept)) && u.role !== 'employee')
  );
}

export async function getTask(db: Db, u: UserRow, id: number): Promise<Record<string, unknown>> {
  const t = (await db.collection('tasks').findOne({ id }, { projection: { _id: 0 } })) as Record<
    string,
    unknown
  > | null;
  if (!t || !canTask(u, t)) fail('Assignment not found', 404);
  return t;
}

export function canPay(u: UserRow, b: Record<string, unknown>, p: Record<string, unknown>): boolean {
  return (
    u.id === p.owner ||
    (hasPermission(u, 'payment_view') && inScope(u, String(b.org), String(b.dept)))
  );
}

export async function getPay(
  db: Db,
  u: UserRow,
  id: number
): Promise<{ payment: Record<string, unknown>; bill: Record<string, unknown> }> {
  const p = (await db.collection('payments').findOne({ id }, { projection: { _id: 0 } })) as Record<
    string,
    unknown
  > | null;
  if (!p) fail('Payment not found', 404);
  const b = (await db
    .collection('bills')
    .findOne({ id: Number(p.bill) }, { projection: { _id: 0 } })) as Record<string, unknown> | null;
  if (!b || !canPay(u, b, p)) fail('Payment not found', 404);
  return { payment: p, bill: b };
}

export function canAccessDoc(
  u: UserRow,
  x: Record<string, unknown>,
  billMap: Map<number, Record<string, unknown>>,
  taskMap: Map<number, Record<string, unknown>>,
  paymentMap: Map<number, Record<string, unknown>>
): boolean {
  if (x.bill) {
    const b = billMap.get(Number(x.bill));
    return Boolean(b && canBill(u, b));
  }
  if (x.task) {
    const t = taskMap.get(Number(x.task));
    return Boolean(t && canTask(u, t));
  }
  if (x.payment) {
    const p = paymentMap.get(Number(x.payment));
    if (!p) return false;
    const b = billMap.get(Number(p.bill));
    return Boolean(b && canPay(u, b, p));
  }
  return (
    u.id === x.owner ||
    u.id === x.uploader ||
    (hasPermission(u, 'drive_view') &&
      (u.role === 'chairman' ||
        u.role === 'ceo' ||
        (x.visibility !== 'private' &&
          inScope(u, String(x.org), x.visibility === 'department' ? String(x.dept) : null))))
  );
}

export async function docAccess(db: Db, u: UserRow, x: Record<string, unknown>): Promise<boolean> {
  if (x.bill) {
    const b = (await db
      .collection('bills')
      .findOne({ id: Number(x.bill) }, { projection: { _id: 0 } })) as Record<string, unknown> | null;
    return Boolean(b && canBill(u, b));
  }
  if (x.task) {
    const t = (await db
      .collection('tasks')
      .findOne({ id: Number(x.task) }, { projection: { _id: 0 } })) as Record<string, unknown> | null;
    return Boolean(t && canTask(u, t));
  }
  if (x.payment) {
    const p = (await db
      .collection('payments')
      .findOne({ id: Number(x.payment) }, { projection: { _id: 0 } })) as Record<string, unknown> | null;
    if (!p) return false;
    const b = (await db
      .collection('bills')
      .findOne({ id: Number(p.bill) }, { projection: { _id: 0 } })) as Record<string, unknown> | null;
    return Boolean(b && canPay(u, b, p));
  }
  return (
    u.id === x.owner ||
    u.id === x.uploader ||
    (hasPermission(u, 'drive_view') &&
      (u.role === 'chairman' ||
        u.role === 'ceo' ||
        (x.visibility !== 'private' &&
          inScope(u, String(x.org), x.visibility === 'department' ? String(x.dept) : null))))
  );
}

export async function requireStaff(
  db: Db,
  id: unknown,
  org?: string | null,
  role?: string | null
): Promise<UserRow> {
  const numId = Number(id);
  if (!Number.isInteger(numId) || numId <= 0) {
    fail('Select an active eligible ' + (role || 'employee'));
  }
  const x = (await db
    .collection('users')
    .findOne({ id: numId, active: 1 }, { projection: { _id: 0 } })) as unknown as UserRow | null;
  if (!x || (role && x.role !== role) || (org && x.org !== org && !GLOBAL_ROLES.has(x.role))) {
    fail('Select an active eligible ' + (role || 'employee'));
  }
  return x;
}

export async function getSla(db: Db, key: string): Promise<number> {
  const row = (await db.collection('settings').findOne({ key: 'sla' })) as { value?: string } | null;
  const sla = row?.value ? (JSON.parse(row.value) as Record<string, number>) : {};
  return Number(sla[key] ?? 2);
}

export async function audit(
  db: Db,
  u: UserRow,
  action: string,
  kind: string,
  ref: number | string,
  detail = ''
) {
  const id = await nextId(db, 'audit');
  await db.collection('audit').insertOne({
    id,
    actor: u.id,
    action,
    kind,
    ref: String(ref),
    detail: String(detail).slice(0, 3000),
    created: nowIso(),
  });
}

export function textval(d: Record<string, unknown>, k: string, maxlen = 500, required = true): string {
  const v = String(d[k] ?? '').trim();
  if ((required && !v) || v.length > maxlen) fail('Invalid ' + k);
  return v;
}

export function parseMoney(v: unknown): number {
  const s = String(v ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) {
    fail('Enter a valid non-negative amount with up to two decimal places');
  }
  const [intPart, decPart = ''] = s.split('.');
  const paise = Number(intPart) * 100 + Number(decPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(paise) || paise < 0 || paise > 10000000000000) {
    fail('Enter a valid non-negative amount with up to two decimal places');
  }
  return paise;
}

export function dayAge(s: unknown): number {
  if (!s || typeof s !== 'string') return 0;
  const diff = (Date.now() - Date.parse(s)) / 1000;
  return Math.max(0, Math.floor(diff / 86400));
}

export function calcOverdue(s: unknown): number {
  if (!s || typeof s !== 'string') return 0;
  const target = Date.parse(s);
  if (Number.isNaN(target) || Date.now() <= target) return 0;
  return Math.max(0, Math.floor((Date.now() - target) / 86400000) + 1);
}

export function enrich<T extends Record<string, unknown>>(
  x: T
): T & { age: number; bucket_age: number; overdue: number } {
  const closedStatuses = new Set(['paid', 'cancelled', 'rejected', 'approved', 'closed']);
  const status = String(x.status ?? '');
  return {
    ...x,
    age: dayAge(x.created),
    bucket_age: dayAge(x.bucket_since),
    overdue: closedStatuses.has(status) ? 0 : calcOverdue(x.due),
  };
}

export function parseDue(s: string): string {
  let iso = s.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    iso = `${iso}T23:59:59+05:30`;
  } else if (!/[Z+-]\d{2}:?\d{2}$/.test(iso)) {
    iso = `${iso}+05:30`;
  }
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) fail('Invalid deadline');
  return d.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function isValidYmd(s: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}
