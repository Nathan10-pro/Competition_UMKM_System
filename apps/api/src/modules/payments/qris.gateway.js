import { createHash, timingSafeEqual } from 'node:crypto';
import { nanoid } from 'nanoid';

export const QRIS_DEFAULT_EXPIRY_MINUTES = 5;
export const QRIS_DEFAULT_EXPIRY_MS = QRIS_DEFAULT_EXPIRY_MINUTES * 60 * 1000;

function getMidtransConfig() {
  const serverKey = (process.env.MIDTRANS_SERVER_KEY || '').trim();
  const isProduction = process.env.MIDTRANS_IS_PRODUCTION === 'true';
  return {
    enabled: Boolean(serverKey),
    serverKey,
    baseUrl: isProduction ? 'https://api.midtrans.com' : 'https://api.sandbox.midtrans.com',
  };
}

function crc16Ccitt(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let b = 0; b < 8; b++) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(tag, value) {
  const str = String(value ?? '');
  const len = String(str.length).padStart(2, '0');
  return `${tag}${len}${str}`;
}

export function buildSimulatedEmvQris({ gatewayOrderId, amount, merchantName = 'KARYALOKA UMKM' }) {
  const cleanMerchant = String(merchantName)
    .replace(/[^a-zA-Z0-9 .-]/g, '')
    .toUpperCase()
    .slice(0, 25) || 'KARYALOKA UMKM';
  const payloadWithoutCrc =
    tlv('00', '01') +
    tlv('01', '12') +
    tlv('26', tlv('00', 'ID.CO.KARYALOKA.WWW') + tlv('01', gatewayOrderId.slice(0, 24))) +
    tlv('52', '5999') +
    tlv('53', '360') +
    tlv('54', String(Math.round(Number(amount || 0)))) +
    tlv('58', 'ID') +
    tlv('59', cleanMerchant) +
    tlv('60', 'INDONESIA') +
    tlv('62', tlv('01', gatewayOrderId.slice(0, 24))) +
    '6304';

  return payloadWithoutCrc + crc16Ccitt(payloadWithoutCrc);
}

function mapMidtransStatus({ transactionStatus, fraudStatus, expiresAtMs, nowMs = Date.now() }) {
  const status = String(transactionStatus || '').toLowerCase();
  const fraud = String(fraudStatus || '').toLowerCase();

  if (status === 'settlement') {
    return 'PAID';
  }
  if (status === 'capture') {
    return fraud === 'challenge' ? 'VERIFYING' : 'PAID';
  }
  if (status === 'pending') {
    if (Number.isFinite(expiresAtMs) && nowMs >= expiresAtMs) {
      return 'EXPIRED';
    }
    return 'PENDING';
  }
  if (status === 'expire') {
    return 'EXPIRED';
  }
  if (status === 'cancel') {
    return 'CANCELLED';
  }
  if (status === 'deny' || status === 'failure') {
    return 'FAILED';
  }
  return 'VERIFYING';
}

