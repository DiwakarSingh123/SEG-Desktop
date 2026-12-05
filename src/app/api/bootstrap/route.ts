import { NextRequest, NextResponse } from 'next/server';
import { DEFAULT_SLA, GLOBAL_ROLES, PERMS, REQUIRED_DOCS, ROLES } from '@/lib/constants';
import { getDb } from '@/lib/db';
import {
  canAccessDoc,
  canBill,
  canPay,
  canTask,
  enrich,
  handleError,
  hasPermission,
  inScope,
  requireUser,
  safeUser,
} from '@/lib/auth';

export async function GET(req: NextRequest) {
  try {
    const db = await getDb();
    const u = await requireUser(req, db);

    const [users, vendors, bills, payments, tasks, docs, slaRow] = await Promise.all([
      db.collection('users').find({}, { projection: { _id: 0, hash: 0, created: 0 } }).sort({ name: 1 }).toArray(),
      db.collection('vendors').find({}, { projection: { _id: 0, created: 0 } }).sort({ name: 1 }).toArray(),
      db.collection('bills').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('payments').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('tasks').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('documents').find({}, { projection: { _id: 0 } }).sort({ id: -1 }).toArray(),
      db.collection('settings').findOne({ key: 'sla' }) as Promise<{ value?: string } | null>,
    ]);

    const userMap = new Map(users.map((usr) => [Number(usr.id), String(usr.name)]));
    const vendorMap = new Map(vendors.map((v) => [Number(v.id), String(v.name)]));
    const billMap = new Map(bills.map((b) => [Number(b.id), b as Record<string, unknown>]));
    const taskMap = new Map(tasks.map((t) => [Number(t.id), t as Record<string, unknown>]));
    const paymentMap = new Map(payments.map((p) => [Number(p.id), p as Record<string, unknown>]));

    const staff = users
      .filter(
        (x) =>
          (GLOBAL_ROLES.has(u.role) || x.org === u.org || GLOBAL_ROLES.has(String(x.role))) &&
          (x.active || u.role === 'admin')
      )
      .map((x) => {
        if (GLOBAL_ROLES.has(u.role)) return x;
        const { permissions: _p, username: _u, ...rest } = x;
        return rest;
      });

    const filteredVendors = hasPermission(u, 'bill_create')
      ? vendors
      : vendors.filter((x) => inScope(u, String(x.org)));

    const paidMap = new Map<number, number>();
    const reservedMap = new Map<number, number>();
    for (const p of payments) {
      const bid = Number(p.bill);
      const amt = Number(p.amount || 0);
      if (p.status === 'paid') {
        paidMap.set(bid, (paidMap.get(bid) ?? 0) + amt);
      } else if (['requested', 'authorised', 'hold'].includes(String(p.status))) {
        reservedMap.set(bid, (reservedMap.get(bid) ?? 0) + amt);
      }
    }

    const filteredBills = bills
      .filter((b) => canBill(u, b))
      .map((b) =>
        enrich({
          ...b,
          vendor_name: vendorMap.get(Number(b.vendor)) || '—',
          owner_name: userMap.get(Number(b.owner)) || '—',
          creator_name: userMap.get(Number(b.creator)) || '—',
          paid: paidMap.get(Number(b.id)) ?? 0,
          reserved: reservedMap.get(Number(b.id)) ?? 0,
        })
      );

    const filteredPayments = [];
    for (const p of payments) {
      const b = billMap.get(Number(p.bill));
      if (!b) continue;
      if (canPay(u, b, p)) {
        filteredPayments.push(
          enrich({
            ...p,
            org: b.org,
            dept: b.dept,
            title: b.title,
            invoice: b.invoice,
            approved: b.approved,
            vendor_name: vendorMap.get(Number(b.vendor)) || '—',
            owner_name: userMap.get(Number(p.owner)) || '—',
          })
        );
      }
    }

    const filteredTasks = tasks
      .filter((t) => canTask(u, t))
      .map((t) =>
        enrich({
          ...t,
          owner_name: userMap.get(Number(t.owner)) || '—',
          assignee_name: userMap.get(Number(t.assignee)) || '—',
          creator_name: userMap.get(Number(t.creator)) || '—',
        })
      );

    const filteredDocs: Array<Record<string, unknown>> = [];
    for (const x of docs) {
      if (canAccessDoc(u, x, billMap, taskMap, paymentMap)) {
        const { storage: _s, ...rest } = x;
        filteredDocs.push({
          ...rest,
          owner_name: userMap.get(Number(x.owner)) || '—',
        });
      }
    }

    return NextResponse.json({
      user: safeUser(u),
      staff,
      vendors: filteredVendors,
      bills: filteredBills,
      payments: filteredPayments,
      tasks: filteredTasks,
      documents: filteredDocs,
      settings: {
        sla: slaRow?.value ? JSON.parse(slaRow.value) : DEFAULT_SLA,
        roles: ROLES,
        permissions: PERMS,
        required: REQUIRED_DOCS,
      },
    });
  } catch (err) {
    return handleError(err);
  }
}
