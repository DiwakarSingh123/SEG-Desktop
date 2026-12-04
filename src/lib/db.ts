import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_SLA } from './constants';

function resolveDataDir(): string {
  if (process.env.DATA_DIR) return process.env.DATA_DIR;
  if (process.env.VERCEL) return path.join(os.tmpdir(), 'seg-onedesk-data');
  const localDir = path.join(process.cwd(), 'data');
  try {
    fs.accessSync(process.cwd(), fs.constants.W_OK);
    return localDir;
  } catch {
    return path.join(os.tmpdir(), 'seg-onedesk-data');
  }
}

export const DATA_DIR = resolveDataDir();
export const FILES_DIR = path.join(DATA_DIR, 'files');
const DB_PATH = path.join(DATA_DIR, 'onedesk.sqlite3');

export function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function deadlineIso(days: number): string {
  return new Date(Date.now() + days * 86400 * 1000).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

export function pwHash(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64, {
    N: 16384,
    r: 8,
    p: 1,
  });
  return `${salt}:${derived.toString('hex')}`;
}

export function pwCheck(password: string, stored: string): boolean {
  try {
    const [salt, hashHex] = stored.split(':');
    if (!salt || !hashHex) return false;
    const derived = crypto.scryptSync(password, Buffer.from(salt, 'hex'), 64, {
      N: 16384,
      r: 8,
      p: 1,
    });
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(FILES_DIR, { recursive: true });

  const db = new DatabaseSync(DB_PATH, { timeout: 15000 });
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA foreign_keys=ON;
    PRAGMA busy_timeout=15000;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY,
      username TEXT UNIQUE COLLATE NOCASE,
      name TEXT,
      role TEXT,
      org TEXT,
      dept TEXT,
      hash TEXT,
      active INTEGER DEFAULT 1,
      permissions TEXT DEFAULT '{}',
      created TEXT
    );
    CREATE TABLE IF NOT EXISTS sessions(
      token TEXT PRIMARY KEY,
      user_id INTEGER REFERENCES users(id),
      expires REAL
    );
    CREATE TABLE IF NOT EXISTS login_attempts(
      key TEXT PRIMARY KEY,
      count INTEGER,
      until REAL
    );
    CREATE TABLE IF NOT EXISTS settings(
      key TEXT PRIMARY KEY,
      value TEXT
    );
    CREATE TABLE IF NOT EXISTS vendors(
      id INTEGER PRIMARY KEY,
      name TEXT,
      org TEXT,
      gstin TEXT,
      contact TEXT,
      bank_ref TEXT,
      created TEXT,
      UNIQUE(name, org)
    );
    CREATE TABLE IF NOT EXISTS bills(
      id INTEGER PRIMARY KEY,
      org TEXT,
      dept TEXT,
      creator INTEGER REFERENCES users(id),
      vendor INTEGER REFERENCES vendors(id),
      invoice TEXT COLLATE NOCASE,
      invoice_date TEXT,
      received TEXT,
      category TEXT,
      title TEXT,
      description TEXT,
      gross INTEGER,
      deductions INTEGER,
      requested INTEGER,
      approved INTEGER DEFAULT 0,
      stage TEXT,
      status TEXT,
      owner INTEGER REFERENCES users(id),
      bucket_since TEXT,
      due TEXT,
      created TEXT,
      updated TEXT,
      remarks TEXT DEFAULT '',
      route TEXT,
      route_index INTEGER DEFAULT 0,
      UNIQUE(org, vendor, invoice)
    );
    CREATE TABLE IF NOT EXISTS payments(
      id INTEGER PRIMARY KEY,
      bill INTEGER REFERENCES bills(id),
      amount INTEGER,
      status TEXT,
      owner INTEGER REFERENCES users(id),
      creator INTEGER REFERENCES users(id),
      bucket_since TEXT,
      due TEXT,
      created TEXT,
      updated TEXT,
      utr TEXT DEFAULT '',
      remarks TEXT DEFAULT '',
      paid_at TEXT DEFAULT '',
      release_date TEXT DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS tasks(
      id INTEGER PRIMARY KEY,
      org TEXT,
      dept TEXT,
      creator INTEGER REFERENCES users(id),
      owner INTEGER REFERENCES users(id),
      assignee INTEGER REFERENCES users(id),
      title TEXT,
      description TEXT,
      kind TEXT,
      priority TEXT,
      status TEXT,
      progress INTEGER DEFAULT 0,
      created TEXT,
      bucket_since TEXT,
      due TEXT,
      original_due TEXT,
      remarks TEXT DEFAULT '',
      updated TEXT
    );
    CREATE TABLE IF NOT EXISTS documents(
      id INTEGER PRIMARY KEY,
      org TEXT,
      dept TEXT,
      owner INTEGER REFERENCES users(id),
      uploader INTEGER REFERENCES users(id),
      title TEXT,
      category TEXT,
      visibility TEXT,
      filename TEXT,
      storage TEXT,
      size INTEGER,
      mime TEXT,
      created TEXT,
      bill INTEGER REFERENCES bills(id),
      task INTEGER REFERENCES tasks(id),
      payment INTEGER REFERENCES payments(id)
    );
    CREATE TABLE IF NOT EXISTS audit(
      id INTEGER PRIMARY KEY,
      actor INTEGER REFERENCES users(id),
      action TEXT,
      kind TEXT,
      ref TEXT,
      detail TEXT,
      created TEXT
    );
    CREATE INDEX IF NOT EXISTS bill_owner ON bills(owner, status);
    CREATE INDEX IF NOT EXISTS pay_owner ON payments(owner, status);
    CREATE INDEX IF NOT EXISTS task_owner ON tasks(owner, status);
    CREATE INDEX IF NOT EXISTS audit_ref ON audit(kind, ref);
  `);

  const userCountRow = db.prepare('SELECT count(*) as cnt FROM users').get() as { cnt: number };
  if (!userCountRow.cnt) {
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@SEG1234';
    if (adminPassword.length < 12) {
      throw new Error('ADMIN_PASSWORD must be at least 12 characters');
    }
    const adminUsername = process.env.ADMIN_USERNAME || 'admin';
    db.prepare(
      'INSERT INTO users(username,name,role,org,dept,hash,created) VALUES(?,?,?,?,?,?,?)'
    ).run(adminUsername, 'System Administrator', 'admin', 'GROUP', 'Administration', pwHash(adminPassword), nowIso());
  }

  if (process.env.SEED_DEMO_USERS !== '0') {
    const demoPass = pwHash(process.env.DEMO_PASSWORD || 'OneDesk@12345');
    const demoRoles: Array<[string, string, string, string, string]> = [
      ['employee', 'Rahul Employee', 'employee', 'SIU', 'IT'],
      ['hod', 'Amit HOD', 'hod', 'SIU', 'IT'],
      ['gate', 'Ramesh Gate', 'gate', 'SIU', 'IT'],
      ['store', 'Suresh Store', 'store', 'SIU', 'IT'],
      ['accounts', 'Priya Accounts', 'accounts', 'SIU', 'IT'],
      ['ceo', 'Vikram CEO', 'ceo', 'GROUP', 'Management'],
      ['chairman', 'Dr. Chairman', 'chairman', 'GROUP', 'Management'],
      ['finance', 'Neha Finance', 'finance', 'SIU', 'IT'],
      ['purchase', 'Karan Purchase', 'purchase', 'SIU', 'IT'],
      ['auditor', 'Anil Auditor', 'auditor', 'SIU', 'IT'],
    ];
    for (const [uname, fullName, role, org, dept] of demoRoles) {
      db.prepare(
        'INSERT OR IGNORE INTO users(username,name,role,org,dept,hash,created) VALUES(?,?,?,?,?,?,?)'
      ).run(uname, fullName, role, org, dept, demoPass, nowIso());
    }
    db.prepare(
      'INSERT OR IGNORE INTO vendors(name,org,gstin,contact,bank_ref,created) VALUES(?,?,?,?,?,?)'
    ).run('ABC Enterprises', 'SIU', '09AABCU9603R1ZM', '9876543210', '', nowIso());
  }

  db.prepare('INSERT OR IGNORE INTO settings VALUES(?, ?)').run('sla', JSON.stringify(DEFAULT_SLA));

  dbInstance = db;
  return db;
}

export function withTx<T>(fn: (db: DatabaseSync) => T): T {
  const db = getDb();
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn(db);
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure
    }
    throw err;
  }
}
