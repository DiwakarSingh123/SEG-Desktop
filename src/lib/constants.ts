export const ROLES = [
  'admin',
  'chairman',
  'ceo',
  'finance',
  'accounts',
  'hod',
  'purchase',
  'store',
  'gate',
  'employee',
  'auditor',
] as const;

export const GLOBAL_ROLES = new Set(['admin', 'chairman', 'ceo']);

export const DEFAULT_SLA: Record<string, number> = {
  hod: 2,
  gate: 1,
  store: 1,
  accounts: 2,
  ceo: 1,
  chairman: 2,
  payment: 2,
  task: 3,
  verify: 2,
  document: 2,
};

export const REQUIRED_DOCS: Record<string, string[]> = {
  purchase: ['invoice', 'signed_approval', 'gate_entry', 'store_entry'],
  civil: ['invoice', 'signed_approval', 'work_completion'],
  service: ['invoice', 'signed_approval', 'work_completion'],
  other: ['invoice', 'signed_approval'],
};

export const DOC_TYPES = new Set([
  'invoice',
  'signed_approval',
  'gate_entry',
  'store_entry',
  'work_completion',
  'purchase_order',
  'measurement',
  'quotation',
  'photo',
  'other',
  'payment_proof',
  'completion_evidence',
]);

export const PERMS = [
  'bill_create',
  'bill_view',
  'payment_view',
  'task_create',
  'task_view',
  'drive_upload',
  'drive_view',
  'report_view',
  'vendor_manage',
] as const;

export const ROLE_PERMS: Record<string, Set<string>> = {
  admin: new Set(PERMS),
  chairman: new Set(PERMS),
  ceo: new Set(PERMS),
  finance: new Set(['bill_view', 'payment_view', 'report_view', 'vendor_manage', 'task_view', 'drive_view']),
  accounts: new Set(['bill_create', 'bill_view', 'payment_view', 'report_view', 'vendor_manage', 'task_view', 'drive_upload', 'drive_view']),
  hod: new Set(['bill_create', 'bill_view', 'task_create', 'task_view', 'drive_upload', 'drive_view', 'report_view']),
  purchase: new Set(['bill_create', 'bill_view', 'task_view', 'drive_upload', 'drive_view', 'vendor_manage']),
  store: new Set(['bill_view', 'task_view', 'drive_upload', 'drive_view']),
  gate: new Set(['bill_view', 'task_view', 'drive_upload', 'drive_view']),
  employee: new Set(['bill_create', 'task_view', 'drive_upload', 'drive_view']),
  auditor: new Set(['bill_view', 'payment_view', 'task_view', 'drive_view', 'report_view']),
};

export const SESSION_HOURS = 12;

export const INSTITUTIONS: Array<[string, string]> = [
  ['SSITM', 'SSITM — Shivdan Singh Institute of Technology and Management'],
  ['SITM', 'SITM — Saroj Institute of Technology and Management'],
  ['LIP', 'LIP — Lucknow Institute of Pharmacy'],
  ['SCL', 'SCL — Saroj College of Law'],
  ['SCP', 'SCP — Saroj College of Pharmacy'],
  ['SCEP', 'SCEP — Saroj College of Engineering and Polytechnic'],
];
