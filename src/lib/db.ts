import crypto from 'node:crypto';
import { Db, MongoClient } from 'mongodb';
import { DEFAULT_SLA } from './constants';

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

const globalForMongo = globalThis as unknown as {
  mongoClient?: MongoClient;
  mongoDbPromise?: Promise<Db>;
};

async function connectAndSeed(): Promise<Db> {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error('MONGODB_URI is not configured');
  }

  const client =
    globalForMongo.mongoClient ??
    new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 2,
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 10000,
      connectTimeoutMS: 5000,
    });
  if (!globalForMongo.mongoClient) {
    await client.connect();
    globalForMongo.mongoClient = client;
  }

  const db = client.db(process.env.MONGODB_DB || 'seg_onedesk');

  // Fast-path: skip index creation and seeding if already initialized
  const initDoc = (await db.collection('settings').findOne({ key: 'db_init' })) as {
    version?: number;
  } | null;
  if (initDoc?.version === 1) {
    return db;
  }

  // Ensure indexes
  await Promise.all([
    db.collection('users').createIndex({ username: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } }),
    db.collection('users').createIndex({ id: 1 }, { unique: true }),
    db.collection('sessions').createIndex({ token: 1 }, { unique: true }),
    db.collection('vendors').createIndex({ name: 1, org: 1 }, { unique: true }),
    db.collection('vendors').createIndex({ id: 1 }, { unique: true }),
    db.collection('bills').createIndex({ org: 1, vendor: 1, invoice: 1 }, { unique: true, collation: { locale: 'en', strength: 2 } }),
    db.collection('bills').createIndex({ id: 1 }, { unique: true }),
    db.collection('payments').createIndex({ id: 1 }, { unique: true }),
    db.collection('tasks').createIndex({ id: 1 }, { unique: true }),
    db.collection('documents').createIndex({ id: 1 }, { unique: true }),
    db.collection('audit').createIndex({ kind: 1, ref: 1 }),
  ]);

  // Seed admin user if empty
  const userCount = await db.collection('users').countDocuments();
  if (userCount === 0) {
    const adminPassword = process.env.ADMIN_PASSWORD || 'Admin@SEG1234';
    if (adminPassword.length < 12) {
      throw new Error('ADMIN_PASSWORD must be at least 12 characters');
    }
    const adminUsername = process.env.ADMIN_USERNAME || 'admin';
    const adminId = await nextId(db, 'users');
    await db.collection('users').insertOne({
      id: adminId,
      username: adminUsername,
      name: 'System Administrator',
      role: 'admin',
      org: 'GROUP',
      dept: 'Administration',
      hash: pwHash(adminPassword),
      active: 1,
      permissions: '{}',
      created: nowIso(),
    });
  }

  // Seed demo role users + sample vendor if enabled
  if (process.env.SEED_DEMO_USERS !== '0') {
    let demoPassHash: string | null = null;
    const getDemoPassHash = () => {
      if (!demoPassHash) {
        demoPassHash = pwHash(process.env.DEMO_PASSWORD || 'OneDesk@12345');
      }
      return demoPassHash;
    };
    const demoRoles: Array<[string, string, string, string, string]> = [
      ['employee', 'Employee', 'employee', 'SIU', 'IT'],
      ['ceo', 'CEO', 'ceo', 'GROUP', 'Management'],
      ['chairman', 'Chairman', 'chairman', 'GROUP', 'Management'],
    ];

    for (const [uname, fullName, role, org, dept] of demoRoles) {
      const exists = await db
        .collection('users')
        .findOne({ username: uname }, { collation: { locale: 'en', strength: 2 } });
      if (!exists) {
        const uid = await nextId(db, 'users');
        await db.collection('users').insertOne({
          id: uid,
          username: uname,
          name: fullName,
          role,
          org,
          dept,
          hash: getDemoPassHash(),
          active: 1,
          permissions: '{}',
          created: nowIso(),
        });
      }
    }

    const vendorExists = await db.collection('vendors').findOne({ name: 'ABC Enterprises', org: 'SIU' });
    if (!vendorExists) {
      const vid = await nextId(db, 'vendors');
      await db.collection('vendors').insertOne({
        id: vid,
        name: 'ABC Enterprises',
        org: 'SIU',
        gstin: '09AABCU9603R1ZM',
        contact: '9876543210',
        bank_ref: '',
        created: nowIso(),
      });
    }
  }

  // Seed SLA settings & mark DB initialized
  await Promise.all([
    db.collection('settings').updateOne(
      { key: 'sla' },
      { $setOnInsert: { key: 'sla', value: JSON.stringify(DEFAULT_SLA) } },
      { upsert: true }
    ),
    db.collection('settings').updateOne(
      { key: 'db_init' },
      { $set: { key: 'db_init', version: 1 } },
      { upsert: true }
    ),
  ]);

  return db;
}

export async function getDb(): Promise<Db> {
  if (!globalForMongo.mongoDbPromise) {
    globalForMongo.mongoDbPromise = connectAndSeed().catch((err) => {
      globalForMongo.mongoDbPromise = undefined;
      throw err;
    });
  }
  return globalForMongo.mongoDbPromise;
}

export async function nextId(db: Db, name: string): Promise<number> {
  const res = await db
    .collection<{ _id: string; seq: number }>('counters')
    .findOneAndUpdate({ _id: name }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' });
  return res!.seq;
}
