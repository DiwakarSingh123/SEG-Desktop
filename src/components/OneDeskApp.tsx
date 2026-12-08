'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { INSTITUTIONS } from '@/lib/constants';

interface User {
  id: number;
  username?: string;
  name: string;
  role: string;
  org: string;
  dept: string;
  active: number;
  permissions?: string;
}

interface Vendor {
  id: number;
  name: string;
  org: string;
  address?: string;
  gstin: string;
  contact: string;
  account_name?: string;
  bank_account: string;
  ifsc: string;
  upi: string;
}

interface Bill {
  id: number;
  org: string;
  dept: string;
  creator: number;
  vendor: number;
  invoice: string;
  invoice_date: string;
  received: string;
  category: string;
  title: string;
  description: string;
  gross: number;
  deductions: number;
  requested: number;
  approved: number;
  stage: string;
  status: string;
  owner: number;
  bucket_since: string;
  due: string | null;
  created: string;
  updated: string;
  remarks: string;
  vendor_name: string;
  vendor_account_name?: string;
  vendor_bank_account?: string;
  vendor_ifsc?: string;
  vendor_upi?: string;
  owner_name: string;
  creator_name: string;
  paid: number;
  reserved: number;
  age: number;
  bucket_age: number;
  overdue: number;
}

interface Payment {
  id: number;
  bill: number;
  amount: number;
  status: string;
  owner: number;
  creator: number;
  bucket_since: string;
  due: string | null;
  created: string;
  updated: string;
  utr: string;
  remarks: string;
  paid_at: string;
  release_date: string;
  org: string;
  dept: string;
  title: string;
  invoice: string;
  approved: number;
  vendor_name: string;
  owner_name: string;
  age: number;
  bucket_age: number;
  overdue: number;
}

interface Task {
  id: number;
  org: string;
  dept: string;
  creator: number;
  owner: number;
  assignee: number;
  title: string;
  description: string;
  kind: string;
  priority: string;
  status: string;
  progress: number;
  created: string;
  bucket_since: string;
  due: string | null;
  original_due: string;
  remarks: string;
  updated: string;
  owner_name: string;
  assignee_name: string;
  creator_name: string;
  age: number;
  bucket_age: number;
  overdue: number;
}

interface Doc {
  id: number;
  org: string;
  dept: string;
  owner: number;
  uploader: number;
  title: string;
  category: string;
  visibility: string;
  filename: string;
  size: number;
  mime: string;
  created: string;
  bill: number | null;
  task: number | null;
  payment: number | null;
  owner_name: string;
}

interface SettingsData {
  sla: Record<string, number>;
  roles: string[];
  permissions: string[];
  required: Record<string, string[]>;
}

interface AuditRow {
  id: number;
  actor: number;
  actor_name: string;
  action: string;
  kind: string;
  ref: string;
  detail: string;
  created: string;
}

type BucketItem =
  | (Bill & { kind: 'bill' })
  | (Payment & { kind: 'payment' })
  | (Task & { kind: 'task' });

const PAGES = [
  ['home', 'Overview', '⌂'],
  ['bucket', 'My Bucket', '▣'],
  ['bills', 'Bills', '▤'],
  ['payments', 'Payments', '₹'],
  ['drive', 'Official Drive', '▰'],
  ['tasks', 'Assignments', '✓'],
  ['vendors', 'Vendors', '◈'],
  ['reports', 'MIS & Ageing', '▥'],
  ['admin', 'Users & SLA', '⚙'],
  ['audit', 'Audit history', '◷'],
] as const;

const PERM_DEFAULTS: Record<string, string[]> = {
  admin: ['bill_create','bill_view','payment_view','task_create','task_view','drive_upload','drive_view','report_view','vendor_manage'],
  chairman: ['bill_create','bill_view','payment_view','task_create','task_view','drive_upload','drive_view','report_view','vendor_manage'],
  ceo: ['bill_create','bill_view','payment_view','task_create','task_view','drive_upload','drive_view','report_view','vendor_manage'],
  finance: ['bill_view','payment_view','task_view','drive_view','report_view'],
  accounts: ['bill_view','payment_view','task_view','drive_view','report_view'],
  hod: ['bill_create','bill_view','task_create','task_view','drive_upload','drive_view','report_view'],
  purchase: ['bill_create','bill_view','task_view','drive_upload','drive_view'],
  store: ['bill_view','task_view','drive_view'],
  gate: ['bill_view','task_view','drive_view'],
  employee: ['bill_create','bill_view','task_view','drive_upload','drive_view'],
  auditor: ['bill_view','payment_view','task_view','drive_view','report_view'],
};

const money = (x: number | string | null | undefined) =>
  '₹' +
  (Number(x || 0) / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const dt = (x: string | null | undefined) =>
  x
    ? new Date(x).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : '—';

const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());

const nice = (x: string | null | undefined) =>
  String(x || '')
    .replaceAll('_', ' ')
    .replace(/^./, (c) => c.toUpperCase());

const isClosed = (x: { status: string }) =>
  ['approved', 'rejected', 'paid', 'cancelled', 'closed'].includes(x.status);

const isActive = (x: { status: string }) => !isClosed(x);

async function api<T = unknown>(path: string, body?: unknown, method?: string): Promise<T> {
  const opts: RequestInit = {
    method: method || (body !== undefined ? 'POST' : 'GET'),
    headers: { 'X-OneDesk': '1' },
    credentials: 'same-origin',
  };
  if (body !== undefined) {
    if (body instanceof FormData) {
      opts.body = body;
    } else {
      opts.headers = { 'X-OneDesk': '1', 'Content-Type': 'application/json' };
      opts.body = JSON.stringify(body);
    }
  }
  const r = await fetch('/api/' + path, opts);
  let d: Record<string, unknown>;
  try {
    d = (await r.json()) as Record<string, unknown>;
  } catch {
    throw new Error('Server response unavailable');
  }
  if (!r.ok) {
    throw new Error(typeof d.detail === 'string' ? d.detail : JSON.stringify(d.detail));
  }
  return d as T;
}

const NAV_ICONS: Record<string, string> = {
  home: 'M3 11l9-8 9 8M5 10v10h14V10M10 20v-6h4v6',
  bucket: 'M4 7h16l-1.5 12a2 2 0 0 1-2 1.7H7.5a2 2 0 0 1-2-1.7L4 7zM8 7a4 4 0 0 1 8 0',
  bills: 'M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6',
  payments: 'M7 5h10M7 9h10M7 5c6 0 6 7 0 7h-1l8 7',
  drive: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7z',
  tasks: 'M9 11l3 3 8-8M20 12v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9',
  vendors: 'M4 21V9l8-5 8 5v12M9 21v-6h6v6M9 11h.01M15 11h.01',
  reports: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  admin: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75',
  audit: 'M12 8v5l3 2M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  menu: 'M4 7h16M4 12h16M4 17h16',
  close: 'M6 6l12 12M18 6L6 18',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3',
  out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
};
const Spin = () => <span className="btn-spin" />;
const NavIcon = ({ n, size = 16 }: { n: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={NAV_ICONS[n]} /></svg>
);
function useNavDismiss(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const dn = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) close(); };
    const kd = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', dn);
    document.addEventListener('keydown', kd);
    return () => { document.removeEventListener('mousedown', dn); document.removeEventListener('keydown', kd); };
  }, [open, close]);
  return ref;
}

type ModalState =
  | null
  | { type: 'detail'; kind: 'bill' | 'payment' | 'task'; id: number; history: AuditRow[] }
  | { type: 'action'; kind: 'bill' | 'payment' | 'task'; id: number; act: string }
  | { type: 'newbill' }
  | { type: 'editbill'; id: number }
  | { type: 'newpay'; id: number }
  | { type: 'newtask' }
  | { type: 'upload'; kind: 'bill' | 'payment' | 'task' | null; id: number | null }
  | { type: 'newvendor' }
  | { type: 'newuser' }
  | { type: 'edituser'; id: number }
  | { type: 'sla' }
  | { type: 'confirm'; message: string; onConfirm: () => Promise<void> }
  | { type: 'password' };