export function verifyMidtransSignature(payload = {}) {
  const { serverKey, enabled } = getMidtransConfig();
  if (!enabled) {
    const webhookSecret = (process.env.PAYMENT_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) return true;
    const provided = String(payload.signature_key || '');
    const expected = createHash('sha512')
      .update(`${payload.order_id || ''}${payload.status_code || ''}${payload.gross_amount || ''}${webhookSecret}`)
      .digest('hex');
    const a = Buffer.from(provided);
    const b = Buffer.from(expected);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  const provided = String(payload.signature_key || '').toLowerCase();
  const raw = `${payload.order_id || ''}${payload.status_code || ''}${payload.gross_amount || ''}${serverKey}`;
  const expected = createHash('sha512').update(raw).digest('hex').toLowerCase();
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

const defaultGateway = {
  async createDynamicQris({
    gatewayOrderId,
    amount,
    merchantName = 'KaryaLoka UMKM',
    expiryMinutes = QRIS_DEFAULT_EXPIRY_MINUTES,
    nowMs = Date.now(),
  }) {
    const config = getMidtransConfig();
    const attemptId = `QR-${nanoid(10).toUpperCase()}`;
    const createdAt = new Date(nowMs).toISOString();
    const durationSeconds = expiryMinutes * 60;
    const expiresAt = new Date(nowMs + durationSeconds * 1000).toISOString();

    if (!config.enabled) {
      return {
        attemptId,
        gatewayOrderId,
        gatewayTransactionId: `SIM-${nanoid(10).toUpperCase()}`,
        provider: 'simulator',
        qrString: buildSimulatedEmvQris({ gatewayOrderId, amount, merchantName }),
        qrImageUrl: null,
        amount: Math.round(Number(amount || 0)),
        createdAt,
        expiresAt,
        durationSeconds,
        simulatedState: 'PENDING',
      };
    }

    const authHeader = `Basic ${Buffer.from(`${config.serverKey}:`).toString('base64')}`;
    const response = await fetch(`${config.baseUrl}/v2/charge`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: authHeader,
      },
      body: JSON.stringify({
        payment_type: 'qris',
        transaction_details: {
          order_id: gatewayOrderId,
          gross_amount: Math.round(Number(amount || 0)),
        },
        qris: { acquirer: 'gopay' },
        custom_expiry: {
          expiry_duration: expiryMinutes,
          unit: 'minute',
        },
      }),
    });

    const body = await response.json().catch(() => ({}));
    if (!response.ok || (body.status_code && !String(body.status_code).startsWith('2'))) {
      const err = new Error(body.status_message || `Midtrans QRIS gagal dibuat (${response.status})`);
      err.status = 502;
      throw err;
    }

    const qrAction = Array.isArray(body.actions)
      ? body.actions.find((a) => a.name === 'generate-qr-code')
      : null;

    const parsedExpiry = body.expiry_time ? Date.parse(body.expiry_time.replace(' ', 'T') + '+07:00') : NaN;

    return {
      attemptId,
      gatewayOrderId,
      gatewayTransactionId: body.transaction_id || attemptId,
      provider: 'midtrans',
      qrString: body.qr_string || buildSimulatedEmvQris({ gatewayOrderId, amount, merchantName }),
      qrImageUrl: qrAction?.url || null,
      amount: Math.round(Number(amount || 0)),
      createdAt,
      expiresAt: Number.isFinite(parsedExpiry) ? new Date(parsedExpiry).toISOString() : expiresAt,
      durationSeconds,
    };
  },

  async checkGatewayStatus({ gatewayOrderId, qris, nowMs = Date.now() }) {
    const expiresAtMs = qris?.expiresAt ? Date.parse(qris.expiresAt) : NaN;
    const config = getMidtransConfig();

    if (!config.enabled || qris?.provider === 'simulator') {
      const simState = qris?.simulatedState || 'PENDING';
      if (simState === 'PAID') {
        return {
          status: 'PAID',
          rawStatus: 'settlement',
          paidAt: qris?.simulatedPaidAt || new Date(nowMs).toISOString(),
        };
      }
      if (simState === 'VERIFYING') {
        return { status: 'VERIFYING', rawStatus: 'gateway_processing' };
      }
      if (simState === 'FAILED') {
        return { status: 'FAILED', rawStatus: 'deny' };
      }
      if (simState === 'CANCELLED') {
        return { status: 'CANCELLED', rawStatus: 'cancel' };
      }
      if (Number.isFinite(expiresAtMs) && nowMs >= expiresAtMs) {
        return { status: 'EXPIRED', rawStatus: 'expire' };
      }
      return { status: 'PENDING', rawStatus: 'pending' };
    }

    try {
      const authHeader = `Basic ${Buffer.from(`${config.serverKey}:`).toString('base64')}`;
      const response = await fetch(
        `${config.baseUrl}/v2/${encodeURIComponent(gatewayOrderId)}/status`,
        {
          headers: {
            Accept: 'application/json',
            Authorization: authHeader,
          },
        }
      );

      if (response.status >= 500) {
        return { status: 'VERIFYING', rawStatus: `http_${response.status}` };
      }

      const body = await response.json().catch(() => ({}));
      if (String(body.status_code) === '404') {
        return {
          status: Number.isFinite(expiresAtMs) && nowMs >= expiresAtMs ? 'EXPIRED' : 'PENDING',
          rawStatus: 'not_found',
        };
      }

      const mapped = mapMidtransStatus({
        transactionStatus: body.transaction_status,
        fraudStatus: body.fraud_status,
        expiresAtMs,
        nowMs,
      });

      return {
        status: mapped,
        rawStatus: body.transaction_status || 'unknown',
        paidAt: body.settlement_time
          ? new Date(body.settlement_time.replace(' ', 'T') + '+07:00').toISOString()
          : new Date(nowMs).toISOString(),
      };
    } catch {
      // Jangan simpulkan gagal bila koneksi ke gateway sedang bermasalah
      return { status: 'VERIFYING', rawStatus: 'network_uncertain' };
    }
  },

  parseWebhookPayload(payload = {}) {
    if (!verifyMidtransSignature(payload)) {
      const err = new Error('Signature webhook pembayaran tidak valid');
      err.status = 401;
      throw err;
    }

    const gatewayOrderId = String(payload.order_id || payload.gatewayOrderId || '').trim();
    if (!gatewayOrderId) {
      const err = new Error('order_id wajib ada pada webhook');
      err.status = 400;
      throw err;
    }

    const status = mapMidtransStatus({
      transactionStatus: payload.transaction_status || payload.status,
      fraudStatus: payload.fraud_status,
      expiresAtMs: NaN,
    });

    return {
      gatewayOrderId,
      gatewayTransactionId: payload.transaction_id || null,
      status,
      rawStatus: payload.transaction_status || payload.status || 'unknown',
      grossAmount: payload.gross_amount ? Math.round(Number(payload.gross_amount)) : null,
    };
  },
};

let activeGateway = defaultGateway;

export function getQrisGateway() {
  return activeGateway;
}

export function setQrisGatewayForTests(customGateway) {
  activeGateway = customGateway || defaultGateway;
}
