import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { OfflineBanner } from '../../src/components/OfflineBanner';
import { RazorpayCheckoutModal } from '../../src/features/payments/RazorpayCheckoutModal';
import { formatInr } from '../../src/features/payments/checkoutHtml';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import type {
  PaymentOrder,
  SubscriptionPlan,
  SubscriptionRecord
} from '../../src/types/domain';

const STATUS_FILTERS = [
  'ALL',
  'SUCCESS',
  'FAILED',
  'CANCELLED',
  'PENDING',
  'CREATED',
  'REFUND_PENDING',
  'REFUNDED'
] as const;

function statusColors(status: string): { bg: string; text: string } {
  if (status === 'SUCCESS' || status === 'PAID' || status === 'ACTIVE') {
    return { bg: '#dcfce7', text: '#15803d' };
  }
  if (status === 'FAILED' || status === 'EXPIRED') {
    return { bg: '#ffe4e6', text: '#be123c' };
  }
  if (status === 'CANCELLED') {
    return { bg: '#e2e8f0', text: '#334155' };
  }
  if (status === 'REFUNDED' || status === 'REFUND_PENDING') {
    return { bg: '#dbeafe', text: '#1d4ed8' };
  }
  return { bg: '#fef3c7', text: '#92400e' };
}

type OutcomeBanner =
  | { type: 'SUCCESS'; title: string; message: string; order: PaymentOrder }
  | { type: 'FAILED'; title: string; message: string; order?: PaymentOrder }
  | { type: 'CANCELLED'; title: string; message: string; order?: PaymentOrder };