export default function OneDeskApp() {
  const [booting, setBooting] = useState(true);
  const [me, setMe] = useState<User | null>(null);
  const [staff, setStaff] = useState<User[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [docs, setDocs] = useState<Doc[]>([]);
  const [settings, setSettings] = useState<SettingsData>({
    sla: {},
    roles: [],
    permissions: [],
    required: {},
  });
  const [auditRows, setAuditRows] = useState<AuditRow[]>([]);

  const [page, setPage] = useState<string>('home');
  const [newBillOrg, setNewBillOrg] = useState<string>('');
  const [payNowBillId, setPayNowBillId] = useState<number | null>(null);
  const [payMethod, setPayMethod] = useState<'qr' | 'upi' | 'bank'>('qr');
  const [newBillBank, setNewBillBank] = useState({ account_name: '', bank_account: '', ifsc: '', upi: '' });
  const [query, setQuery] = useState('');
  const [orgFilter, setOrgFilter] = useState('');
  const [ownerFilter, setOwnerFilter] = useState('');
  const [stateFilter, setStateFilter] = useState('');

  const [loginError, setLoginError] = useState('');
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [modal, setModal] = useState<ModalState>(null);
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const [sheetRows, setSheetRows] = useState<Payment[] | null>(null);
  const [moreOpen, setMoreOpen] = useState(false);
  const [userOpen, setUserOpen] = useState(false);
  const [navDrawer, setNavDrawer] = useState(false);
  const [navScrolled, setNavScrolled] = useState(false);
  const moreRef = useNavDismiss(moreOpen, useCallback(() => setMoreOpen(false), []));
  const userRef = useNavDismiss(userOpen, useCallback(() => setUserOpen(false), []));

  const toast = useCallback((s: string) => {
    setToastMsg(s);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToastMsg(''), 4500);
  }, []);

  const isGlobal = useMemo(() => Boolean(me && ['admin', 'chairman', 'ceo'].includes(me.role)), [me]);
  const hasRole = useCallback((...r: string[]) => Boolean(me && r.includes(me.role)), [me]);

  const can = useCallback(
    (p: string, u: User | null = me): boolean => {
      if (!u) return false;
      const o = JSON.parse(u.permissions || '{}') as Record<string, boolean>;
      if (Object.prototype.hasOwnProperty.call(o, p)) return Boolean(o[p]);
      return Boolean(PERM_DEFAULTS[u.role]?.includes(p));
    },
    [me]
  );

  const visible = useCallback(
    (p: string) => {
      if (p === 'admin') return hasRole('admin');
      if (p === 'audit') return isGlobal;
      if (p === 'reports') return can('report_view');
      if (p === 'payments') return can('payment_view');
      if (p === 'vendors') return can('vendor_manage') || can('bill_create');
      return true;
    },
    [hasRole, isGlobal, can]
  );

  const findStaff = useCallback(
    (id: number | string) => staff.find((x) => x.id === Number(id))?.name || '—',
    [staff]
  );

  const orgs = useMemo(
    () =>
      [
        ...new Set([
          ...INSTITUTIONS.map(([code]) => code),
          ...staff.map((s) => s.org),
          ...vendors.map((v) => v.org),
        ]),
      ].filter((x) => x !== 'GROUP'),
    [staff, vendors]
  );

  const applyBootstrap = useCallback(
    (data: {
      user?: User;
      staff: User[];
      vendors: Vendor[];
      bills: Bill[];
      payments: Payment[];
      tasks: Task[];
      documents: Doc[];
      settings: SettingsData;
    }) => {
      if (data.user) setMe(data.user);
      setStaff(data.staff);
      setVendors(data.vendors);
      setBills(data.bills);
      setPayments(data.payments);
      setTasks(data.tasks);
      setDocs(data.documents);
      setSettings(data.settings);
    },
    []
  );

  const refresh = useCallback(
    async (targetPage = page, userOverride?: User) => {
      const activeUser = userOverride || me;
      const needAudit =
        targetPage === 'audit' && activeUser && ['admin', 'chairman', 'ceo'].includes(activeUser.role);
      const [boot, ad] = await Promise.all([
        api<{
          user: User;
          staff: User[];
          vendors: Vendor[];
          bills: Bill[];
          payments: Payment[];
          tasks: Task[];
          documents: Doc[];
          settings: SettingsData;
        }>('bootstrap'),
        needAudit ? api<AuditRow[]>('audit') : Promise.resolve(null),
      ]);
      applyBootstrap(boot);
      if (ad) setAuditRows(ad);
    },
    [me, page, applyBootstrap]
  );

  const refreshBills = useCallback(async () => {
    const bl = await api<Bill[]>('bills');
    setBills(bl);
  }, []);

  const refreshPayments = useCallback(async () => {
    const [bl, py] = await Promise.all([api<Bill[]>('bills'), api<Payment[]>('payments')]);
    setBills(bl);
    setPayments(py);
  }, []);

  const refreshTasks = useCallback(async () => {
    const tk = await api<Task[]>('tasks');
    setTasks(tk);
  }, []);

  const refreshDocs = useCallback(async () => {
    const dc = await api<Doc[]>('documents');
    setDocs(dc);
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const boot = await api<{
          user: User;
          staff: User[];
          vendors: Vendor[];
          bills: Bill[];
          payments: Payment[];
          tasks: Task[];
          documents: Doc[];
          settings: SettingsData;
        }>('bootstrap');
        applyBootstrap(boot);
        const sp = new URLSearchParams(window.location.search);
        if (sp.get('page') === 'payments') {
          setPage('payments');
          const eb = sp.get('easebuzz');
          if (eb === 'success') toast('Payment completed via Easebuzz');
          else if (eb === 'failed') toast(sp.get('reason') || 'Easebuzz payment failed');
          window.history.replaceState({}, '', '/');
        }
      } catch {
        setMe(null);
      } finally {
        setBooting(false);
      }
    })();
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (modal) {
      setFormError('');
      setSubmitting(false);
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [modal]);

  useEffect(() => {
    const onScroll = () => setNavScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const bucketItems = useMemo<BucketItem[]>(
    () => [
      ...bills.map((x) => ({ ...x, kind: 'bill' as const })),
      ...payments.map((x) => ({ ...x, kind: 'payment' as const })),
      ...tasks.map((x) => ({ ...x, kind: 'task' as const })),
    ],
    [bills, payments, tasks]
  );

  const matches = useCallback(
    (x: Record<string, unknown>) => {
      const q = query.trim().toLowerCase();
      return (
        (!orgFilter || x.org === orgFilter) &&
        (!ownerFilter || String(x.owner) === ownerFilter) &&
        (!stateFilter ||
          (stateFilter === 'overdue'
            ? Number(x.overdue) > 0
            : stateFilter === 'open'
              ? isActive({ status: String(x.status) })
              : x.status === stateFilter)) &&
        (!q ||
          Object.values(x).some((v) => typeof v === 'string' && v.toLowerCase().includes(q)) ||
          String(x.id) === q)
      );
    },
    [query, orgFilter, ownerFilter, stateFilter]
  );

  const openDetail = useCallback(
    async (kind: 'bill' | 'payment' | 'task', id: number) => {
      try {
        const history = await api<AuditRow[]>(`history/${kind}/${id}`);
        setModal({ type: 'detail', kind, id, history });
      } catch (err) {
        toast((err as Error).message);
      }
    },
    [toast]
  );

  const navigate = useCallback(
    async (p: string) => {
      setPage(p);
      setQuery('');
      setOrgFilter('');
      setOwnerFilter('');
      setStateFilter('');
      if (p === 'audit') {
        try {
          setAuditRows(await api<AuditRow[]>('audit'));
        } catch (err) {
          toast((err as Error).message);
        }
      }
    },
    [toast]
  );

  const staffOpts = useCallback(
    (r?: string | null, org?: string | null): Array<[string | number, string]> => [
      ['', 'Select employee'],
      ...staff
        .filter(
          (s) =>
            s.active &&
            (!r || s.role === r) &&
            (!org || s.org === org || ['admin', 'chairman', 'ceo'].includes(s.role))
        )
        .map((s): [number, string] => [s.id, `${s.name} · ${nice(s.role)} · ${s.org} / ${s.dept}`]),
    ],
    [staff]
  );

  const formatHistory = useCallback(
    (s: string) => {
      try {
        const x = JSON.parse(s) as Record<string, unknown>;
        return Object.entries(x)
          .map(
            ([k, v]) =>
              nice(k) +
              ': ' +
              (k.includes('owner')
                ? findStaff(Number(v))
                : k.includes('paise')
                  ? money(Number(v))
                  : k.includes('due') || k === 'bucket_since'
                    ? dt(v as string)
                    : String(v ?? '—'))
          )
          .join('\n');
      } catch {
        return s;
      }
    },
    [findStaff]
  );

  const exportCSV = (k: 'bills' | 'payments' | 'tasks' | 'reports') => {
    const raw: Array<Record<string, unknown>> =
      k === 'bills'
        ? (bills as unknown as Array<Record<string, unknown>>)
        : k === 'payments'
          ? (payments as unknown as Array<Record<string, unknown>>)
          : k === 'tasks'
            ? (tasks as unknown as Array<Record<string, unknown>>)
            : (bucketItems.filter(isActive) as unknown as Array<Record<string, unknown>>);
    const data = raw.filter(matches);
    const cols =
      k === 'bills'
        ? [
            'id', 'org', 'dept', 'title', 'vendor_name', 'invoice', 'gross', 'deductions',
            'approved', 'paid', 'reserved', 'stage', 'status', 'owner_name', 'created',
            'bucket_since', 'due', 'bucket_age', 'age', 'overdue',
          ]
        : k === 'payments'
          ? [
              'id', 'bill', 'org', 'vendor_name', 'amount', 'status', 'owner_name', 'created',
              'bucket_since', 'due', 'release_date', 'utr', 'paid_at', 'bucket_age', 'age', 'overdue',
            ]
          : k === 'tasks'
            ? [
                'id', 'org', 'dept', 'title', 'assignee_name', 'owner_name', 'kind', 'status',
                'progress', 'created', 'original_due', 'due', 'bucket_age', 'age', 'overdue',
              ]
            : [
                'kind', 'id', 'org', 'dept', 'title', 'status', 'owner_name', 'created',
                'bucket_since', 'due', 'bucket_age', 'age', 'overdue',
              ];
    const fin = ['gross', 'deductions', 'approved', 'paid', 'reserved', 'amount'];
    const cell = (v: unknown) =>
      '"' + String(v ?? '').replace(/^[=+@\-\t\r]/, "'$&").replaceAll('"', '""') + '"';
    const txt =
      '\ufeff' +
      cols.map((c) => cell(fin.includes(c) ? c + '_INR' : c)).join(',') +
      '\r\n' +
      data
        .map((r) => cols.map((c) => cell(fin.includes(c) ? Number(r[c] || 0) / 100 : r[c])).join(','))
        .join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv' }));
    a.download = `SEG-${k}-${today()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  const triggerSheet = () => {
    const p = payments.filter((x) => x.status === 'authorised' && matches(x as unknown as Record<string, unknown>));
    if (!p.length) {
      toast('No authorised payments in this selection');
      return;
    }
    setSheetRows(p);
    setTimeout(() => {
      window.print();
      setSheetRows(null);
    }, 50);
  };

  const handleModalSubmit = async (
    e: React.FormEvent<HTMLFormElement>,
    handler: (obj: Record<string, unknown>, fd: FormData) => Promise<unknown>,
    after?: (res: unknown) => Promise<void> | void,
    refreshFn?: () => Promise<void>
  ) => {
    e.preventDefault();
    setSubmitting(true);
    setFormError('');
    const fd = new FormData(e.currentTarget);
    const obj = Object.fromEntries(fd.entries());
    try {
      const r = await handler(obj, fd);
      setModal(null);
      await (refreshFn ?? refresh)();
      toast('Saved successfully');
      if (after) await after(r);
    } catch (err) {
      setFormError((err as Error).message);
      setSubmitting(false);
    }
  };

  const renderTag = (status: string, overdueCount = 0) => (
    <span
      className={`tag ${
        overdueCount
          ? 'red'
          : isClosed({ status })
            ? 'green'
            : ['hold', 'requested', 'draft'].includes(status)
              ? 'amber'
              : ''
      }`}
    >
      {nice(status)}
    </span>
  );

  const renderAges = (x: { bucket_age: number; age: number; overdue: number }) => (
    <>
      <span className={`age ${x.overdue ? 'red' : ''}`}>{x.bucket_age}d</span>
      <small> / {x.age}d total</small>
      {x.overdue ? (
        <>
          <br />
          <small className="danger">{x.overdue}d overdue</small>
        </>
      ) : null}
    </>
  );

  const renderFilters = (withStatus = true) => (
    <div className="toolbar noprint">
      <input
        id="search"
        className="search"
        placeholder="Search records…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <select className="filter" value={orgFilter} onChange={(e) => setOrgFilter(e.target.value)}>
        <option value="">All institutions</option>
        {orgs.map((x) => (
          <option key={x} value={x}>
            {x}
          </option>
        ))}
      </select>
      <select className="filter" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)}>
        <option value="">All owners</option>
        {staff.map((x) => (
          <option key={x.id} value={String(x.id)}>
            {x.name}
          </option>
        ))}
      </select>
      {withStatus && (
        <select className="filter" value={stateFilter} onChange={(e) => setStateFilter(e.target.value)}>
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="overdue">Overdue</option>
          <option value="approved">Approved</option>
          <option value="paid">Paid</option>
          <option value="closed">Closed</option>
        </select>
      )}
      <button
        type="button"
        className="btn"
        onClick={() => {
          setQuery('');
          setOrgFilter('');
          setOwnerFilter('');
          setStateFilter('');
        }}
      >
        Clear
      </button>
    </div>
  );

  const renderBucketTable = (list: BucketItem[]) => (
    <div className="scroll">
      <table>
        <thead>
          <tr>
            <th>Item</th>
            <th>Current owner</th>
            <th>Status</th>
            <th>In bucket / total</th>
            <th>Deadline</th>
          </tr>
        </thead>
        <tbody>
          {list.length ? (
            list.map((x) => (
              <tr key={`${x.kind}-${x.id}`}>
                <td>
                  <button className="rowlink" onClick={() => openDetail(x.kind, x.id)}>
                    {x.kind.toUpperCase()}-{x.id} · {x.title}
                  </button>
                  <br />
                  <small>
                    {x.org} · {x.dept}
                  </small>
                </td>
                <td>{x.owner_name}</td>
                <td>{renderTag(x.status, x.overdue)}</td>
                <td>{renderAges(x)}</td>
                <td>{dt(x.due)}</td>
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={5} className="empty">
                No records found
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );

  if (booting) {
    return (
      <main className="login">
        <div className="panel">
          <div className="brand">
            <span className="logo">S</span> SEG OneDesk
          </div>
          <p className="muted">Loading workspace…</p>
        </div>
      </main>
    );
  }

  if (!me) {
    return (
      <>
        <main className="login">
          <div className="panel">
            <div className="brand">
              <span className="logo">S</span> SEG OneDesk
            </div>
            <h1>Welcome back</h1>
            <p className="muted">Management · Finance · Documents · Tasks</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setLoginError('');
                const data = Object.fromEntries(new FormData(e.currentTarget).entries());
                try {
                  const u = await api<User>('login', data);
                  setMe(u);
                  setPage('home');
                  await refresh('home', u);
                } catch (err) {
                  setLoginError((err as Error).message);
                }
              }}
            >
              <label className="field">
                Username
                <input name="username" autoComplete="username" required />
              </label>
              <label className="field">
                Password
                <input type="password" name="password" autoComplete="current-password" required />
              </label>
              {loginError && <p className="error">{loginError}</p>}
              <button className="btn primary">Sign in</button>
            </form>
            <p className="sub">Authorised personnel only · Secure access</p>
          </div>
        </main>
        {toastMsg && (
          <div id="toast" role="status" style={{ display: 'block' }}>
            {toastMsg}
          </div>
        )}
      </>
    );
  }

  const pageTitle = PAGES.find((x) => x[0] === page)?.[1] || 'Overview';
  const overdueInMyBucket = bucketItems.filter((x) => isActive(x) && x.owner === me.id && x.overdue).length;

  const filteredBills = bills.filter((x) => matches(x as unknown as Record<string, unknown>));
  const filteredPayments = payments.filter((x) => matches(x as unknown as Record<string, unknown>));
  const filteredTasks = tasks.filter((x) => matches(x as unknown as Record<string, unknown>));

  const renderMainContent = () => {
    if (sheetRows) {
      return (
        <>
          <div className="printhead">
            <h1>SAROJ EDUCATIONAL GROUP</h1>
            <h2>PAYMENT AUTHORISATION SHEET</h2>
            <p>
              {today()} · Generated by {me.name}
            </p>
          </div>
          <section className="panel">
            <h2>Authorised releases — {today()}</h2>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Ref / invoice</th>
                    <th>Vendor / institution</th>
                    <th>Approved bill</th>
                    <th>Previously paid</th>
                    <th>This release</th>
                    <th>Balance after this release*</th>
                    <th>Schedule</th>
                  </tr>
                </thead>
                <tbody>
                  {sheetRows.map((x) => {
                    const b = bills.find((bl) => bl.id === x.bill);
                    const paid =
                      b?.paid ??
                      payments
                        .filter((y) => y.bill === x.bill && y.status === 'paid')
                        .reduce((s, y) => s + y.amount, 0);
                    return (
                      <tr key={x.id}>
                        <td>
                          PAY-{x.id} / {x.invoice}
                        </td>
                        <td>
                          {x.vendor_name} / {x.org}
                        </td>
                        <td>{money(x.approved)}</td>
                        <td>{money(paid)}</td>
                        <td>{money(x.amount)}</td>
                        <td>{money(x.approved - paid - x.amount)}</td>
                        <td>{x.release_date || 'Immediate'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <h3>Total release: {money(sheetRows.reduce((s, x) => s + x.amount, 0))}</h3>
            <p className="sub">
              *Balance is per release, not cumulative across multiple lines for the same bill. This sheet records
              authorisation, not bank execution.
            </p>
            <div className="signature">
              <span>Accounts</span>
              <span>Finance</span>
              <span>Chairman</span>
            </div>
          </section>
        </>
      );
    }

    if (page === 'home') {
      const open = bucketItems.filter(isActive);
      const mine = open.filter((x) => x.owner === me.id);
      const out = bills.filter((x) => x.status === 'approved').reduce((s, x) => s + x.approved - x.paid, 0);
      return (
        <>
          <div className="info">
            Welcome, {me.name}. All amounts and counts reflect records visible to your account.
          </div>
          <div className="cards">
            <div className="metric">
              <small>Pending bill approvals</small>
              <strong>{bills.filter((x) => x.status === 'pending').length}</strong>
            </div>
            <div className="metric">
              <small>Approved outstanding</small>
              <strong>{money(out)}</strong>
            </div>
            <div className="metric">
              <small>My overdue items</small>
              <strong>{mine.filter((x) => x.overdue).length}</strong>
            </div>
            <div className="metric">
              <small>Open assignments</small>
              <strong>{tasks.filter(isActive).length}</strong>
            </div>
          </div>
          <section className="panel">
            <h2>My next actions</h2>
            {renderBucketTable(
              [...mine].sort((a, b) => b.overdue - a.overdue || b.bucket_age - a.bucket_age).slice(0, 10)
            )}
          </section>
          <section className="panel">
            <h2>Recently received records</h2>
            {renderBucketTable([...open].sort((a, b) => b.created.localeCompare(a.created)).slice(0, 10))}
          </section>
        </>
      );
    }

    if (page === 'bucket') {
      const a = bucketItems.filter((x) => isActive(x) && x.owner === me.id);
      const f = a.filter((x) => matches(x as unknown as Record<string, unknown>));
      return (
        <>
          <div className="cards">
            <div className="metric">
              <small>My pending items</small>
              <strong>{a.length}</strong>
            </div>
            <div className="metric">
              <small>Bills</small>
              <strong>{a.filter((x) => x.kind === 'bill').length}</strong>
            </div>
            <div className="metric">
              <small>Payments</small>
              <strong>{a.filter((x) => x.kind === 'payment').length}</strong>
            </div>
            <div className="metric">
              <small>Overdue</small>
              <strong>{a.filter((x) => x.overdue).length}</strong>
            </div>
          </div>
          <section className="panel">
            <h2>Current responsibilities</h2>
            {renderFilters()}
            {renderBucketTable([...f].sort((x, y) => y.overdue - x.overdue || y.bucket_age - x.bucket_age))}
          </section>
        </>
      );
    }

    if (page === 'bills') {
      return (
        <section className="panel">
          <h2>Bill register</h2>
          <div className="actions noprint">
            {can('bill_create') && (
              <button type="button" className="btn primary" onClick={() => setPage('newbill')}>
                + New bill
              </button>
            )}
            <button type="button" className="btn" onClick={() => exportCSV('bills')}>
              Export CSV
            </button>
            <button type="button" className="btn" onClick={() => window.print()}>
              Print
            </button>
          </div>
          {renderFilters()}
          <div className="printhead">
            <h1>SEG OneDesk</h1>
            <h2>Bill register</h2>
            <p>
              Generated {dt(new Date().toISOString())} · {me.name}
            </p>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Bill / vendor</th>
                  <th>Amount</th>
                  <th>Status / stage</th>
                  <th>Owner</th>
                  <th>Bucket / total</th>
                  <th>Deadline</th>
                </tr>
              </thead>
              <tbody>
                {filteredBills.length ? (
                  filteredBills.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <button className="rowlink" onClick={() => openDetail('bill', x.id)}>
                          BILL-{x.id} · {x.title}
                        </button>
                        <br />
                        <small>
                          {x.vendor_name} · {x.invoice} · {x.org}
                        </small>
                      </td>
                      <td>{money(x.gross - x.deductions)}</td>
                      <td>
                        {renderTag(x.status, x.overdue)}
                        <br />
                        <small>{nice(x.stage)}</small>
                      </td>
                      <td>{x.owner_name}</td>
                      <td>{renderAges(x)}</td>
                      <td>{dt(x.due)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty">
                      No records found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      );
    }

    if (page === 'payments') {
      const elig = filteredBills.filter((x) => x.status === 'approved');
      const payBill = payNowBillId ? bills.find((b) => b.id === payNowBillId) : null;
      const payVendor = payBill ? vendors.find((v) => v.id === payBill.vendor) : null;
      const payQrDoc = payBill ? docs.find((dc) => dc.bill === payBill.id && dc.category === 'vendor_qr') : null;
      const payAvail = payBill ? Math.max(0, payBill.approved - payBill.paid - payBill.reserved) : 0;
      return (
        <>
          {payBill && payAvail > 0 && hasRole('chairman') && (
            <section className="panel" style={{ borderLeft: '4px solid var(--accent, #2563eb)' }}>
              <div className="modalhead">
                <h2>Pay now — BILL-{payBill.id} ({payBill.vendor_name})</h2>
                <button type="button" className="btn" onClick={() => setPayNowBillId(null)}>Close</button>
              </div>
              <p className="muted">
                Approved: {money(payBill.approved)} · Available to pay: {money(payAvail)}
              </p>
              <div className="actions" style={{ justifyContent: 'flex-start', marginBottom: 12 }}>
                <button
                  type="button"
                  className={`btn ${payMethod === 'qr' ? 'primary' : ''}`}
                  onClick={() => setPayMethod('qr')}
                >
                  QR Code
                </button>
                <button
                  type="button"
                  className={`btn ${payMethod === 'upi' ? 'primary' : ''}`}
                  onClick={() => setPayMethod('upi')}
                >
                  UPI ID
                </button>
                <button
                  type="button"
                  className={`btn ${payMethod === 'bank' ? 'primary' : ''}`}
                  onClick={() => setPayMethod('bank')}
                >
                  Bank Transfer
                </button>
              </div>

              {payMethod === 'qr' && (
                <div style={{ marginBottom: 12 }}>
                  {payQrDoc ? (
                    <div>
                      <p className="muted">Scan vendor payment QR code:</p>
                      <img
                        src={`/api/documents/${payQrDoc.id}/download`}
                        alt="Vendor QR Code"
                        style={{ maxWidth: 240, maxHeight: 240, border: '1px solid #ddd', borderRadius: 8 }}
                      />
                    </div>
                  ) : (
                    <p className="muted">No QR code image was attached to this bill.</p>
                  )}
                  {(payBill.vendor_upi || payVendor?.upi) && (
                    <p><strong>UPI ID:</strong> {payBill.vendor_upi || payVendor?.upi}</p>
                  )}
                </div>
              )}

              {payMethod === 'upi' && (
                <div style={{ marginBottom: 12 }}>
                  <p>
                    <strong>Vendor UPI ID:</strong>{' '}
                    {payBill.vendor_upi || payVendor?.upi || 'Not provided on bill/vendor'}
                  </p>
                </div>
              )}

              {payMethod === 'bank' && (
                <div style={{ marginBottom: 12 }}>
                  <p><strong>Account / Bank Name:</strong> {payBill.vendor_account_name || payVendor?.account_name || '—'}</p>
                  <p><strong>Account Number:</strong> {payBill.vendor_bank_account || payVendor?.bank_account || '—'}</p>
                  <p><strong>IFSC Code:</strong> {payBill.vendor_ifsc || payVendor?.ifsc || '—'}</p>
                </div>
              )}

              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setSubmitting(true);
                  setFormError('');
                  const fd = new FormData(e.currentTarget);
                  const d = Object.fromEntries(fd.entries());
                  try {
                    const res = await api<{ mode: 'wire' | 'gateway'; payUrl?: string }>('payments/easebuzz/initiate', {
                      bill: payBill.id,
                      amount: d.amount,
                      payment_mode: payMethod,
                      remarks: d.remarks || '',
                    });
                    if (res.mode === 'gateway' && res.payUrl) {
                      window.location.href = res.payUrl;
                      return;
                    }
                    await refreshPayments();
                    setPayNowBillId(null);
                    toast('Payment completed via Easebuzz');
                  } catch (err) {
                    setFormError((err as Error).message);
                  } finally {
                    setSubmitting(false);
                  }
                }}
              >
                <div className="formgrid">
                  <label className="field">
                    Amount to pay (₹)
                    <input
                      name="amount"
                      type="number"
                      min="0.01"
                      step="0.01"
                      defaultValue={(payAvail / 100).toFixed(2)}
                      required
                    />
                  </label>
                  <label className="field wide">
                    Remarks
                    <input name="remarks" placeholder="Optional payment note" />
                  </label>
                </div>
                {formError && <p className="error">{formError}</p>}
                <div className="actions">
                  <button type="button" className="btn" onClick={() => setPayNowBillId(null)}>Cancel</button>
                  <button className="btn primary" disabled={submitting}>{submitting&&<Spin/>}Pay via Easebuzz</button>
                </div>
              </form>
            </section>
          )}
          <section className="panel">
            <h2>Approved bills — payable balances</h2>
            {renderFilters()}
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Bill / vendor</th>
                    <th>Approved</th>
                    <th>Settled</th>
                    <th>Reserved</th>
                    <th>Available</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {elig.length ? (
                    elig.map((x) => (
                      <tr key={x.id}>
                        <td>
                          <button className="rowlink" onClick={() => openDetail('bill', x.id)}>
                            BILL-{x.id} · {x.vendor_name}
                          </button>
                        </td>
                        <td>{money(x.approved)}</td>
                        <td>{money(x.paid)}</td>
                        <td>{money(x.reserved)}</td>
                        <td>{money(x.approved - x.paid - x.reserved)}</td>
                        <td>
                          {hasRole('chairman', 'ceo') && x.approved > x.paid + x.reserved ? (
                            <div className="actions" style={{ gap: 6 }}>
                              {hasRole('chairman') && (
                                <button
                                  type="button"
                                  className="btn primary"
                                  onClick={() => {
                                    setPayNowBillId(x.id);
                                    setPayMethod('qr');
                                    setFormError('');
                                  }}
                                >
                                  Pay now
                                </button>
                              )}
                              <button
                                type="button"
                                className="btn"
                                onClick={() => setModal({ type: 'newpay', id: x.id })}
                              >
                                Prepare release
                              </button>
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="empty">
                        No records found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <h2>Payment register</h2>
            <div className="actions noprint">
              <button type="button" className="btn" onClick={triggerSheet}>
                Print authorisation sheet
              </button>
              <button type="button" className="btn" onClick={() => exportCSV('payments')}>
                Export CSV
              </button>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Payment / vendor</th>
                    <th>Release amount</th>
                    <th>Status</th>
                    <th>Owner</th>
                    <th>Age</th>
                    <th>Deadline / schedule</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPayments.length ? (
                    filteredPayments.map((x) => (
                      <tr key={x.id}>
                        <td>
                          <button className="rowlink" onClick={() => openDetail('payment', x.id)}>
                            PAY-{x.id} · {x.vendor_name}
                          </button>
                          <br />
                          <small>
                            BILL-{x.bill} · {x.org}
                          </small>
                        </td>
                        <td>{money(x.amount)}</td>
                        <td>{renderTag(x.status, x.overdue)}</td>
                        <td>{x.owner_name}</td>
                        <td>{renderAges(x)}</td>
                        <td>
                          {dt(x.due)}
                          <br />
                          <small>{x.release_date || 'Immediate'}</small>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={6} className="empty">
                        No records found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      );
    }

    if (page === 'tasks') {
      return (
        <section className="panel">
          <h2>Assignments, meeting points &amp; document requests</h2>
          <div className="actions noprint">
            {can('task_create') && (
              <button type="button" className="btn primary" onClick={() => setModal({ type: 'newtask' })}>
                + Assign work
              </button>
            )}
            <button type="button" className="btn" onClick={() => exportCSV('tasks')}>
              Export CSV
            </button>
            <button type="button" className="btn" onClick={() => window.print()}>
              Print
            </button>
          </div>
          {renderFilters()}
          <div className="printhead">
            <h1>SEG OneDesk</h1>
            <h2>Assignments</h2>
            <p>
              Generated {dt(new Date().toISOString())} · {me.name}
            </p>
          </div>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Assignment</th>
                  <th>Assigned to</th>
                  <th>Current owner</th>
                  <th>Status / progress</th>
                  <th>Bucket / total</th>
                  <th>Deadline</th>
                </tr>
              </thead>
              <tbody>
                {filteredTasks.length ? (
                  filteredTasks.map((x) => (
                    <tr key={x.id}>
                      <td>
                        <button className="rowlink" onClick={() => openDetail('task', x.id)}>
                          TASK-{x.id} · {x.title}
                        </button>
                        <br />
                        <small>
                          {nice(x.kind)} · {nice(x.priority)}
                        </small>
                      </td>
                      <td>{x.assignee_name}</td>
                      <td>{x.owner_name}</td>
                      <td>
                        {renderTag(x.status, x.overdue)}
                        <br />
                        <small>{x.progress}% complete</small>
                      </td>
                      <td>{renderAges(x)}</td>
                      <td>{dt(x.due)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={6} className="empty">
                      No records found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      );
    }

    if (page === 'drive') {
      const d = docs.filter((x) => !x.bill && !x.task && !x.payment);
      const f = d.filter((x) => matches(x as unknown as Record<string, unknown>));
      const people = [...new Set(d.map((x) => x.owner))];
      return (
        <>
          <section className="panel">
            <h2>Employee folders</h2>
            <div className="actions noprint">
              {can('drive_upload') && (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => setModal({ type: 'upload', kind: null, id: null })}
                >
                  + Upload document
                </button>
              )}
            </div>
            <div className="foldergrid">
              {people.length ? (
                people.map((id) => (
                  <button
                    key={id}
                    className="folder"
                    onClick={() => setOwnerFilter(String(id))}
                  >
                    ? {findStaff(id)}
                    <small>{d.filter((x) => x.owner === id).length} documents</small>
                  </button>
                ))
              ) : (
                <p className="muted">No documents yet</p>
              )}
            </div>
          </section>
          <section className="panel">
            <h2>Official document library</h2>
            {renderFilters(false)}
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Owner / institution</th>
                    <th>Category</th>
                    <th>Uploaded</th>
                    <th>Download</th>
                  </tr>
                </thead>
                <tbody>
                  {f.length ? (
                    f.map((x) => (
                      <tr key={x.id}>
                        <td>
                          {x.title}
                          <br />
                          <small>{x.filename}</small>
                        </td>
                        <td>
                          {x.owner_name}
                          <br />
                          <small>
                            {x.org} · {x.dept}
                          </small>
                        </td>
                        <td>
                          {nice(x.category)}
                          <br />
                          <small>{x.visibility}</small>
                        </td>
                        <td>{dt(x.created)}</td>
                        <td>
                          <a href={`/api/documents/${x.id}/download`} target="_blank" rel="noopener noreferrer">
                            Open / Download
                          </a>
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="empty">
                        No records found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      );
    }

    if (page === 'vendors') {
      const fv = vendors.filter((x) => matches(x as unknown as Record<string, unknown>));
      return (
        <section className="panel">
          <h2>Vendor master</h2>
          <div className="actions noprint">
            {can('vendor_manage') && (
              <button type="button" className="btn primary" onClick={() => setPage('newvendor')}>
                + Add vendor
              </button>
            )}
          </div>
          {renderFilters(false)}
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Vendor</th>
                  <th>Institution</th>
                  <th>Address / phone / bank</th>
                  <th>Approved / paid / outstanding</th>
                </tr>
              </thead>
              <tbody>
                {fv.length ? (
                  fv.map((x) => {
                    const a = bills.filter((b) => b.vendor === x.id && b.status === 'approved');
                    const ap = a.reduce((s, b) => s + b.approved, 0);
                    const pd = a.reduce((s, b) => s + b.paid, 0);
                    return (
                      <tr key={x.id}>
                        <td>{x.name}</td>
                        <td>{x.org}</td>
                        <td>
                          {x.address && <>{x.address}<br /></>}
                          {x.contact && <>Ph: {x.contact}<br /></>}
                          {x.gstin ? <small>GSTIN: {x.gstin}</small> : (!x.address && !x.contact ? '—' : null)}
                          {x.account_name && <><br /><small>A/C Name: {x.account_name}</small></>}
                          {x.bank_account && <><br /><small>A/C: {x.bank_account} · IFSC: {x.ifsc}</small></>}
                          {x.upi && <><br /><small>UPI: {x.upi}</small></>}
                        </td>
                        <td>
                          {money(ap)} / {money(pd)} / {money(ap - pd)}
                        </td>
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={4} className="empty">
                      No records found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      );
    }

    if (page === 'reports') {
      const a = bucketItems.filter((x) => isActive(x) && matches(x as unknown as Record<string, unknown>));
      const owners = [...new Set(a.map((x) => x.owner))];
      return (
        <>
          <section className="panel">
            <h2>Management ageing report</h2>
            {renderFilters()}
            <div className="actions noprint">
              <button type="button" className="btn" onClick={() => exportCSV('reports')}>
                Export CSV
              </button>
              <button type="button" className="btn" onClick={() => window.print()}>
                Print report
              </button>
            </div>
            <div className="printhead">
              <h1>SEG OneDesk</h1>
              <h2>Employee-wise pendency report</h2>
              <p>
                Generated {dt(new Date().toISOString())} · {me.name}
              </p>
            </div>
            <div className="cards">
              <div className="metric">
                <small>Open items</small>
                <strong>{a.length}</strong>
              </div>
              <div className="metric">
                <small>Overdue</small>
                <strong>{a.filter((x) => x.overdue).length}</strong>
              </div>
              <div className="metric">
                <small>0–2 days</small>
                <strong>{a.filter((x) => x.bucket_age <= 2).length}</strong>
              </div>
              <div className="metric">
                <small>Over 7 days</small>
                <strong>{a.filter((x) => x.bucket_age > 7).length}</strong>
              </div>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Bills</th>
                    <th>Payments</th>
                    <th>Tasks</th>
                    <th>Overdue</th>
                    <th>Oldest</th>
                  </tr>
                </thead>
                <tbody>
                  {owners.length ? (
                    owners.map((id) => {
                      const x = a.filter((y) => y.owner === id);
                      return (
                        <tr key={id}>
                          <td>
                            <button className="rowlink" onClick={() => setOwnerFilter(String(id))}>
                              {findStaff(id)}
                            </button>
                          </td>
                          <td>{x.filter((y) => y.kind === 'bill').length}</td>
                          <td>{x.filter((y) => y.kind === 'payment').length}</td>
                          <td>{x.filter((y) => y.kind === 'task').length}</td>
                          <td>{x.filter((y) => y.overdue).length}</td>
                          <td>{Math.max(...x.map((y) => y.bucket_age))} days</td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr>
                      <td colSpan={6} className="empty">
                        No records found
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <h2>Detailed pendency</h2>
            {renderBucketTable([...a].sort((x, y) => y.overdue - x.overdue || y.bucket_age - x.bucket_age))}
          </section>
        </>
      );
    }

    if (page === 'admin') {
      return (
        <>
          <section className="panel">
            <h2>User accounts &amp; role access</h2>
            <div className="actions">
              <button type="button" className="btn primary" onClick={() => setModal({ type: 'newuser' })}>
                + New user
              </button>
            </div>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Employee</th>
                    <th>Username</th>
                    <th>Role</th>
                    <th>Institution / dept</th>
                    <th>Status</th>
                    <th>Access</th>
                  </tr>
                </thead>
                <tbody>
                  {staff.map((x) => (
                    <tr key={x.id}>
                      <td>{x.name}</td>
                      <td>{x.username}</td>
                      <td>{nice(x.role)}</td>
                      <td>
                        {x.org} / {x.dept}
                      </td>
                      <td>{x.active ? 'Active' : 'Inactive'}</td>
                      <td>
                        {x.id === me.id ? (
                          'Current account'
                        ) : (
                          <div className="actions">
                            <button
                              type="button"
                              className="btn"
                              onClick={() => setModal({ type: 'edituser', id: x.id })}
                            >
                              Edit access
                            </button>
                            <button
                              type="button"
                              className="btn danger"
                              onClick={async () => {
                                if (!window.confirm(`Delete user "${x.name}" (${x.username})?`)) return;
                                try {
                                  await api(`staff/${x.id}/delete`, {});
                                  const st = await api<User[]>('staff');
                                  setStaff(st);
                                  toast('User deleted');
                                } catch (err) {
                                  toast((err as Error).message);
                                }
                              }}
                            >
                              Delete
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="panel">
            <h2>Service-level deadlines</h2>
            <p className="muted">Calendar days from receipt by the current owner. Changes apply to new stages.</p>
            <button type="button" className="btn primary" onClick={() => setModal({ type: 'sla' })}>
              Configure SLA
            </button>
            <div className="scroll">
              <table>
                <thead>
                  <tr>
                    <th>Stage</th>
                    <th>Days</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(settings.sla || {}).map(([k, v]) => (
                    <tr key={k}>
                      <td>{nice(k)}</td>
                      <td>{v}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      );
    }

    if (page === 'newbill') {
      return (
        <section className="panel">
          <h2>Create New Bill</h2>
          <form onSubmit={async (e) => {
            e.preventDefault(); setSubmitting(true); setFormError('');
            const fd = new FormData(e.currentTarget);
            const docFile = fd.get('doc_file');
            const qrFile = fd.get('qr_file');
            const docCat = String(fd.get('doc_category') || 'invoice');
            fd.delete('doc_file');
            fd.delete('qr_file');
            fd.delete('doc_category');
            const d = Object.fromEntries(fd.entries()) as Record<string, unknown>;
            try {
              const route = { ceo: d['ceo'] ? Number(d['ceo']) : null, chairman: d['chairman'] ? Number(d['chairman']) : null };
              const r = await api<{ id: number }>('bills', { ...d, route });
              if (docFile instanceof File && docFile.size > 0) {
                const up = new FormData();
                up.append('bill', String(r.id));
                up.append('category', docCat);
                up.append('title', docFile.name);
                up.append('file', docFile);
                await api('documents', up);
              }
              if (qrFile instanceof File && qrFile.size > 0) {
                const upQr = new FormData();
                upQr.append('bill', String(r.id));
                upQr.append('category', 'vendor_qr');
                upQr.append('title', 'Vendor Payment QR Code');
                upQr.append('file', qrFile);
                await api('documents', upQr);
              }
              await Promise.all([refreshBills(), refreshDocs()]);
              toast('Bill draft created');
              await openDetail('bill', r.id);
              setPage('bills');
            } catch (err) { setFormError((err as Error).message); } finally { setSubmitting(false); }
          }}>
            <div className="formgrid">
              <label className="field">Institution
                <select
                  name="org"
                  value={newBillOrg || (INSTITUTIONS.some(([c]) => c === me.org) ? me.org : INSTITUTIONS[0][0])}
                  onChange={(e) => setNewBillOrg(e.target.value)}
                  required
                >
                  {INSTITUTIONS.map(([code, label]) => (<option key={code} value={code}>{label}</option>))}
                </select>
              </label>
              <label className="field">Department
                <select name="dept" required defaultValue={me.dept}>
                  {['Admin','Housekeeping','Networking','Civil','Registrar','Approval - Council','Court Approval','Internet'].map((d) => (<option key={d} value={d}>{d}</option>))}
                </select>
              </label>
              <label className="field">Vendor
                <select
                  name="vendor"
                  required
                  defaultValue=""
                  onChange={(e) => {
                    const v = vendors.find((x) => String(x.id) === e.target.value);
                    if (v) {
                      setNewBillBank({
                        account_name: v.account_name || '',
                        bank_account: v.bank_account || '',
                        ifsc: v.ifsc || '',
                        upi: v.upi || '',
                      });
                    }
                  }}
                >
                  <option value="">Select vendor</option>
                  {vendors
                    .filter(() => true)
                    .map((x) => (<option key={x.id} value={String(x.id)}>{x.name} - {x.org}</option>))}
                </select>
              </label>
              <label className="field">Category
                <select name="category" defaultValue="purchase">
                  {Object.keys(settings.required).map((x) => (<option key={x} value={x}>{nice(x)}</option>))}
                </select>
              </label>
              <label className="field">Invoice Number <input name="invoice" required /></label>
              <label className="field">Invoice Date <input name="invoice_date" type="date" defaultValue={today()} required /></label>
              <label className="field">Received Date <input name="received" type="date" defaultValue={today()} required /></label>
              <label className="field wide">Work / Purchase Title <input name="title" required /></label>
              <label className="field wide">Description <textarea name="description" rows={3} /></label>
              <label className="field">Gross Invoice Amount (Rs) <input name="gross" type="number" min="0" step="0.01" required /></label>
              <label className="field">Past Payment / Deductions (Rs) <input name="deductions" type="number" min="0" step="0.01" defaultValue="0" /></label>
              <label className="field">Recommended First Release (Rs) <input name="requested" type="number" min="0" step="0.01" defaultValue="0" required /></label>
              <label className="field">CEO Reviewer
                <select name="ceo" required defaultValue="">
                  {staffOpts('ceo').map(([val, lbl]) => (<option key={String(val)} value={String(val)}>{lbl}</option>))}
                </select>
              </label>
              <label className="field">Chairman Review
                <select name="chairman" required defaultValue="">
                  {staffOpts('chairman').map(([val, lbl]) => (<option key={String(val)} value={String(val)}>{lbl}</option>))}
                </select>
              </label>
              <label className="field">Account Holder / Bank Name <input name="vendor_account_name" value={newBillBank.account_name} onChange={(e) => setNewBillBank((b) => ({ ...b, account_name: e.target.value }))} placeholder="Account holder or bank name" /></label>
              <label className="field">Vendor Bank Account Number <input name="vendor_bank_account" value={newBillBank.bank_account} onChange={(e) => setNewBillBank((b) => ({ ...b, bank_account: e.target.value }))} placeholder="e.g. 1234567890" /></label>
              <label className="field">Vendor IFSC Code <input name="vendor_ifsc" value={newBillBank.ifsc} onChange={(e) => setNewBillBank((b) => ({ ...b, ifsc: e.target.value }))} placeholder="e.g. SBIN0001234" /></label>
              <label className="field">Vendor UPI ID <input name="vendor_upi" value={newBillBank.upi} onChange={(e) => setNewBillBank((b) => ({ ...b, upi: e.target.value }))} placeholder="e.g. vendor@upi" /></label>
              <label className="field">Vendor Payment QR Code <input name="qr_file" type="file" accept="image/*,.pdf" /></label>
              <label className="field">Document type
                <select name="doc_category" defaultValue="invoice">
                  <option value="invoice">Invoice</option>
                  <option value="signed_approval">Signed approval</option>
                  <option value="gate_entry">Gate entry</option>
                  <option value="store_entry">Store entry</option>
                  <option value="work_completion">Work completion</option>
                  <option value="quotation">Quotation</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="field">Attach vendor / bill document <input name="doc_file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt,.csv" /></label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setPage('bills')}>Cancel</button>
              <button className="btn primary" disabled={submitting}>{submitting&&<Spin/>}Create draft</button>
            </div>
          </form>
        </section>
      );
    }

    if (page === 'newvendor') {
      return (
        <section className="panel">
          <h2>Add vendor</h2>
          <form onSubmit={async (e) => {
            e.preventDefault(); setSubmitting(true); setFormError('');
            const fd = new FormData(e.currentTarget);
            const d = Object.fromEntries(fd.entries());
            try {
              await api('vendors', d);
              const vn = await api<Vendor[]>('vendors');
              setVendors(vn); toast('Vendor added'); setPage('vendors');
            } catch (err) { setFormError((err as Error).message); } finally { setSubmitting(false); }
          }}>
            <div className="formgrid">
              <label className="field">Institution
                {isGlobal ? (
                  <select name="org" defaultValue={INSTITUTIONS[0][0]} required>
                    {INSTITUTIONS.map(([code, label]) => (<option key={code} value={code}>{label}</option>))}
                  </select>
                ) : (<input name="org" defaultValue={me.org} readOnly />)}
              </label>
              <label className="field">Company / store name <input name="name" required /></label>
              <label className="field">Address <input name="address" placeholder="Store / company address" required /></label>
              <label className="field">Phone number <input name="contact" placeholder="e.g. 9876543210" required /></label>
              <label className="field">GSTIN <input name="gstin" /></label>
              <label className="field">Account holder / bank name <input name="account_name" placeholder="e.g. ABC Enterprises / SBI" /></label>
              <label className="field">Bank account number <input name="bank_account" placeholder="e.g. 1234567890" /></label>
              <label className="field">IFSC code <input name="ifsc" placeholder="e.g. SBIN0001234" /></label>
              <label className="field">UPI ID <input name="upi" placeholder="e.g. vendor@upi" /></label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setPage('vendors')}>Cancel</button>
              <button className="btn primary" disabled={submitting}>{submitting&&<Spin/>}Save vendor</button>
            </div>
          </form>
        </section>
      );
    }

    if (page === 'audit') {
      return (
        <section className="panel">
          <h2>Audit events — latest 1,000</h2>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Employee</th>
                  <th>Action</th>
                  <th>Record</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {auditRows.length ? (
                  auditRows.map((x) => (
                    <tr key={x.id}>
                      <td>{dt(x.created)}</td>
                      <td>{x.actor_name}</td>
                      <td>{nice(x.action)}</td>
                      <td>
                        {x.kind} {x.ref}
                      </td>
                      <td>{x.detail}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={5} className="empty">
                      No records found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>
      );
    }

    return null;
  };

  const renderModalContent = () => {
    if (!modal) return null;

    const closeBtn = (
      <button type="button" className="btn" onClick={() => setModal(null)}>
        Close
      </button>
    );

    if (modal.type === 'detail') {
      const { kind, id, history } = modal;
      const x =
        kind === 'bill'
          ? bills.find((v) => v.id === id)
          : kind === 'payment'
            ? payments.find((v) => v.id === id)
            : tasks.find((v) => v.id === id);
      if (!x) {
        return (
          <>
            <div className="modalhead">
              <h2>Record not available</h2>
              {closeBtn}
            </div>
          </>
        );
      }

      const pairs: Array<[string, string]> = [
        ['Institution', x.org],
        ['Current owner', x.owner_name],
        ['Status', nice(x.status)],
        ['Created', dt(x.created)],
        ['In current bucket', `${x.bucket_age} days`],
        ['Total age', `${x.age} days`],
        ['Deadline', dt(x.due)],
        ['Overdue', `${x.overdue} days`],
      ];

      const actionButtons: React.ReactNode[] = [];

      if (kind === 'bill') {
        const b = x as Bill;
        pairs.push(
          ['Vendor', b.vendor_name],
          ['Invoice', b.invoice],
          ['Invoice / receipt date', `${b.invoice_date} / ${b.received}`],
          ['Stage', nice(b.stage)],
          ['Gross', money(b.gross)],
          ['Deductions', money(b.deductions)],
          ['Net requested', money(b.gross - b.deductions)],
          ['Recommended release', money(b.requested)],
          ['Approved', money(b.approved)],
          ['Paid', money(b.paid)],
          ['Reserved', money(b.reserved)],
          ['Description', b.description],
          ...(b.vendor_account_name ? [['Vendor A/C name', b.vendor_account_name] as [string, string]] : []),
          ...(b.vendor_bank_account ? [['Vendor A/C & IFSC', `${b.vendor_bank_account}${b.vendor_ifsc ? ' · ' + b.vendor_ifsc : ''}`] as [string, string]] : []),
          ...(b.vendor_upi ? [['Vendor UPI ID', b.vendor_upi] as [string, string]] : [])
        );
        if (b.owner === me.id) {
          if (b.status === 'draft') {
            actionButtons.push(
              <button key="eb" type="button" className="btn" onClick={() => setModal({ type: 'editbill', id })}>
                Edit draft
              </button>,
              <button
                key="sb"
                type="button"
                className="btn primary"
                onClick={() => setModal({ type: 'action', kind: 'bill', id, act: 'submit' })}
              >
                Submit for approval
              </button>
            );
          }
          if (b.status === 'pending') {
            actionButtons.push(
              <button
                key="ap"
                type="button"
                className="btn primary"
                onClick={() => setModal({ type: 'action', kind: 'bill', id, act: 'approve' })}
              >
                Approve
              </button>,
              <button
                key="rt"
                type="button"
                className="btn"
                onClick={() => setModal({ type: 'action', kind: 'bill', id, act: 'return' })}
              >
                Return for correction
              </button>,
              <button
                key="hd"
                type="button"
                className="btn"
                onClick={() => setModal({ type: 'action', kind: 'bill', id, act: 'hold' })}
              >
                Hold
              </button>,
              <button
                key="rj"
                type="button"
                className="btn danger"
                onClick={() => setModal({ type: 'action', kind: 'bill', id, act: 'reject' })}
              >
                Reject
              </button>
            );
          }
          if (b.status === 'hold') {
            actionButtons.push(
              <button
                key="rs"
                type="button"
                className="btn primary"
                onClick={() => setModal({ type: 'action', kind: 'bill', id, act: 'resume' })}
              >
                Resume review
              </button>
            );
          }
        }
        if (
          b.status === 'approved' &&
          hasRole('chairman', 'ceo') &&
          b.approved > b.paid + b.reserved
        ) {
          actionButtons.push(
            <button
              key="np"
              type="button"
              className="btn primary"
              onClick={() => setModal({ type: 'newpay', id })}
            >
              Prepare payment
            </button>
          );
        }
        if (hasRole('admin')) {
          actionButtons.push(
            <button
              key="db"
              type="button"
              className="btn danger"
              onClick={() =>
                setModal({
                  type: 'confirm',
                  message: `Delete BILL-${id} (${b.title}) and its linked records?`,
                  onConfirm: async () => {
                    await api(`bills/${id}/delete`, {});
                    setModal(null);
                    await refreshBills();
                    toast('Bill deleted');
                  },
                })
              }
            >
              Delete bill
            </button>
          );
        }
      }

      if (kind === 'payment') {
        const p = x as Payment;
        pairs.push(
          ['Bill', `BILL-${p.bill}`],
          ['Vendor', p.vendor_name],
          ['Release amount', money(p.amount)],
          ['Scheduled date', p.release_date || 'Immediate'],
          ['UTR / reference', p.utr || '—'],
          ['Paid at', dt(p.paid_at)]
        );
        if (p.owner === me.id) {
          if (p.status === 'authorised') {
            actionButtons.push(
              <button
                key="pd"
                type="button"
                className="btn primary"
                onClick={() => setModal({ type: 'action', kind: 'payment', id, act: 'paid' })}
              >
                Record payment (UTR)
              </button>,
              <button
                key="ph"
                type="button"
                className="btn"
                onClick={() => setModal({ type: 'action', kind: 'payment', id, act: 'hold' })}
              >
                Hold
              </button>,
              <button
                key="cn"
                type="button"
                className="btn danger"
                onClick={() => setModal({ type: 'action', kind: 'payment', id, act: 'cancel' })}
              >
                Cancel
              </button>
            );
          }
          if (p.status === 'hold') {
            actionButtons.push(
              <button
                key="pr"
                type="button"
                className="btn"
                onClick={() => setModal({ type: 'action', kind: 'payment', id, act: 'resume' })}
              >
                Resume
              </button>
            );
          }
          if (['authorised', 'paid'].includes(p.status)) {
            actionButtons.push(
              <button
                key="apf"
                type="button"
                className="btn"
                onClick={() => setModal({ type: 'upload', kind: 'payment', id })}
              >
                Attach payment proof
              </button>
            );
          }
        }
      }

      if (kind === 'task') {
        const t = x as Task;
        pairs.push(
          ['Assigned employee', t.assignee_name],
          ['Assigned by', t.creator_name],
          ['Original deadline', dt(t.original_due)],
          ['Progress', `${t.progress}%`],
          ['Priority', nice(t.priority)],
          ['Description', t.description]
        );
        if (t.owner === me.id && ['pending', 'in_progress'].includes(t.status)) {
          actionButtons.push(
            <button
              key="tp"
              type="button"
              className="btn"
              onClick={() => setModal({ type: 'action', kind: 'task', id, act: 'progress' })}
            >
              Update progress
            </button>,
            <button
              key="ts"
              type="button"
              className="btn primary"
              onClick={() => setModal({ type: 'action', kind: 'task', id, act: 'submit' })}
            >
              Submit completion
            </button>
          );
        }
        if (t.owner === me.id && t.status === 'submitted') {
          actionButtons.push(
            <button
              key="tc"
              type="button"
              className="btn primary"
              onClick={() => setModal({ type: 'action', kind: 'task', id, act: 'close' })}
            >
              Verify &amp; close
            </button>,
            <button
              key="tr"
              type="button"
              className="btn"
              onClick={() => setModal({ type: 'action', kind: 'task', id, act: 'reopen' })}
            >
              Reopen
            </button>
          );
        }
        if (t.creator === me.id && ['pending', 'in_progress'].includes(t.status)) {
          actionButtons.push(
            <button
              key="te"
              type="button"
              className="btn"
              onClick={() => setModal({ type: 'action', kind: 'task', id, act: 'extend' })}
            >
              Extend deadline
            </button>,
            <button
              key="tra"
              type="button"
              className="btn"
              onClick={() => setModal({ type: 'action', kind: 'task', id, act: 'reassign' })}
            >
              Reassign
            </button>
          );
        }
        if (t.status !== 'closed' && [t.creator, t.owner, t.assignee].includes(me.id)) {
          actionButtons.push(
            <button
              key="ta"
              type="button"
              className="btn"
              onClick={() => setModal({ type: 'upload', kind: 'task', id })}
            >
              Attach evidence
            </button>
          );
        }
      }

      const attachments = docs.filter((d) => d[kind] === id);

      return (
        <>
          <div className="modalhead">
            <h2>
              {kind.toUpperCase()}-{id} · {x.title}
            </h2>
            {closeBtn}
          </div>
          <div className="kv">
            {pairs.map(([k, v], i) => (
              <div key={i}>
                <small>{k}</small>
                <strong>{v}</strong>
              </div>
            ))}
          </div>
          <div className="actions">{actionButtons}</div>
          {kind === 'bill' && x.status === 'draft' && (
            <div className="info">
              Required documents:{' '}
              {(settings.required[(x as Bill).category] || []).map(nice).join(', ')}
            </div>
          )}
          <h3>Attachments</h3>
          <div className="scroll">
            <table>
              <thead>
                <tr>
                  <th>Supporting document</th>
                  <th>Type</th>
                  <th>File</th>
                </tr>
              </thead>
              <tbody>
                {attachments.length ? (
                  attachments.map((d) => (
                    <tr key={d.id}>
                      <td>{d.title}</td>
                      <td>{nice(d.category)}</td>
                      <td>
                        <a href={`/api/documents/${d.id}/download`} target="_blank" rel="noopener noreferrer">
                          {d.filename}
                        </a>
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan={3} className="empty">
                      No records found
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <h3>Movement &amp; audit history</h3>
          {history.map((v) => (
            <div key={v.id} className="history">
              <strong>
                {v.actor_name} · {nice(v.action)}
              </strong>
              <p className="muted">{dt(v.created)}</p>
              <pre>{v.detail ? formatHistory(v.detail) : ''}</pre>
            </div>
          ))}
        </>
      );
    }

    if (modal.type === 'action') {
      const { kind, id, act } = modal;
      const x = (
        kind === 'bill'
          ? bills.find((v) => v.id === id)
          : kind === 'payment'
            ? payments.find((v) => v.id === id)
            : tasks.find((v) => v.id === id)
      ) as Bill | Payment | Task;

      return (
        <>
          <div className="modalhead">
            <h2>
              {nice(act)} · {kind.toUpperCase()}-{id}
            </h2>
            {closeBtn}
          </div>
          <form
            onSubmit={async (e) => {
              const isChairmanApprove = kind === 'bill' && act === 'approve' && (x as Bill).stage === 'chairman';
              if (!isChairmanApprove) {
                await handleModalSubmit(
                  e,
                  (d) => api(`${kind}s/${id}/action`, { ...d, action: act }),
                  () => openDetail(kind, id),
                  kind === 'bill' ? refreshBills : kind === 'payment' ? refreshPayments : refreshTasks
                );
                return;
              }
              e.preventDefault();
              setSubmitting(true);
              setFormError('');
              const fd = new FormData(e.currentTarget);
              const payChoice = String(fd.get('pay_choice') || 'later');
              fd.delete('pay_choice');
              const d = Object.fromEntries(fd.entries());
              try {
                await api(`bills/${id}/action`, { ...d, action: 'approve' });
                await refreshPayments();
                setModal(null);
                if (payChoice === 'now') {
                  setPayNowBillId(id);
                  setPayMethod('qr');
                  setPage('payments');
                  toast('Bill approved — choose payment method');
                } else {
                  setPage('payments');
                  toast('Bill approved — added to payment bucket list');
                }
              } catch (err) {
                setFormError((err as Error).message);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <div className="formgrid">
              {kind === 'bill' && act === 'approve' && (x as Bill).stage === 'chairman' && (
                <>
                  <label className="field">
                    Approved payable (₹)
                    <input
                      name="approved"
                      type="number"
                      min="0"
                      step="0.01"
                      defaultValue={(((x as Bill).gross - (x as Bill).deductions) / 100).toFixed(2)}
                      required
                    />
                  </label>
                  <label className="field">
                    Recommended release (₹)
                    <input
                      name="requested"
                      type="number"
                      min="0"
                      step="0.01"
                      defaultValue={((x as Bill).requested / 100).toFixed(2)}
                      required
                    />
                  </label>
                  <label className="field wide">
                    Payment option
                    <select name="pay_choice" defaultValue="now">
                      <option value="now">Pay now (redirect to payment page: QR / UPI ID / Bank transfer)</option>
                      <option value="later">Pay later (add to payment bucket list)</option>
                    </select>
                  </label>
                </>
              )}

              {act === 'paid' && (
                <label className="field">
                  Bank UTR / payment reference
                  <input name="utr" required />
                </label>
              )}
              {act === 'progress' && (
                <label className="field">
                  Progress (%)
                  <input
                    name="progress"
                    type="number"
                    min="0"
                    max="99"
                    defaultValue={(x as Task).progress}
                    required
                  />
                </label>
              )}
              {['extend', 'reopen'].includes(act) && (
                <label className="field">
                  New deadline
                  <input name="due" type="date" required />
                </label>
              )}
              {act === 'reassign' && (
                <label className="field">
                  New employee
                  <select name="assignee" required defaultValue="">
                    {staffOpts(null, x.org).map(([val, lbl]) => (
                      <option key={String(val)} value={String(val)}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="field wide">
                Remarks / reason
                <textarea name="remarks" />
              </label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={submitting}>
                {submitting&&<Spin/>}{nice(act)}
              </button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'newuser') {
      return (
        <>
          <div className="modalhead">
            <h2>Create employee account</h2>
            {closeBtn}
          </div>
          <form onSubmit={(e) => handleModalSubmit(e, (d) => api('staff', d), undefined, async () => { const st = await api<User[]>('staff'); setStaff(st); })}>
            <div className="formgrid">
              <label className="field">
                Full name
                <input name="name" required />
              </label>
              <label className="field">
                Username
                <input name="username" required />
              </label>
              <label className="field">
                Role
                <select name="role" defaultValue="employee">
                  {settings.roles.map((x) => (
                    <option key={x} value={x}>
                      {nice(x)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Institution
                <select name="org" defaultValue={INSTITUTIONS[0][0]} required>
                  {INSTITUTIONS.map(([code, label]) => (
                    <option key={code} value={code}>
                      {label}
                    </option>
                  ))}
                  <option value="GROUP">GROUP — Group-wide (Admin / CEO / Chairman)</option>
                </select>
              </label>
              <label className="field">
                Department
                <input name="dept" required />
              </label>
              <label className="field">
                Initial password (12+ characters)
                <input name="password" type="password" minLength={12} required />
              </label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={submitting}>
                {submitting&&<Spin/>}Save
              </button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'edituser') {
      const x = staff.find((u) => u.id === modal.id)!;
      const userPerms = JSON.parse(x.permissions || '{}') as Record<string, boolean>;
      return (
        <>
          <div className="modalhead">
            <h2>Access — {x.name}</h2>
            {closeBtn}
          </div>
          <form
            onSubmit={(e) =>
              handleModalSubmit(e, (d) =>
                api(`staff/${modal.id}`, {
                  name: d.name,
                  dept: d.dept,
                  role: d.role,
                  active: d.active === '1',
                  permissions: Object.fromEntries(
                    settings.permissions.filter((p) => d[p] !== 'default').map((p) => [p, d[p] === 'yes'])
                  ),
                })
              )
            }
          >
            <div className="formgrid">
              <label className="field">
                Full name
                <input name="name" defaultValue={x.name} required />
              </label>
              <label className="field">
                Department
                <input name="dept" defaultValue={x.dept} required />
              </label>
              <label className="field">
                Role
                <select name="role" defaultValue={x.role}>
                  {settings.roles.map((r) => (
                    <option key={r} value={r}>
                      {nice(r)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Account active
                <select name="active" defaultValue={String(x.active)}>
                  <option value="1">Active</option>
                  <option value="0">Inactive</option>
                </select>
              </label>
              <div className="wide info">
                Module-level overrides. Financial approval and record scope remain restricted by server-side role
                and ownership rules. Leave as role default where possible.
              </div>
              {settings.permissions.map((p) => {
                const def = Object.hasOwn(userPerms, p) ? (can(p, x) ? 'yes' : 'no') : 'default';
                return (
                  <label key={p} className="field">
                    {nice(p)}
                    <select name={p} defaultValue={def}>
                      <option value="default">Role default</option>
                      <option value="yes">Allow</option>
                      <option value="no">Deny</option>
                    </select>
                  </label>
                );
              })}
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={submitting}>
                {submitting&&<Spin/>}Save
              </button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'sla') {
      return (
        <>
          <div className="modalhead">
            <h2>Configure deadline rules</h2>
            {closeBtn}
          </div>
          <form
            onSubmit={(e) =>
              handleModalSubmit(e, (d) =>
                api('settings', {
                  sla: Object.fromEntries(Object.entries(d).map(([k, v]) => [k, Number(v)])),
                })
              )
            }
          >
            <div className="formgrid">
              {Object.entries(settings.sla).map(([k, v]) => (
                <label key={k} className="field">
                  {nice(k)} (days)
                  <input name={k} type="number" min={1} max={365} defaultValue={v} required />
                </label>
              ))}
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={submitting}>
                {submitting&&<Spin/>}Save
              </button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'confirm') {
      const { message, onConfirm } = modal;
      return (
        <>
          <div className="modalhead"><h2>Are you sure?</h2>{closeBtn}</div>
          <p style={{ margin: '12px 0 20px' }}>{message}</p>
          {formError && <p className="error">{formError}</p>}
          <div className="actions">
            <button type="button" className="btn" onClick={() => setModal(null)}>Cancel</button>
            <button
              type="button"
              className="btn danger"
              disabled={submitting}
              onClick={async () => {
                setSubmitting(true);
                setFormError('');
                try { await onConfirm(); } catch (err) { setFormError((err as Error).message); } finally { setSubmitting(false); }
              }}
            >
              {submitting ? 'Deleting…' : 'Yes, delete'}
            </button>
          </div>
        </>
      );
    }

    if (modal.type === 'upload') {
      const { kind, id } = modal;
      return (
        <>
          <div className="modalhead">
            <h2>Attach document{kind && id ? ` — ${kind.toUpperCase()}-${id}` : ''}</h2>
            {closeBtn}
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmitting(true);
              setFormError('');
              const fd = new FormData(e.currentTarget);
              if (kind && id) fd.append(kind, String(id));
              try {
                await api('documents', fd);
                setModal(null);
                await refreshDocs();
                toast('Document uploaded');
              } catch (err) {
                setFormError((err as Error).message);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <div className="formgrid">
              <label className="field wide">
                Document title
                <input name="title" required />
              </label>
              <label className="field">
                Category
                <select name="category" defaultValue="other">
                  <option value="invoice">Invoice</option>
                  <option value="signed_approval">Signed approval</option>
                  <option value="gate_entry">Gate entry</option>
                  <option value="store_entry">Store entry</option>
                  <option value="work_completion">Work completion</option>
                  <option value="payment_proof">Payment proof</option>
                  <option value="completion_evidence">Completion evidence</option>
                  <option value="quotation">Quotation</option>
                  <option value="photo">Photo</option>
                  <option value="other">Other</option>
                </select>
              </label>
              {!kind && (
                <label className="field">
                  Visibility
                  <select name="visibility" defaultValue="private">
                    <option value="private">Private (owner only)</option>
                    <option value="department">Department</option>
                    <option value="institution">Institution</option>
                  </select>
                </label>
              )}
              {!kind && (
                <label className="field">
                  Employee (owner)
                  <select name="owner" defaultValue={String(me.id)}>
                    {staff.filter((s) => s.active).map((s) => (
                      <option key={s.id} value={String(s.id)}>
                        {s.name} · {s.org}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="field wide">
                File
                <input name="file" type="file" accept=".pdf,.png,.jpg,.jpeg,.webp,.docx,.xlsx,.txt,.csv" required />
              </label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn primary" disabled={submitting}>{submitting&&<Spin/>}Upload</button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'newtask') {
      return (
        <>
          <div className="modalhead">
            <h2>Assign work / meeting point</h2>
            {closeBtn}
          </div>
          <form onSubmit={(e) => handleModalSubmit(e, (d) => api('tasks', d), undefined, refreshTasks)}>
            <div className="formgrid">
              <label className="field wide">
                Title
                <input name="title" required />
              </label>
              <label className="field wide">
                Description
                <textarea name="description" rows={3} />
              </label>
              <label className="field">
                Type
                <select name="kind" defaultValue="assignment">
                  <option value="assignment">Assignment</option>
                  <option value="meeting_point">Meeting point</option>
                  <option value="document_request">Document request</option>
                  <option value="project">Project</option>
                </select>
              </label>
              <label className="field">
                Priority
                <select name="priority" defaultValue="normal">
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </label>
              <label className="field">
                Accountable employee
                <select name="assignee" required defaultValue="">
                  {staffOpts().map(([val, lbl]) => (
                    <option key={String(val)} value={String(val)}>{lbl}</option>
                  ))}
                </select>
              </label>
              <label className="field">
                Deadline
                <input name="due" type="date" required />
              </label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>Cancel</button>
              <button className="btn primary" disabled={submitting}>{submitting&&<Spin/>}Assign</button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'editbill') {
      const b = bills.find((x) => x.id === modal.id);
      if (!b) return null;
      return (
        <>
          <div className="modalhead">
            <h2>Edit draft — BILL-{b.id}</h2>
            <button type="button" className="btn" onClick={() => openDetail('bill', b.id)}>
              Back
            </button>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setSubmitting(true);
              setFormError('');
              const d = Object.fromEntries(new FormData(e.currentTarget).entries());
              try {
                await api(`bills/${b.id}/edit`, d);
                await refreshBills();
                toast('Draft updated');
                await openDetail('bill', b.id);
              } catch (err) {
                setFormError((err as Error).message);
              } finally {
                setSubmitting(false);
              }
            }}
          >
            <div className="formgrid">
              <label className="field wide">
                Work / purchase title
                <input name="title" defaultValue={b.title} required />
              </label>
              <label className="field wide">
                Description
                <textarea name="description" rows={3} defaultValue={b.description} />
              </label>
              <label className="field">
                Gross invoice amount (Rs)
                <input name="gross" type="number" min="0" step="0.01" defaultValue={(b.gross / 100).toFixed(2)} required />
              </label>
              <label className="field">
                Past payment / deductions (Rs)
                <input name="deductions" type="number" min="0" step="0.01" defaultValue={(b.deductions / 100).toFixed(2)} />
              </label>
              <label className="field">
                Recommended first release (Rs)
                <input name="requested" type="number" min="0" step="0.01" defaultValue={(b.requested / 100).toFixed(2)} required />
              </label>
              <label className="field">
                Account holder / bank name
                <input name="vendor_account_name" defaultValue={b.vendor_account_name || ''} placeholder="Account holder or bank name" />
              </label>
              <label className="field">
                Vendor bank account number
                <input name="vendor_bank_account" defaultValue={b.vendor_bank_account || ''} placeholder="e.g. 1234567890" />
              </label>
              <label className="field">
                Vendor IFSC code
                <input name="vendor_ifsc" defaultValue={b.vendor_ifsc || ''} placeholder="e.g. SBIN0001234" />
              </label>
              <label className="field">
                Vendor UPI ID
                <input name="vendor_upi" defaultValue={b.vendor_upi || ''} placeholder="e.g. vendor@upi" />
              </label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => openDetail('bill', b.id)}>
                Cancel
              </button>
              <button className="btn primary" disabled={submitting}>
                {submitting&&<Spin/>}Save changes
              </button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'newpay') {
      const x = bills.find((b) => b.id === modal.id);
      if (!x) {
        return (
          <div className="modalhead">
            <h2>Bill not found</h2>
            {closeBtn}
          </div>
        );
      }
      const avail = x.approved - x.paid - x.reserved;
      return (
        <>
          <div className="modalhead">
            <h2>Prepare payment · BILL-{modal.id}</h2>
            {closeBtn}
          </div>
          <form
            onSubmit={(e) =>
              handleModalSubmit(
                e,
                (d) => api<{ id: number }>('payments', { ...d, bill: modal.id }),
                (r) => openDetail('payment', (r as { id: number }).id)
              )
            }
          >
            <div className="formgrid">
              <div className="info wide">
                Uncommitted approved balance: {money(avail)}. Enter the full available balance or a smaller amount.
              </div>
              <label className="field">
                Release amount (₹)
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  defaultValue={(avail / 100).toFixed(2)}
                  required
                />
              </label>
              <label className="field">
                Scheduled release (optional)
                <input name="release_date" type="date" />
              </label>
              <label className="field">
                Chairman
                <select name="chairman" required defaultValue={hasRole('chairman') ? String(me.id) : ''}>
                  {staffOpts('chairman', x.org).map(([val, lbl]) => (
                    <option key={String(val)} value={String(val)}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Finance owner
                <select name="finance" required defaultValue="">
                  {staffOpts('finance', x.org).map(([val, lbl]) => (
                    <option key={String(val)} value={String(val)}>
                      {lbl}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field wide">
                Remarks
                <textarea name="remarks" />
              </label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={submitting}>
                {submitting && <Spin />}
                {hasRole('chairman') ? 'Authorise release' : 'Send for authorisation'}
              </button>
            </div>
          </form>
        </>
      );
    }

    if (modal.type === 'password') {
      return (
        <>
          <div className="modalhead">
            <h2>Change password</h2>
            {closeBtn}
          </div>
          <form
            onSubmit={(e) =>
              handleModalSubmit(e, async (d) => {
                await api('password', d);
                location.reload();
              })
            }
          >
            <div className="formgrid">
              <label className="field">
                Current password
                <input name="old" type="password" required />
              </label>
              <label className="field">
                New password (12+ characters)
                <input name="new" type="password" minLength={12} required />
              </label>
            </div>
            {formError && <p className="error">{formError}</p>}
            <div className="actions">
              <button type="button" className="btn" onClick={() => setModal(null)}>
                Cancel
              </button>
              <button className="btn primary" disabled={submitting}>
                {submitting&&<Spin/>}Save
              </button>
            </div>
          </form>
        </>
      );
    }

    return null;
  };

  const visibleNavItems = PAGES.filter((x) => visible(x[0]));
  const inBar = visibleNavItems.slice(0, 7);
  const inMore = visibleNavItems.slice(7);
  const moreActive = inMore.some((x) => x[0] === page);
  const initials = me.name.split(' ').map((w: string) => w[0]).slice(0, 2).join('').toUpperCase();
  const navIconKey: Record<string, string> = { home:'home',bucket:'bucket',bills:'bills',payments:'payments',drive:'drive',tasks:'tasks',vendors:'vendors',reports:'reports',admin:'admin',audit:'audit' };
  const navLink = (x: readonly [string, string, string]) => (
    <button key={x[0]} className={`od-link ${x[0] === page ? 'od-on' : ''}`} onClick={() => { setMoreOpen(false); setNavDrawer(false); navigate(x[0]); }}>
      <NavIcon n={navIconKey[x[0]] || 'home'} />{x[1]}
    </button>
  );

  return (
    <>
      <div className="shell od-root">
        <header className={`od-top ${navScrolled ? 'od-scrolled' : ''}`}>
          <div className="od-bar">
            <button type="button" className="od-iconbtn od-burger" onClick={() => setNavDrawer((d) => !d)}>
              <NavIcon n={navDrawer ? 'close' : 'menu'} size={19} />
            </button>
            <a className="od-brand" href="/" onClick={(e) => { e.preventDefault(); navigate('home'); }}>
              <div className="od-logo">S</div>
              <div><b>SEG OneDesk</b><span>Management workspace</span></div>
            </a>
            <nav className="od-nav">
              {inBar.map((x) => navLink(x))}
              {inMore.length > 0 && (
                <div className="od-dd" ref={moreRef as React.RefObject<HTMLDivElement>}>
                  <button type="button" className={`od-link ${moreActive ? 'od-on' : ''}`} onClick={() => setMoreOpen((o) => !o)}>
                    More <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" style={{display:'inline',marginLeft:3,verticalAlign:'middle'}}><path d="M6 9l6 6 6-6" /></svg>
                  </button>
                  {moreOpen && (
                    <div className="od-menu od-left">
                      {inMore.map((x) => navLink(x))}
                    </div>
                  )}
                </div>
              )}
            </nav>
            <div className="od-right-side">
              <div className="od-dd" ref={userRef as React.RefObject<HTMLDivElement>}>
                <button type="button" className={`od-user ${userOpen ? 'od-open' : ''}`} onClick={() => setUserOpen((o) => !o)}>
                  <span className="od-avatar">{initials}</span>
                  <span className="od-meta"><b>{me.name}</b><small>{nice(me.role)} · {me.org}</small></span>
                </button>
                {userOpen && (
                  <div className="od-menu od-right">
                    <div className="od-menu-head"><b>{me.name}</b><small>{nice(me.role)} · {me.org}</small></div>
                    <hr />
                    <button type="button" className="od-link" onClick={() => { setUserOpen(false); setModal({ type: 'password' }); }}><NavIcon n="key" />Change password</button>
                    <button type="button" className="od-link od-danger" onClick={async () => { setUserOpen(false); await api('logout', {}); setMe(null); }}><NavIcon n="out" />Sign out</button>
                  </div>
                )}
              </div>
            </div>
          </div>
          <div className={`od-drawer ${navDrawer ? 'od-open' : ''}`}>
            <div className="od-drawer-in">{visibleNavItems.map((x) => navLink(x))}</div>
          </div>
        </header>
        <main className="main">
          <header className="top">
            <div><h1>{pageTitle}</h1><div className="sub">{me.org} · {nice(me.role)} · India Standard Time</div></div>
            <div className="toolbar">
              <button type="button" className="btn mobileonly" onClick={async () => { await api('logout', {}); setMe(null); }}>Sign out</button>
              <button type="button" className="btn mobileonly" onClick={() => setModal({ type: 'password' })}>Password</button>
            </div>
          </header>
          <div id="content">{renderMainContent()}</div>
        </main>
      </div>

      <dialog ref={dialogRef} id="dialog" onClick={(e) => { if (e.target === dialogRef.current) setModal(null); }} onCancel={(e) => { e.preventDefault(); setModal(null); }}>
        <div id="dialogBody">{renderModalContent()}</div>
      </dialog>

      {toastMsg && (
        <div id="toast" role="status" style={{ display: 'block' }}>
          {toastMsg}
        </div>
      )}
    </>
  );
}
