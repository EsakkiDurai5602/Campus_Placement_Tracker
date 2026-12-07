import { createHmac, timingSafeEqual } from 'node:crypto';
import { AppError } from '../shared/errors.js';
import type { RazorpayCredentials } from './razorpaySecrets.js';

export function constantTimeHexEqual(aHex: string, bHex: string): boolean {
  const a = Buffer.from(aHex.toLowerCase(), 'utf8');
  const b = Buffer.from(bHex.toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Encapsulates Razorpay Test-Mode REST API calls and HMAC-SHA256 verification.
 * Never exposes `keySecret` or `webhookSecret` outside backend memory.
 */
export class RazorpayService {
  constructor(private readonly fetchImpl: typeof fetch) {}

  verifyCheckoutSignature(
    orderId: string,
    paymentId: string,
    providedSignature: string,
    keySecret: string
  ): boolean {
    const expected = createHmac('sha256', keySecret)
      .update(`${orderId}|${paymentId}`)
      .digest('hex');
    return constantTimeHexEqual(providedSignature, expected);
  }

  verifyWebhookSignature(rawBody: string, providedSignature: string, webhookSecret: string): boolean {
    const expected = createHmac('sha256', webhookSecret).update(rawBody).digest('hex');
    return constantTimeHexEqual(providedSignature, expected);
  }

  private buildBasicAuth(creds: RazorpayCredentials): string {
    return `Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}`;
  }

  async createOrder(
    creds: RazorpayCredentials,
    params: {
      amountPaise: number;
      currency: string;
      receipt: string;
      notes: Record<string, string>;
    }
  ): Promise<{ id: string; amount: number; currency: string }> {
    const res = await this.fetchImpl('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: this.buildBasicAuth(creds),
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: params.amountPaise,
        currency: params.currency,
        receipt: params.receipt,
        notes: params.notes
      })
    });
    if (!res.ok) {
      throw new AppError('PAYMENT_PROVIDER_ERROR', 'Razorpay test order creation failed.', 502);
    }
    return (await res.json()) as { id: string; amount: number; currency: string };
  }

  async fetchPaymentMethod(creds: RazorpayCredentials, paymentId: string): Promise<string | undefined> {
    try {
      const res = await this.fetchImpl(
        `https://api.razorpay.com/v1/payments/${encodeURIComponent(paymentId)}`,
        {
          method: 'GET',
          headers: { Authorization: this.buildBasicAuth(creds) }
        }
      );
      if (!res.ok) return undefined;
      const payload = (await res.json()) as { method?: string };
      return typeof payload.method === 'string' && payload.method.trim()
        ? payload.method.trim().toUpperCase()
        : undefined;
    } catch {
      return undefined;
    }
  }

  async refundPayment(
    creds: RazorpayCredentials,
    params: { paymentId: string; amountPaise: number; reason: string }
  ): Promise<{ id: string; status?: string }> {
    const res = await this.fetchImpl(
      `https://api.razorpay.com/v1/payments/${encodeURIComponent(params.paymentId)}/refund`,
      {
        method: 'POST',
        headers: {
          Authorization: this.buildBasicAuth(creds),
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          amount: params.amountPaise,
          notes: { reason: params.reason }
        })
      }
    );
    if (!res.ok) {
      throw new AppError('PAYMENT_PROVIDER_ERROR', 'Razorpay test refund failed.', 502);
    }
    return (await res.json()) as { id: string; status?: string };
  }
}
