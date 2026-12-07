import React, { useMemo, useRef } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  buildRazorpayCheckoutHtml,
  parseCheckoutBridgeMessage
} from './checkoutHtml';
import type { PaymentOrder, SubscriptionPlan, UserProfile } from '../../types/domain';

interface RazorpayCheckoutModalProps {
  visible: boolean;
  order: PaymentOrder | null;
  plan: SubscriptionPlan | null;
  user: UserProfile | null;
  onSuccess: (payload: {
    razorpay_order_id: string;
    razorpay_payment_id: string;
    razorpay_signature: string;
  }) => void;
  onFailed: (payload: { reason: string; paymentId?: string }) => void;
  onCancelled: (reason: string) => void;
}

export function RazorpayCheckoutModal({
  visible,
  order,
  plan,
  user,
  onSuccess,
  onFailed,
  onCancelled
}: RazorpayCheckoutModalProps) {
  const settledRef = useRef(false);

  const html = useMemo(() => {
    if (!order || !order.razorpayKeyId) return '';
    settledRef.current = false;
    return buildRazorpayCheckoutHtml({
      keyId: order.razorpayKeyId,
      amountPaise: order.amountPaise,
      currency: order.currency,
      orderId: order.orderId,
      planName: plan?.name ?? order.planName ?? order.purpose,
      durationDays: plan?.durationDays ?? order.durationDays,
      prefillName: user?.fullName,
      prefillEmail: user?.email
    });
  }, [order, plan, user?.fullName, user?.email]);

  const handleMessage = (event: WebViewMessageEvent) => {
    const parsed = parseCheckoutBridgeMessage(event.nativeEvent.data);
    if (!parsed || settledRef.current) return;

    if (parsed.type === 'SUCCESS') {
      settledRef.current = true;
      onSuccess({
        razorpay_order_id: parsed.razorpay_order_id,
        razorpay_payment_id: parsed.razorpay_payment_id,
        razorpay_signature: parsed.razorpay_signature
      });
      return;
    }

    if (parsed.type === 'FAILED' || parsed.type === 'SCRIPT_ERROR') {
      settledRef.current = true;
      onFailed({
        reason: parsed.reason,
        ...(parsed.type === 'FAILED' && parsed.payment_id ? { paymentId: parsed.payment_id } : {})
      });
      return;
    }

    if (parsed.type === 'CANCELLED') {
      settledRef.current = true;
      onCancelled(parsed.reason);
    }
  };

  const handleManualClose = () => {
    if (settledRef.current) return;
    settledRef.current = true;
    onCancelled('User closed Razorpay Checkout modal.');
  };

  return (
    <Modal visible={visible && Boolean(order?.razorpayKeyId)} animationType="slide" onRequestClose={handleManualClose}>
      <SafeAreaView style={styles.safe}>
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.testPill}>
              <Text style={styles.testPillText}>TEST MODE</Text>
            </View>
            <Text style={styles.title} numberOfLines={1}>
              Razorpay Checkout
            </Text>
          </View>
          <Pressable style={styles.closeBtn} onPress={handleManualClose} hitSlop={8}>
            <Ionicons name="close" size={20} color="#0f172a" />
          </Pressable>
        </View>

        <View style={styles.hintBar}>
          <Ionicons name="information-circle-outline" size={14} color="#92400e" />
          <Text style={styles.hintText}>
            Test UPI: success@razorpay (pass) or failure@razorpay (fail)
          </Text>
        </View>

        {html ? (
          <WebView
            originWhitelist={['https://*', 'http://*', 'about:blank']}
            source={{ html, baseUrl: 'https://campus-placement-tracker.amplify.app' }}
            javaScriptEnabled
            domStorageEnabled
            mixedContentMode="compatibility"
            setSupportMultipleWindows={false}
            startInLoadingState
            renderLoading={() => (
              <View style={styles.loader}>
                <ActivityIndicator size="large" color="#4f46e5" />
                <Text style={styles.loaderText}>Loading Razorpay Checkout...</Text>
              </View>
            )}
            onMessage={handleMessage}
          />
        ) : null}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#ffffff' },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0'
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  testPill: {
    backgroundColor: '#fef3c7',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 99
  },
  testPillText: { fontSize: 10, fontWeight: '800', color: '#92400e' },
  title: { fontSize: 15, fontWeight: '700', color: '#0f172a' },
  closeBtn: {
    padding: 6,
    borderRadius: 8,
    backgroundColor: '#f1f5f9'
  },
  hintBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fffbeb',
    borderBottomWidth: 1,
    borderBottomColor: '#fde68a',
    paddingHorizontal: 14,
    paddingVertical: 7
  },
  hintText: { fontSize: 11, fontWeight: '600', color: '#92400e', flex: 1 },
  loader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#f8fafc',
    gap: 10
  },
  loaderText: { fontSize: 13, color: '#475569', fontWeight: '600' }
});
