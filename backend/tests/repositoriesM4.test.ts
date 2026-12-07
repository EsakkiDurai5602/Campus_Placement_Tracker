import { describe, expect, it, vi } from 'vitest';
import { GetCommand, PutCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import { DocumentRepository } from '../src/repositories/documentRepository.js';
import { PaymentRepository } from '../src/repositories/paymentRepository.js';
import { loadRazorpayTestCredentials } from '../src/services/razorpaySecrets.js';
import { AppError, NotFoundError } from '../src/shared/errors.js';

describe('Milestone 4 Repositories & Secrets Loader', () => {
  it('DocumentRepository saves, fetches, and marks documents READY', async () => {
    const docClient = { send: vi.fn() };
    docClient.send
      .mockResolvedValueOnce({})
      .mockResolvedValueOnce({ Item: { documentId: 'd1', status: 'PENDING_UPLOAD' } })
      .mockResolvedValueOnce({ Attributes: { documentId: 'd1', status: 'READY', sizeBytes: 1024 } })
      .mockResolvedValueOnce({ Attributes: undefined });

    const repo = new DocumentRepository(docClient as never, 'tbl');
    const saved = await repo.saveDocument({
      documentId: 'd1',
      ownerUserId: 'u1',
      purpose: 'RESUME',
      s3Key: 'dev/users/u1/d1/cv.pdf',
      filename: 'cv.pdf',
      contentType: 'application/pdf',
      sizeBytes: 1024,
      status: 'PENDING_UPLOAD',
      createdAt: '2026-12-05T00:00:00Z'
    });
    expect(saved.documentId).toBe('d1');
    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(PutCommand);

    expect((await repo.getDocumentById('d1'))?.status).toBe('PENDING_UPLOAD');
    expect(docClient.send.mock.calls[1]?.[0]).toBeInstanceOf(GetCommand);

    const completed = await repo.markDocumentCompleted('d1', 1024, 'application/pdf', 'a'.repeat(64));
    expect(completed.status).toBe('READY');
    expect(docClient.send.mock.calls[2]?.[0]).toBeInstanceOf(UpdateCommand);

    await expect(repo.markDocumentCompleted('missing', 100, 'application/pdf')).rejects.toThrow(
      NotFoundError
    );
  });

  it('PaymentRepository persists idempotent orders, updates state, and claims webhook events', async () => {
    const docClient = { send: vi.fn() };
    docClient.send
      .mockResolvedValueOnce({}) // saveOrder
      .mockResolvedValueOnce({ Item: { orderId: 'ord-1' } }) // getIdempotentOrder -> GetCommand idem
      .mockResolvedValueOnce({ Item: { orderId: 'ord-1', status: 'CREATED' } }) // getOrderById
      .mockResolvedValueOnce({ Item: { orderId: 'ord-1', userId: 'u1', status: 'CREATED' } }) // updateOrderState -> getOrderById
      .mockResolvedValueOnce({ Attributes: { orderId: 'ord-1', status: 'PAID', paymentId: 'pay-1' } }) // update
      .mockResolvedValueOnce({}) // claimWebhookEvent #1
      .mockRejectedValueOnce(Object.assign(new Error('dup'), { name: 'ConditionalCheckFailedException' })); // dup webhook

    const repo = new PaymentRepository(docClient as never, 'tbl');
    await repo.saveOrder({
      orderId: 'ord-1',
      userId: 'u1',
      amountPaise: 10000,
      currency: 'INR',
      purpose: 'DEMO',
      status: 'CREATED',
      idempotencyKey: 'idem-1',
      createdAt: '2026-12-05T00:00:00Z',
      updatedAt: '2026-12-05T00:00:00Z'
    });
    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(TransactWriteCommand);

    const idem = await repo.getIdempotentOrder('idem-1');
    expect(idem?.orderId).toBe('ord-1');

    const paid = await repo.updateOrderState('ord-1', 'PAID', {
      paymentId: 'pay-1',
      refundId: 'rf-1',
      failureReason: 'none'
    });
    expect(paid.status).toBe('PAID');

    expect(await repo.claimWebhookEvent('evt-1')).toBe(true);
    expect(await repo.claimWebhookEvent('evt-1')).toBe(false);
  });

  it('loadRazorpayTestCredentials fails honestly when ARN missing and validates rzp_test_ prefix', async () => {
    await expect(loadRazorpayTestCredentials('ap-south-1', '')).rejects.toThrow(AppError);

    const smClient = {
      send: vi.fn().mockResolvedValueOnce({
        SecretString: JSON.stringify({
          keyId: 'rzp_test_12345',
          keySecret: 'secret_12345678',
          webhookSecret: 'whsec_12345678'
        })
      })
    };
    const creds = await loadRazorpayTestCredentials('ap-south-1', 'arn:aws:secretsmanager:test', smClient as never);
    expect(creds.keyId).toBe('rzp_test_12345');
  });

  it('PaymentRepository atomically completes payment + activates subscription and queries user history', async () => {
    const docClient = { send: vi.fn() };
    docClient.send
      .mockResolvedValueOnce({}) // completePaymentAndActivateSubscription TransactWriteCommand
      .mockResolvedValueOnce({
        Item: { orderId: 'ord-sub-1', transactionId: 'TXN-1', userId: 'u1', status: 'SUCCESS' }
      }) // getOrderById refresh
      .mockResolvedValueOnce({
        Items: [{ orderId: 'ord-sub-1', transactionId: 'TXN-1', userId: 'u1', status: 'SUCCESS' }]
      }) // listPaymentsByUser
      .mockResolvedValueOnce({
        Item: {
          userId: 'u1',
          planId: 'starter_monthly',
          planName: 'Placement Pro Monthly',
          durationDays: 30,
          status: 'ACTIVE',
          activatedAt: '2026-12-07T00:00:00Z',
          expiresAt: '2099-01-01T00:00:00Z',
          lastTransactionId: 'TXN-1',
          lastOrderId: 'ord-sub-1',
          updatedAt: '2026-12-07T00:00:00Z'
        }
      }); // getSubscriptionByUser

    const repo = new PaymentRepository(docClient as never, 'tbl');
    const committed = await repo.completePaymentAndActivateSubscription({
      order: {
        orderId: 'ord-sub-1',
        transactionId: 'TXN-1',
        userId: 'u1',
        amountPaise: 19900,
        currency: 'INR',
        purpose: 'SUBSCRIPTION_STARTER_MONTHLY',
        planId: 'starter_monthly',
        planName: 'Placement Pro Monthly',
        durationDays: 30,
        status: 'CREATED',
        createdAt: '2026-12-07T00:00:00Z',
        updatedAt: '2026-12-07T00:00:00Z'
      },
      status: 'SUCCESS',
      paymentId: 'pay_sub_1',
      paymentMethod: 'UPI',
      subscription: {
        userId: 'u1',
        planId: 'starter_monthly',
        planName: 'Placement Pro Monthly',
        durationDays: 30,
        status: 'ACTIVE',
        activatedAt: '2026-12-07T00:00:00Z',
        expiresAt: '2099-01-01T00:00:00Z',
        lastTransactionId: 'TXN-1',
        lastOrderId: 'ord-sub-1',
        updatedAt: '2026-12-07T00:00:00Z'
      }
    });

    expect(docClient.send.mock.calls[0]?.[0]).toBeInstanceOf(TransactWriteCommand);
    expect(committed.alreadyProcessed).toBe(false);
    expect(committed.order.status).toBe('SUCCESS');

    const history = await repo.listPaymentsByUser('u1', { limit: 10, status: 'SUCCESS' });
    expect(history.items).toHaveLength(1);

    const sub = await repo.getSubscriptionByUser('u1');
    expect(sub?.status).toBe('ACTIVE');
    expect(sub?.planId).toBe('starter_monthly');
  });
});