export default function MobilePaymentsScreen() {
  const { user, idToken, isOnline } = useMobileAuth();
  const router = useRouter();

  const [plans, setPlans] = useState<SubscriptionPlan[]>([]);
  const [notice, setNotice] = useState(
    'Test Mode: No real money will be deducted. This payment is only for testing the application.'
  );
  const [currentSub, setCurrentSub] = useState<SubscriptionRecord | null>(null);
  const [history, setHistory] = useState<PaymentOrder[]>([]);
  const [nextCursor, setNextCursor] = useState<string | undefined>(undefined);
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [confirmPlan, setConfirmPlan] = useState<SubscriptionPlan | null>(null);
  const [checkoutOrder, setCheckoutOrder] = useState<PaymentOrder | null>(null);
  const [checkoutPlan, setCheckoutPlan] = useState<SubscriptionPlan | null>(null);
  const [checkoutVisible, setCheckoutVisible] = useState(false);

  const [latestOrder, setLatestOrder] = useState<PaymentOrder | null>(null);
  const [outcome, setOutcome] = useState<OutcomeBanner | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadAll = useCallback(async () => {
    if (!idToken || !isOnline) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: '10' });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);

      const [plansRes, subRes, historyRes] = await Promise.all([
        mobileApiRequest<{ mode: 'TEST'; notice: string; plans: SubscriptionPlan[] }>(
          '/subscriptions/plans',
          { token: idToken }
        ),
        mobileApiRequest<SubscriptionRecord | null>('/subscriptions/current', { token: idToken }),
        mobileApiRequest<PaymentOrder[]>(`/payments/history?${params.toString()}`, {
          token: idToken
        })
      ]);

      setPlans(plansRes.data.plans);
      if (plansRes.data.notice) setNotice(plansRes.data.notice);
      setCurrentSub(subRes.data);
      setHistory(historyRes.data);
      setNextCursor(historyRes.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load payment details.');
    } finally {
      setLoading(false);
    }
  }, [idToken, isOnline, statusFilter]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const loadMoreHistory = async () => {
    if (!idToken || !isOnline || !nextCursor || loading) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '10', cursor: nextCursor });
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const res = await mobileApiRequest<PaymentOrder[]>(`/payments/history?${params.toString()}`, {
        token: idToken
      });
      setHistory((prev) => [...prev, ...res.data]);
      setNextCursor(res.meta.nextCursor);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to load more history.');
    } finally {
      setLoading(false);
    }
  };

  const startRazorpayCheckout = async (plan: SubscriptionPlan) => {
    if (!idToken) return;
    if (!isOnline) {
      setError('Internet connection is required to initiate a Razorpay test payment.');
      return;
    }
    setError(null);
    setOutcome(null);
    setBusy(true);
    try {
      const res = await mobileApiRequest<PaymentOrder>('/payments/create-order', {
        method: 'POST',
        token: idToken,
        headers: { 'Idempotency-Key': `mob-sub-${plan.planId}-${Date.now()}` },
        body: { planId: plan.planId, currency: 'INR' }
      });
      setLatestOrder(res.data);
      setConfirmPlan(null);
      setCheckoutPlan(plan);
      setCheckoutOrder(res.data);
      setCheckoutVisible(true);
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Failed to create Razorpay order.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckoutSuccess = async (payload: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => {
    setCheckoutVisible(false);
    if (!idToken || !checkoutOrder) return;
    setBusy(true);
    setError(null);
    try {
      const verified = await mobileApiRequest<PaymentOrder>('/payments/verify', {
        method: 'POST',
        token: idToken,
        body: {
          orderId: payload.razorpay_order_id,
          paymentId: payload.razorpay_payment_id,
          signature: payload.razorpay_signature,
          amountPaise: checkoutOrder.amountPaise,
          currency: checkoutOrder.currency
        }
      });
      setLatestOrder(verified.data);
      setOutcome({
        type: 'SUCCESS',
        title: 'Payment Successful',
        message: 'Your subscription has been activated successfully.',
        order: verified.data
      });
      await loadAll();
    } catch (err) {
      const msg = err instanceof MobileApiError ? err.message : 'Signature verification failed.';
      setOutcome({
        type: 'FAILED',
        title: 'Payment Failed',
        message:
          'Your payment could not be completed. No subscription has been activated. You can try again.'
      });
      setError(msg);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleCheckoutFailed = async (payload: { reason: string; paymentId?: string }) => {
    setCheckoutVisible(false);
    if (!idToken || !checkoutOrder) return;
    setBusy(true);
    try {
      const failed = await mobileApiRequest<PaymentOrder>('/payments/cancel', {
        method: 'POST',
        token: idToken,
        body: {
          orderId: checkoutOrder.orderId,
          status: 'FAILED',
          reason: payload.reason,
          ...(payload.paymentId ? { paymentId: payload.paymentId } : {})
        }
      });
      setLatestOrder(failed.data);
    } catch {
      // Best-effort log update
    } finally {
      setOutcome({
        type: 'FAILED',
        title: 'Payment Failed',
        message:
          'Your payment could not be completed. No subscription has been activated. You can try again.'
      });
      setError(payload.reason);
      await loadAll();
      setBusy(false);
    }
  };

  const handleCheckoutCancelled = async (reason: string) => {
    setCheckoutVisible(false);
    if (!idToken || !checkoutOrder) return;
    setBusy(true);
    try {
      const cancelled = await mobileApiRequest<PaymentOrder>('/payments/cancel', {
        method: 'POST',
        token: idToken,
        body: {
          orderId: checkoutOrder.orderId,
          status: 'CANCELLED',
          reason
        }
      });
      setLatestOrder(cancelled.data);
      setOutcome({
        type: 'CANCELLED',
        title: 'Payment Cancelled',
        message: 'Your payment was cancelled. You can retry whenever you are ready.',
        order: cancelled.data
      });
      await loadAll();
    } catch {
      // Best-effort cancel sync
    } finally {
      setBusy(false);
    }
  };

  const simulateSignatureTamperTest = async (plan: SubscriptionPlan) => {
    if (!idToken || !isOnline) return;
    setConfirmPlan(null);
    setError(null);
    setOutcome(null);
    setBusy(true);
    try {
      const created = await mobileApiRequest<PaymentOrder>('/payments/create-order', {
        method: 'POST',
        token: idToken,
        headers: { 'Idempotency-Key': `mob-tamper-${Date.now()}` },
        body: { planId: plan.planId, currency: 'INR' }
      });
      setLatestOrder(created.data);
      await mobileApiRequest('/payments/verify', {
        method: 'POST',
        token: idToken,
        body: {
          orderId: created.data.orderId,
          paymentId: 'pay_test_tampered',
          signature: '00000000000000000000000000000000',
          amountPaise: created.data.amountPaise,
          currency: 'INR'
        }
      });
    } catch (err) {
      const msg = err instanceof MobileApiError ? err.message : 'Signature rejected.';
      setOutcome({
        type: 'FAILED',
        title: 'Payment Failed',
        message:
          'Backend rejected tampered signature. No subscription has been activated. You can try again.'
      });
      setError(`Security test passed (401): ${msg}`);
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleRefundLatest = async (orderId: string) => {
    if (!idToken || !isOnline) return;
    setBusy(true);
    setError(null);
    try {
      const refunded = await mobileApiRequest<PaymentOrder>('/payments/refunds', {
        method: 'POST',
        token: idToken,
        body: { orderId, reason: 'Mobile app test refund' }
      });
      setLatestOrder(refunded.data);
      await loadAll();
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Unable to process test refund.');
    } finally {
      setBusy(false);
    }
  };

  if (user?.role === 'RECRUITER') {
    return (
      <View style={styles.container}>
        <View style={styles.card}>
          <Text style={styles.sectionTitle}>Student Subscriptions Only</Text>
          <Text style={styles.muted}>
            Placement preparation subscriptions and Razorpay test payments apply to student accounts.
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={loading} onRefresh={loadAll} tintColor="#4f46e5" />
        }
      >
        <OfflineBanner />

        <View style={styles.noticeBox}>
          <Ionicons name="warning-outline" size={18} color="#92400e" />
          <View style={styles.flex}>
            <Text style={styles.noticeHeading}>RAZORPAY TEST MODE ACTIVE</Text>
            <Text style={styles.noticeBody}>{notice}</Text>
          </View>
        </View>

        {error && (
          <View style={styles.errorBox}>
            <Ionicons name="alert-circle" size={18} color="#be123c" />
            <Text style={styles.errorText}>{error}</Text>
          </View>
        )}

        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={styles.rowGap}>
              <View style={styles.subIcon}>
                <Ionicons name="ribbon-outline" size={20} color="#4f46e5" />
              </View>
              <View style={styles.flex}>
                <Text style={styles.overline}>CURRENT SUBSCRIPTION</Text>
                {currentSub ? (
                  <>
                    <Text style={styles.subTitle}>{currentSub.planName}</Text>
                    <Text style={styles.meta}>
                      Expires {new Date(currentSub.expiresAt).toLocaleDateString()}
                    </Text>
                  </>
                ) : (
                  <>
                    <Text style={styles.subTitle}>Free Student Plan</Text>
                    <Text style={styles.meta}>No paid subscription active</Text>
                  </>
                )}
              </View>
            </View>
            {currentSub && (
              <View
                style={[
                  styles.pill,
                  { backgroundColor: statusColors(currentSub.status).bg }
                ]}
              >
                <Text style={[styles.pillText, { color: statusColors(currentSub.status).text }]}>
                  {currentSub.status}
                </Text>
              </View>
            )}
          </View>

          {latestOrder && (latestOrder.status === 'SUCCESS' || latestOrder.status === 'PAID') && (
            <Pressable
              style={styles.refundBtn}
              onPress={() => void handleRefundLatest(latestOrder.orderId)}
              disabled={busy}
            >
              <Ionicons name="refresh-outline" size={15} color="#be123c" />
              <Text style={styles.refundBtnText}>Refund Latest Payment</Text>
            </Pressable>
          )}
        </View>

        {outcome && (
          <View
            style={[
              styles.card,
              outcome.type === 'SUCCESS'
                ? styles.outcomeSuccess
                : outcome.type === 'FAILED'
                ? styles.outcomeFailed
                : styles.outcomeCancelled
            ]}
          >
            <View style={styles.rowBetween}>
              <Text style={styles.outcomeTitle}>{outcome.title}</Text>
              <Pressable onPress={() => setOutcome(null)}>
                <Ionicons name="close" size={18} color="#475569" />
              </Pressable>
            </View>
            <Text style={styles.outcomeBody}>{outcome.message}</Text>
            {outcome.order && (
              <Pressable
                style={styles.receiptLink}
                onPress={() =>
                  router.push({
                    pathname: '/payment/[paymentId]',
                    params: { paymentId: outcome.order!.transactionId ?? outcome.order!.orderId }
                  })
                }
              >
                <Text style={styles.receiptLinkText}>View Transaction Receipt</Text>
                <Ionicons name="arrow-forward" size={14} color="#4338ca" />
              </Pressable>
            )}
          </View>
        )}

        <Text style={styles.heading}>Subscription Plans (Test Mode INR)</Text>
        {plans.map((plan) => (
          <View key={plan.planId} style={styles.planCard}>
            <View style={styles.rowBetween}>
              <View style={styles.flex}>
                <Text style={styles.planName}>{plan.name}</Text>
                <Text style={styles.planDur}>{plan.durationDays} days access • Test Mode</Text>
              </View>
              <Text style={styles.planPrice}>{formatInr(plan.amountPaise)}</Text>
            </View>
            <Text style={styles.planDesc}>{plan.description}</Text>
            <View style={styles.featuresWrap}>
              {plan.features.map((feat) => (
                <View key={feat} style={styles.featureRow}>
                  <Ionicons name="checkmark-circle" size={14} color="#059669" />
                  <Text style={styles.featureText}>{feat}</Text>
                </View>
              ))}
            </View>
            <Pressable
              style={({ pressed }) => [styles.primaryBtn, pressed && styles.pressed]}
              onPress={() => setConfirmPlan(plan)}
              disabled={busy || !isOnline}
            >
              <Ionicons name="card-outline" size={16} color="#ffffff" />
              <Text style={styles.primaryBtnText}>Subscribe / Upgrade</Text>
            </Pressable>
          </View>
        ))}

        <Text style={[styles.heading, { marginTop: 8 }]}>Payment History</Text>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.filterRow}
        >
          {STATUS_FILTERS.map((s) => {
            const active = statusFilter === s;
            return (
              <Pressable
                key={s}
                style={[styles.filterChip, active && styles.filterChipActive]}
                onPress={() => setStatusFilter(s)}
              >
                <Text style={[styles.filterText, active && styles.filterTextActive]}>{s}</Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {loading && history.length === 0 ? (
          <ActivityIndicator color="#4f46e5" style={{ marginVertical: 24 }} />
        ) : history.length === 0 ? (
          <View style={styles.emptyCard}>
            <Ionicons name="receipt-outline" size={32} color="#94a3b8" />
            <Text style={styles.emptyTitle}>No payment attempts yet</Text>
            <Text style={styles.meta}>
              Completed, failed, cancelled, and refunded test payments appear here.
            </Text>
          </View>
        ) : (
          history.map((item) => {
            const badgeStyle = statusColors(item.status);
            const detailId = item.transactionId ?? item.orderId;
            return (
              <Pressable
                key={item.orderId}
                style={({ pressed }) => [styles.txnCard, pressed && styles.pressed]}
                onPress={() =>
                  router.push({
                    pathname: '/payment/[paymentId]',
                    params: { paymentId: detailId }
                  })
                }
              >
                <View style={styles.rowBetween}>
                  <Text style={styles.txnPlan} numberOfLines={1}>
                    {item.planName ?? item.purpose}
                  </Text>
                  <View style={[styles.pill, { backgroundColor: badgeStyle.bg }]}>
                    <Text style={[styles.pillText, { color: badgeStyle.text }]}>{item.status}</Text>
                  </View>
                </View>

                <View style={styles.rowBetween}>
                  <Text style={styles.txnAmount}>
                    {formatInr(item.amountPaise)} {item.currency}
                  </Text>
                  <Text style={styles.meta}>{item.paymentMethod ?? 'Razorpay Test'}</Text>
                </View>

                <Text style={styles.monoMeta} numberOfLines={1}>
                  Order: {item.orderId}
                </Text>
                {item.paymentId && (
                  <Text style={styles.monoMeta} numberOfLines={1}>
                    Payment: {item.paymentId}
                  </Text>
                )}

                <View style={styles.txnFooter}>
                  <Text style={styles.meta}>{new Date(item.createdAt).toLocaleString()}</Text>
                  <View style={styles.viewDetailsRow}>
                    <Text style={styles.viewDetailsText}>View Details</Text>
                    <Ionicons name="chevron-forward" size={14} color="#4f46e5" />
                  </View>
                </View>
              </Pressable>
            );
          })
        )}

        {nextCursor && (
          <Pressable style={styles.loadMoreBtn} onPress={() => void loadMoreHistory()}>
            <Text style={styles.loadMoreText}>Load More Transactions</Text>
          </Pressable>
        )}

        <View style={{ height: 24 }} />
      </ScrollView>

      {/* Pre-payment confirmation modal */}
      <Modal
        visible={Boolean(confirmPlan)}
        transparent
        animationType="fade"
        onRequestClose={() => setConfirmPlan(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Confirm Test Subscription</Text>
              <Pressable onPress={() => setConfirmPlan(null)}>
                <Ionicons name="close" size={20} color="#475569" />
              </Pressable>
            </View>
            {confirmPlan && (
              <>
                <View style={styles.confirmBox}>
                  <Text style={styles.planName}>{confirmPlan.name}</Text>
                  <Text style={styles.meta}>{confirmPlan.description}</Text>
                  <View style={styles.confirmMeta}>
                    <Text style={styles.confirmLabel}>Duration:</Text>
                    <Text style={styles.confirmVal}>{confirmPlan.durationDays} days</Text>
                  </View>
                  <View style={styles.confirmMeta}>
                    <Text style={styles.confirmLabel}>Amount Payable:</Text>
                    <Text style={styles.confirmVal}>
                      {formatInr(confirmPlan.amountPaise)} {confirmPlan.currency}
                    </Text>
                  </View>
                  <View style={styles.confirmMeta}>
                    <Text style={styles.confirmLabel}>Payment Status:</Text>
                    <Text style={styles.confirmVal}>Pending Test Checkout</Text>
                  </View>
                </View>

                <View style={styles.noticeBoxCompact}>
                  <Text style={styles.noticeBody}>{notice}</Text>
                </View>

                <Pressable
                  style={styles.primaryBtn}
                  onPress={() => void startRazorpayCheckout(confirmPlan)}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Ionicons name="lock-closed-outline" size={16} color="#ffffff" />
                      <Text style={styles.primaryBtnText}>Proceed to Razorpay Test Pay</Text>
                    </>
                  )}
                </Pressable>

                <Pressable
                  style={styles.tamperBtn}
                  onPress={() => void simulateSignatureTamperTest(confirmPlan)}
                  disabled={busy}
                >
                  <Ionicons name="shield-outline" size={15} color="#334155" />
                  <Text style={styles.tamperBtnText}>Test Invalid Signature Rejection (401)</Text>
                </Pressable>
              </>
            )}
          </View>
        </View>
      </Modal>

      <RazorpayCheckoutModal
        visible={checkoutVisible}
        order={checkoutOrder}
        plan={checkoutPlan}
        user={user}
        onSuccess={(p) => void handleCheckoutSuccess(p)}
        onFailed={(p) => void handleCheckoutFailed(p)}
        onCancelled={(r) => void handleCheckoutCancelled(r)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 16, paddingTop: 14, backgroundColor: '#f1f5f9' },
  flex: { flex: 1 },
  rowBetween: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  rowGap: { flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1 },
  noticeBox: {
    flexDirection: 'row',
    gap: 10,
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 14,
    padding: 12,
    marginBottom: 12
  },
  noticeBoxCompact: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 10,
    padding: 10,
    marginBottom: 12
  },
  noticeHeading: { fontSize: 11, fontWeight: '800', color: '#92400e' },
  noticeBody: { fontSize: 12, color: '#78350f', marginTop: 2, lineHeight: 17 },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 12,
    padding: 10,
    marginBottom: 12
  },
  errorText: { flex: 1, fontSize: 12, color: '#be123c', fontWeight: '600' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 15,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  subIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    backgroundColor: '#eef2ff',
    alignItems: 'center',
    justifyContent: 'center'
  },
  overline: { fontSize: 10, fontWeight: '800', color: '#64748b', letterSpacing: 0.6 },
  subTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  meta: { fontSize: 12, color: '#64748b', marginTop: 2 },
  muted: { fontSize: 13, color: '#475569', marginTop: 6 },
  pill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99 },
  pillText: { fontSize: 10, fontWeight: '800' },
  refundBtn: {
    marginTop: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3'
  },
  refundBtnText: { fontSize: 12, fontWeight: '700', color: '#be123c' },
  outcomeSuccess: { backgroundColor: '#ecfdf5', borderColor: '#6ee7b7' },
  outcomeFailed: { backgroundColor: '#fff1f2', borderColor: '#fda4af' },
  outcomeCancelled: { backgroundColor: '#f8fafc', borderColor: '#cbd5e1' },
  outcomeTitle: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  outcomeBody: { fontSize: 13, color: '#334155', marginTop: 4, lineHeight: 18 },
  receiptLink: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10 },
  receiptLinkText: { fontSize: 12, fontWeight: '700', color: '#4338ca' },
  heading: { fontSize: 15, fontWeight: '800', color: '#0f172a', marginBottom: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  planCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 15,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  planName: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  planDur: { fontSize: 12, fontWeight: '600', color: '#4338ca', marginTop: 2 },
  planPrice: { fontSize: 18, fontWeight: '800', color: '#0f172a' },
  planDesc: { fontSize: 12, color: '#475569', marginTop: 8, lineHeight: 17 },
  featuresWrap: { marginTop: 10, marginBottom: 14, gap: 5 },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  featureText: { fontSize: 12, color: '#334155', flex: 1 },
  primaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#4f46e5',
    paddingVertical: 12,
    borderRadius: 12
  },
  primaryBtnText: { fontSize: 13, fontWeight: '700', color: '#ffffff' },
  pressed: { opacity: 0.85 },
  filterRow: { gap: 8, paddingBottom: 10 },
  filterChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 99,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1'
  },
  filterChipActive: { backgroundColor: '#4f46e5', borderColor: '#4f46e5' },
  filterText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  filterTextActive: { color: '#ffffff' },
  emptyCard: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 24,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4
  },
  emptyTitle: { fontSize: 14, fontWeight: '700', color: '#334155', marginTop: 4 },
  txnCard: {
    backgroundColor: '#ffffff',
    borderRadius: 14,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 4
  },
  txnPlan: { fontSize: 14, fontWeight: '700', color: '#0f172a', flex: 1 },
  txnAmount: { fontSize: 15, fontWeight: '800', color: '#0f172a' },
  monoMeta: { fontSize: 11, color: '#475569', fontFamily: 'monospace' },
  txnFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
    marginTop: 6,
    paddingTop: 8
  },
  viewDetailsRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  viewDetailsText: { fontSize: 12, fontWeight: '700', color: '#4f46e5' },
  loadMoreBtn: {
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingVertical: 11,
    alignItems: 'center',
    marginTop: 4
  },
  loadMoreText: { fontSize: 13, fontWeight: '700', color: '#334155' },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'center',
    padding: 18
  },
  modalCard: {
    backgroundColor: '#ffffff',
    borderRadius: 18,
    padding: 18,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  confirmBox: {
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    borderRadius: 12,
    padding: 12,
    marginVertical: 12,
    gap: 6
  },
  confirmMeta: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  confirmLabel: { fontSize: 12, color: '#64748b' },
  confirmVal: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  tamperBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    marginTop: 10,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1'
  },
  tamperBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' }
});
