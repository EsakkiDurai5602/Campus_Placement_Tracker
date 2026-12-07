import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useMobileAuth } from '../../src/auth/MobileAuthContext';
import { formatInr } from '../../src/features/payments/checkoutHtml';
import { mobileApiRequest, MobileApiError } from '../../src/services/apiClient';
import type { PaymentOrder } from '../../src/types/domain';

export default function MobilePaymentDetailScreen() {
  const { paymentId } = useLocalSearchParams<{ paymentId: string }>();
  const { idToken } = useMobileAuth();
  const router = useRouter();

  const [txn, setTxn] = useState<PaymentOrder | null>(null);
  const [loading, setLoading] = useState(true);
  const [refunding, setRefunding] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDetail = useCallback(async () => {
    if (!idToken || !paymentId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await mobileApiRequest<PaymentOrder>(
        `/payments/${encodeURIComponent(paymentId)}`,
        { token: idToken }
      );
      setTxn(res.data);
    } catch (err) {
      setError(
        err instanceof MobileApiError
          ? err.message
          : 'Transaction not found or you do not have permission to view it.'
      );
    } finally {
      setLoading(false);
    }
  }, [idToken, paymentId]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleRefund = async () => {
    if (!idToken || !txn) return;
    setRefunding(true);
    setError(null);
    setNotice(null);
    try {
      const res = await mobileApiRequest<PaymentOrder>('/payments/refunds', {
        method: 'POST',
        token: idToken,
        body: { orderId: txn.orderId, reason: 'Mobile transaction details refund test' }
      });
      setTxn(res.data);
      setNotice('Test refund processed.');
    } catch (err) {
      setError(err instanceof MobileApiError ? err.message : 'Refund failed.');
    } finally {
      setRefunding(false);
    }
  };

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView contentContainerStyle={styles.container}>
        <Pressable style={styles.backBtn} onPress={() => router.back()}>
          <Ionicons name="arrow-back" size={18} color="#334155" />
          <Text style={styles.backText}>Back to Payments</Text>
        </Pressable>

        <View style={styles.testBanner}>
          <Text style={styles.testBannerText}>
            Test Mode: No real money will be deducted. This payment is only for testing the
            application.
          </Text>
        </View>

        {loading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#4f46e5" />
          </View>
        ) : error && !txn ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : txn ? (
          <View style={styles.card}>
            <View style={styles.headerRow}>
              <View style={styles.flex}>
                <Text style={styles.overline}>TRANSACTION RECEIPT (TEST MODE)</Text>
                <Text style={styles.title}>{txn.planName ?? txn.purpose}</Text>
              </View>
              <View style={styles.statusPill}>
                <Text style={styles.statusPillText}>{txn.status}</Text>
              </View>
            </View>

            {notice && <Text style={styles.successMsg}>{notice}</Text>}
            {error && <Text style={styles.inlineErr}>{error}</Text>}

            <View style={styles.grid}>
              <DetailRow label="Internal Transaction ID" value={txn.transactionId ?? txn.orderId} mono />
              <DetailRow label="Razorpay Order ID" value={txn.orderId} mono />
              <DetailRow
                label="Razorpay Payment ID"
                value={txn.paymentId ?? 'Not available'}
                mono
              />
              <DetailRow label="Subscription Plan" value={txn.planName ?? txn.purpose} />
              <DetailRow
                label="Amount & Currency"
                value={`${formatInr(txn.amountPaise)} ${txn.currency}`}
              />
              <DetailRow label="Payment Method" value={txn.paymentMethod ?? 'Not available'} />
              <DetailRow label="Created At" value={new Date(txn.createdAt).toLocaleString()} />
              <DetailRow
                label="Last Updated"
                value={new Date(txn.updatedAt ?? txn.createdAt).toLocaleString()}
              />
              {txn.activatedAt && (
                <DetailRow
                  label="Subscription Activation Date"
                  value={new Date(txn.activatedAt).toLocaleString()}
                />
              )}
              {txn.expiresAt && (
                <DetailRow
                  label="Subscription Expiry Date"
                  value={new Date(txn.expiresAt).toLocaleString()}
                />
              )}
              {txn.refundId && <DetailRow label="Razorpay Refund ID" value={txn.refundId} mono />}
            </View>

            {txn.failureReason && (
              <View style={styles.reasonBox}>
                <Text style={styles.reasonLabel}>Failure / Cancel Reason</Text>
                <Text style={styles.reasonText}>{txn.failureReason}</Text>
              </View>
            )}

            <View style={styles.actions}>
              {(txn.status === 'SUCCESS' || txn.status === 'PAID') && txn.paymentId && (
                <Pressable style={styles.refundBtn} onPress={() => void handleRefund()} disabled={refunding}>
                  {refunding ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <>
                      <Ionicons name="refresh-outline" size={16} color="#ffffff" />
                      <Text style={styles.actionText}>Request Test Refund</Text>
                    </>
                  )}
                </Pressable>
              )}
              {(txn.status === 'FAILED' || txn.status === 'CANCELLED') && (
                <Pressable
                  style={styles.retryBtn}
                  onPress={() => router.replace('/(tabs)/payments')}
                >
                  <Ionicons name="card-outline" size={16} color="#ffffff" />
                  <Text style={styles.actionText}>Retry Payment</Text>
                </Pressable>
              )}
            </View>
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function DetailRow({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={styles.detailRow}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailVal, mono && styles.mono]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#f1f5f9' },
  container: { padding: 16 },
  flex: { flex: 1 },
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12 },
  backText: { fontSize: 14, fontWeight: '700', color: '#334155' },
  testBanner: {
    backgroundColor: '#fffbeb',
    borderWidth: 1,
    borderColor: '#fde68a',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12
  },
  testBannerText: { fontSize: 12, fontWeight: '600', color: '#92400e', lineHeight: 17 },
  centerBox: { paddingVertical: 40, alignItems: 'center' },
  errorBox: {
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 12,
    padding: 14
  },
  errorText: { fontSize: 13, color: '#be123c', fontWeight: '600' },
  card: {
    backgroundColor: '#ffffff',
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e2e8f0'
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
    paddingBottom: 12
  },
  overline: { fontSize: 10, fontWeight: '800', color: '#64748b' },
  title: { fontSize: 18, fontWeight: '800', color: '#0f172a', marginTop: 2 },
  statusPill: {
    backgroundColor: '#eef2ff',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 99
  },
  statusPillText: { fontSize: 11, fontWeight: '800', color: '#3730a3' },
  successMsg: { fontSize: 12, fontWeight: '700', color: '#047857', marginTop: 10 },
  inlineErr: { fontSize: 12, fontWeight: '700', color: '#be123c', marginTop: 10 },
  grid: { marginTop: 12, gap: 10 },
  detailRow: { borderBottomWidth: 1, borderBottomColor: '#f1f5f9', paddingBottom: 8 },
  detailLabel: { fontSize: 11, fontWeight: '600', color: '#64748b' },
  detailVal: { fontSize: 13, fontWeight: '700', color: '#0f172a', marginTop: 2 },
  mono: { fontFamily: 'monospace', fontSize: 12 },
  reasonBox: {
    marginTop: 12,
    backgroundColor: '#fff1f2',
    borderWidth: 1,
    borderColor: '#fecdd3',
    borderRadius: 10,
    padding: 10
  },
  reasonLabel: { fontSize: 11, fontWeight: '700', color: '#be123c' },
  reasonText: { fontSize: 12, color: '#9f1239', marginTop: 2 },
  actions: { flexDirection: 'row', gap: 10, marginTop: 16 },
  refundBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#e11d48',
    paddingVertical: 12,
    borderRadius: 12
  },
  retryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#4f46e5',
    paddingVertical: 12,
    borderRadius: 12
  },
  actionText: { fontSize: 13, fontWeight: '700', color: '#ffffff' }
});
