import crypto from 'node:crypto';

export function getEasebuzzConfig() {
  const key = (process.env.EASEBUZZ_KEY || '').trim();
  const salt = (process.env.EASEBUZZ_SALT || '').trim();
  const env = (process.env.EASEBUZZ_ENV || 'test').trim().toLowerCase() === 'prod' ? 'prod' : 'test';
  const wireAccount = (process.env.EASEBUZZ_WIRE_ACCOUNT || '').trim();
  return { key, salt, env, wireAccount };
}

export function isEasebuzzConfigured(): boolean {
  const { key, salt } = getEasebuzzConfig();
  return Boolean(key && salt);
}

function sha512(input: string): string {
  return crypto.createHash('sha512').update(input).digest('hex');
}

export async function initiateEasebuzzGateway(params: {
  txnid: string;
  amount: string;
  productinfo: string;
  firstname: string;
  email: string;
  phone: string;
  surl: string;
  furl: string;
  show_payment_mode?: string;
}) {
  const { key, salt, env } = getEasebuzzConfig();
  if (!key || !salt) {
    throw new Error('Easebuzz credentials (EASEBUZZ_KEY, EASEBUZZ_SALT) are not configured in .env');
  }

  const hashSeq = [
    key,
    params.txnid,
    params.amount,
    params.productinfo,
    params.firstname,
    params.email,
    '', '', '', '', '', '', '', '', '', '', // udf1..udf10
    salt,
  ].join('|');

  const form = new URLSearchParams({
    key,
    txnid: params.txnid,
    amount: params.amount,
    productinfo: params.productinfo,
    firstname: params.firstname,
    email: params.email,
    phone: params.phone,
    surl: params.surl,
    furl: params.furl,
    hash: sha512(hashSeq),
  });
  if (params.show_payment_mode) {
    form.set('show_payment_mode', params.show_payment_mode);
  }

  const base = env === 'prod' ? 'https://pay.easebuzz.in' : 'https://testpay.easebuzz.in';
  const res = await fetch(`${base}/payment/initiateLink`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: form.toString(),
  });
  const data = (await res.json()) as { status?: number; data?: string; error_desc?: string };
  if (data.status !== 1 || !data.data) {
    throw new Error(data.error_desc || data.data || 'Easebuzz payment initiation failed');
  }
  return {
    accessKey: data.data,
    payUrl: `${base}/pay/${data.data}`,
  };
}

export function verifyEasebuzzGatewayHash(params: Record<string, string>): boolean {
  const { key, salt } = getEasebuzzConfig();
  if (!key || !salt || !params.hash) return false;

  const reverseSeq = [
    salt,
    params.status || '',
    params.udf10 || '',
    params.udf9 || '',
    params.udf8 || '',
    params.udf7 || '',
    params.udf6 || '',
    params.udf5 || '',
    params.udf4 || '',
    params.udf3 || '',
    params.udf2 || '',
    params.udf1 || '',
    params.email || '',
    params.firstname || '',
    params.productinfo || '',
    params.amount || '',
    params.txnid || '',
    key,
  ].join('|');

  const expected = sha512(reverseSeq);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(params.hash, 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function initiateEasebuzzWire(params: {
  unique_request_number: string;
  amount: number;
  payment_mode: 'IMPS' | 'NEFT' | 'RTGS' | 'UPI';
  beneficiary_name: string;
  account_number?: string;
  ifsc?: string;
  upi_handle?: string;
}) {
  const { key, salt, wireAccount } = getEasebuzzConfig();
  if (!key || !salt || !wireAccount) {
    throw new Error('Easebuzz Wire credentials (EASEBUZZ_KEY, EASEBUZZ_SALT, EASEBUZZ_WIRE_ACCOUNT) are not configured');
  }

  const hashInput = [
    key,
    params.account_number || '',
    params.ifsc || '',
    params.upi_handle || '',
    params.unique_request_number,
    params.amount.toFixed(2),
    salt,
  ].join('|');

  const res = await fetch('https://wire.easebuzz.in/api/v1/quick_transfers/initiate/', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: sha512(hashInput),
      'WIRE-API-KEY': key,
    },
    body: JSON.stringify({
      key,
      virtual_account_number: wireAccount,
      beneficiary_type: params.payment_mode === 'UPI' ? 'upi' : 'bank_account',
      beneficiary_name: params.beneficiary_name,
      account_number: params.account_number || undefined,
      ifsc: params.ifsc || undefined,
      upi_handle: params.upi_handle || undefined,
      unique_request_number: params.unique_request_number,
      payment_mode: params.payment_mode,
      amount: Number(params.amount.toFixed(2)),
    }),
  });

  const data = (await res.json()) as {
    success?: boolean;
    message?: string;
    data?: {
      transfer_request?: {
        id?: string;
        status?: string;
        unique_transaction_reference?: string;
      };
    };
  };

  if (!data.success) {
    throw new Error(data.message || 'Easebuzz payout failed');
  }

  const tr = data.data?.transfer_request;
  return {
    transferId: tr?.id || params.unique_request_number,
    utr: tr?.unique_transaction_reference || tr?.id || params.unique_request_number,
    status: tr?.status || 'accepted',
  };
}
