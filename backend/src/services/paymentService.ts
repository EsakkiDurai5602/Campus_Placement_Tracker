import { randomUUID } from 'node:crypto';
import type { AuditRepository } from '../repositories/auditRepository.js';
import type { PaymentRepository } from '../repositories/paymentRepository.js';
import {
  AppError,
  BadRequestError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from '../shared/errors.js';
import type {
  AuthContext,
  PaymentOrder,
  PaymentStatus,
  SubscriptionRecord
} from '../types/domain.js';
import type { RazorpayCredentials } from './razorpaySecrets.js';
import { RazorpayService } from './razorpayService.js';
import { getSubscriptionPlanById, SUBSCRIPTION_PLANS, TEST_MODE_NOTICE } from './subscriptionPlans.js';

export type PaymentRepoLike = Pick<
  PaymentRepository,
  'getIdempotentOrder' | 'saveOrder' | 'getOrderById' | 'updateOrderState' | 'claimWebhookEvent'
> &
  Partial<
    Pick<
      PaymentRepository,
      | 'getPaymentByAnyId'
      | 'completePaymentAndActivateSubscription'
      | 'listPaymentsByUser'
      | 'getSubscriptionByUser'
    >
  >;

const TERMINAL_SUCCESS_STATUSES: ReadonlySet<PaymentStatus> = new Set([
  'SUCCESS',
  'PAID',
  'REFUND_PENDING',
  'REFUNDED'
]);

export class PaymentService {
  constructor(
    private readonly getSecrets: () => Promise<RazorpayCredentials>,
    private readonly razorpay: RazorpayService,
    private readonly paymentRepo: PaymentRepoLike,
    private readonly auditRepo: Pick<AuditRepository, 'recordEvent'>
  ) {}

  listPlans() {
    return {
      mode: 'TEST' as const,
      notice: TEST_MODE_NOTICE,
      plans: SUBSCRIPTION_PLANS
    };
  }

  async getCurrentSubscription(userId: string): Promise<SubscriptionRecord | null> {
    if (!this.paymentRepo.getSubscriptionByUser) return null;
    return this.paymentRepo.getSubscriptionByUser(userId);
  }

  private async resolveRazorpayTestSecrets(): Promise<RazorpayCredentials> {
    const secrets = await this.getSecrets();
    if (!secrets.keyId.startsWith('rzp_test_')) {
      throw new AppError('PAYMENT_LIVE_FORBIDDEN', 'Only Razorpay test keys are allowed.', 500);
    }
    return secrets;
  }

  async createOrder(
    actor: AuthContext,
    input: {
      planId?: string | undefined;
      amountPaise?: number | undefined;
      currency: string;
      purpose?: string | undefined;
    },
    idempotencyKey: string | undefined,
    requestId: string
  ) {
    const secrets = await this.resolveRazorpayTestSecrets();

    let amountPaise = input.amountPaise;
    let purpose = input.purpose;
    let planName: string | undefined;
    let durationDays: number | undefined;

    if (input.planId) {
      const plan = getSubscriptionPlanById(input.planId);
      if (!plan) {
        throw new BadRequestError('Unknown subscription plan selected.');
      }
      // Authoritative pricing comes strictly from server plan catalog
      amountPaise = plan.amountPaise;
      purpose = `SUBSCRIPTION_${plan.planId.toUpperCase()}`;
      planName = plan.name;
      durationDays = plan.durationDays;
    }

    if (!amountPaise || !purpose) {
      throw new BadRequestError('Payment amount and purpose are required.');
    }

    if (idempotencyKey) {
      const existing = await this.paymentRepo.getIdempotentOrder(idempotencyKey);
      if (existing) {
        return {
          order: { ...existing, razorpayKeyId: secrets.keyId, mode: 'TEST' as const },
          reused: true
        };
      }
    }

    const rzpOrder = await this.razorpay.createOrder(secrets, {
      amountPaise,
      currency: input.currency,
      receipt: `pt_${requestId.slice(0, 32)}`,
      notes: {
        purpose,
        userId: actor.userId,
        ...(input.planId ? { planId: input.planId } : {})
      }
    });

    const now = new Date().toISOString();
    const transactionId = `TXN-${randomUUID()}`;
    const order: PaymentOrder = {
      orderId: rzpOrder.id,
      transactionId,
      userId: actor.userId,
      amountPaise: rzpOrder.amount,
      currency: rzpOrder.currency,
      purpose,
      ...(input.planId ? { planId: input.planId, planName, durationDays } : {}),
      status: 'CREATED',
      ...(idempotencyKey ? { idempotencyKey } : {}),
      createdAt: now,
      updatedAt: now
    };
    await this.paymentRepo.saveOrder(order);

    await this.auditRepo.recordEvent({
      eventId: randomUUID(),
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'PAYMENT_ORDER_CREATED_TEST',
      entityType: 'PAYMENT',
      entityId: order.orderId,
      timestamp: now,
      requestId,
      outcome: 'SUCCESS',
      diff: {
        transactionId,
        amountPaise: order.amountPaise,
        ...(order.planId ? { planId: order.planId } : {})
      }
    });

    return {
      order: { ...order, razorpayKeyId: secrets.keyId, mode: 'TEST' as const },
      reused: false
    };
  }

  private async activateOrderAndSubscription(
    order: PaymentOrder,
    paymentId: string,
    secrets: RazorpayCredentials
  ): Promise<{ order: PaymentOrder; subscription?: SubscriptionRecord | undefined }> {
    const paymentMethod = order.planId
      ? await this.razorpay.fetchPaymentMethod(secrets, paymentId)
      : undefined;
    const targetStatus: PaymentStatus = order.planId ? 'SUCCESS' : 'PAID';

    let nextSubscription: SubscriptionRecord | undefined;
    if (order.planId && order.durationDays && order.planName) {
      const nowMs = Date.now();
      const existingSub = this.paymentRepo.getSubscriptionByUser
        ? await this.paymentRepo.getSubscriptionByUser(order.userId)
        : null;
      const existingEndMs =
        existingSub && existingSub.status === 'ACTIVE' ? Date.parse(existingSub.expiresAt) : 0;
      const startMs = Math.max(nowMs, Number.isFinite(existingEndMs) ? existingEndMs : 0);
      const activatedAt = new Date(nowMs).toISOString();
      const expiresAt = new Date(startMs + order.durationDays * 86_400_000).toISOString();

      nextSubscription = {
        userId: order.userId,
        planId: order.planId,
        planName: order.planName,
        durationDays: order.durationDays,
        status: 'ACTIVE',
        activatedAt,
        expiresAt,
        lastTransactionId: order.transactionId ?? order.orderId,
        lastOrderId: order.orderId,
        updatedAt: activatedAt
      };
    }

    if (this.paymentRepo.completePaymentAndActivateSubscription) {
      const committed = await this.paymentRepo.completePaymentAndActivateSubscription({
        order,
        status: targetStatus,
        paymentId,
        paymentMethod,
        subscription: nextSubscription
      });
      return { order: committed.order, subscription: committed.subscription };
    }

    const updated = await this.paymentRepo.updateOrderState(order.orderId, targetStatus, {
      paymentId,
      ...(paymentMethod ? { paymentMethod } : {}),
      ...(nextSubscription
        ? { activatedAt: nextSubscription.activatedAt, expiresAt: nextSubscription.expiresAt }
        : {})
    });
    return { order: updated, subscription: nextSubscription };
  }

  async verifyPayment(
    actor: AuthContext,
    input: {
      orderId: string;
      paymentId: string;
      signature: string;
      amountPaise: number;
      currency: string;
    },
    requestId: string
  ) {
    const secrets = await this.resolveRazorpayTestSecrets();
    const order = await this.paymentRepo.getOrderById(input.orderId);
    if (!order) {
      throw new NotFoundError('Payment order not found.');
    }
    if (order.userId !== actor.userId && actor.role !== 'TPO') {
      throw new ForbiddenError();
    }
    if (order.amountPaise !== input.amountPaise || order.currency !== input.currency) {
      throw new BadRequestError('Payment amount or currency mismatch.');
    }

    const isSignatureValid = this.razorpay.verifyCheckoutSignature(
      input.orderId,
      input.paymentId,
      input.signature,
      secrets.keySecret
    );
    if (!isSignatureValid) {
      if (!TERMINAL_SUCCESS_STATUSES.has(order.status)) {
        await this.paymentRepo.updateOrderState(order.orderId, 'FAILED', {
          paymentId: input.paymentId,
          failureReason: 'Invalid signature'
        });
      }
      throw new UnauthorizedError('Payment signature verification failed.');
    }

    // Idempotent duplicate verification: never re-activate or extend subscription twice
    if (TERMINAL_SUCCESS_STATUSES.has(order.status)) {
      const existingSub = await this.getCurrentSubscription(order.userId);
      return { order, subscription: existingSub, alreadyVerified: true };
    }

    const activated = await this.activateOrderAndSubscription(order, input.paymentId, secrets);

    await this.auditRepo.recordEvent({
      eventId: randomUUID(),
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'PAYMENT_VERIFIED_TEST',
      entityType: 'PAYMENT',
      entityId: order.orderId,
      timestamp: new Date().toISOString(),
      requestId,
      outcome: 'SUCCESS',
      diff: {
        amountPaise: order.amountPaise,
        status: activated.order.status,
        ...(activated.subscription ? { planId: activated.subscription.planId } : {})
      }
    });

    return {
      order: activated.order,
      subscription: activated.subscription ?? null,
      alreadyVerified: false
    };
  }

  async recordCancelOrFailure(
    actor: AuthContext,
    input: {
      orderId: string;
      status: 'CANCELLED' | 'FAILED' | 'PENDING';
      reason?: string | undefined;
      paymentId?: string | undefined;
    },
    requestId: string
  ): Promise<PaymentOrder> {
    const order = await this.paymentRepo.getOrderById(input.orderId);
    if (!order) {
      throw new NotFoundError('Payment order not found.');
    }
    if (order.userId !== actor.userId && actor.role !== 'TPO') {
      throw new ForbiddenError();
    }
    // Never downgrade a verified/paid/refunded order or overwrite a failed attempt with cancelled
    if (TERMINAL_SUCCESS_STATUSES.has(order.status)) {
      return order;
    }
    if (order.status === 'FAILED' && input.status === 'CANCELLED') {
      return order;
    }

    const updated = await this.paymentRepo.updateOrderState(order.orderId, input.status, {
      ...(input.paymentId ? { paymentId: input.paymentId } : {}),
      failureReason:
        input.reason ??
        (input.status === 'CANCELLED'
          ? 'Checkout closed or cancelled by user.'
          : 'Razorpay test payment did not complete.')
    });

    await this.auditRepo.recordEvent({
      eventId: randomUUID(),
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: `PAYMENT_${input.status}_TEST`,
      entityType: 'PAYMENT',
      entityId: order.orderId,
      timestamp: new Date().toISOString(),
      requestId,
      outcome: 'SUCCESS',
      diff: { status: input.status }
    });

    return updated;
  }

  async listHistory(
    actor: AuthContext,
    options: {
      status?: PaymentStatus | undefined;
      limit: number;
      exclusiveStartKey?: Record<string, unknown> | undefined;
    }
  ) {
    if (!this.paymentRepo.listPaymentsByUser) {
      return { items: [] as PaymentOrder[] };
    }
    return this.paymentRepo.listPaymentsByUser(actor.userId, options);
  }

  async getPaymentDetail(actor: AuthContext, paymentOrOrderId: string): Promise<PaymentOrder> {
    const record = this.paymentRepo.getPaymentByAnyId
      ? await this.paymentRepo.getPaymentByAnyId(paymentOrOrderId)
      : await this.paymentRepo.getOrderById(paymentOrOrderId);
    if (!record) {
      throw new NotFoundError('Payment transaction not found.');
    }
    if (record.userId !== actor.userId && actor.role !== 'TPO') {
      throw new ForbiddenError('You may only view your own payment transactions.');
    }
    return record;
  }

  async refundPayment(
    actor: AuthContext,
    input: { orderId: string; reason?: string | undefined },
    requestId: string
  ): Promise<PaymentOrder> {
    const secrets = await this.resolveRazorpayTestSecrets();
    const order = await this.paymentRepo.getOrderById(input.orderId);
    if (!order) {
      throw new NotFoundError('Payment order not found.');
    }
    if (order.userId !== actor.userId && actor.role !== 'TPO') {
      throw new ForbiddenError();
    }
    if (!order.paymentId || (order.status !== 'PAID' && order.status !== 'SUCCESS')) {
      throw new BadRequestError('Only paid/successful orders with a paymentId can be refunded.');
    }

    const rzpRefund = await this.razorpay.refundPayment(secrets, {
      paymentId: order.paymentId,
      amountPaise: order.amountPaise,
      reason: input.reason ?? 'Assessment test refund'
    });
    const finalStatus: PaymentStatus =
      rzpRefund.status === 'processed' ? 'REFUNDED' : 'REFUND_PENDING';
    const updated = await this.paymentRepo.updateOrderState(order.orderId, finalStatus, {
      refundId: rzpRefund.id
    });

    await this.auditRepo.recordEvent({
      eventId: randomUUID(),
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: 'PAYMENT_REFUND_TEST',
      entityType: 'PAYMENT',
      entityId: order.orderId,
      timestamp: new Date().toISOString(),
      requestId,
      outcome: 'SUCCESS',
      diff: { refundId: rzpRefund.id, status: finalStatus }
    });

    return updated;
  }

  async handleWebhook(rawBody: string, signature: string | undefined, eventIdHeader: string | undefined) {
    const secrets = await this.getSecrets();
    if (!signature || !rawBody) {
      throw new UnauthorizedError('Missing Razorpay webhook signature or body.');
    }
    if (!this.razorpay.verifyWebhookSignature(rawBody, signature, secrets.webhookSecret)) {
      throw new UnauthorizedError('Invalid webhook signature.');
    }

    const eventId = eventIdHeader ?? randomUUID();
    const claimed = await this.paymentRepo.claimWebhookEvent(eventId);
    if (!claimed) {
      return { processed: true, duplicate: true };
    }

    const payload = JSON.parse(rawBody) as {
      event?: string;
      payload?: { payment?: { entity?: { id?: string; order_id?: string; method?: string } } };
    };
    const orderId = payload.payload?.payment?.entity?.order_id;
    const paymentId = payload.payload?.payment?.entity?.id;
    if (orderId) {
      const order = await this.paymentRepo.getOrderById(orderId);
      if (order) {
        if (payload.event === 'payment.captured' && paymentId) {
          if (!TERMINAL_SUCCESS_STATUSES.has(order.status)) {
            await this.activateOrderAndSubscription(order, paymentId, secrets);
          }
        } else if (payload.event === 'payment.failed') {
          if (!TERMINAL_SUCCESS_STATUSES.has(order.status)) {
            await this.paymentRepo.updateOrderState(orderId, 'FAILED', {
              ...(paymentId ? { paymentId } : {}),
              failureReason: 'Webhook payment.failed'
            });
          }
        }
      }
    }

    return { processed: true, duplicate: false };
  }
}
