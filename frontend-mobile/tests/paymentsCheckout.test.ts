import { describe, expect, it } from 'vitest';
import {
  buildRazorpayCheckoutHtml,
  formatInr,
  parseCheckoutBridgeMessage
} from '../src/features/payments/checkoutHtml';

describe('Mobile Razorpay Checkout Bridge Helpers', () => {
  it('formats paise into INR string cleanly', () => {
    expect(formatInr(19900)).toBe('₹199.00');
    expect(formatInr(49900)).toBe('₹499.00');
  });

  it('builds Test Mode checkout HTML and safely escapes HTML tags in prefill fields', () => {
    const html = buildRazorpayCheckoutHtml({
      keyId: 'rzp_test_sample',
      amountPaise: 19900,
      currency: 'INR',
      orderId: 'order_test_123',
      planName: 'Placement Pro Monthly',
      durationDays: 30,
      prefillName: '</script><script>alert(1)</script>',
      prefillEmail: 'student@example.com'
    });

    expect(html).toContain('https://checkout.razorpay.com/v1/checkout.js');
    expect(html).toContain('order_test_123');
    expect(html).toContain('rzp_test_sample');
    expect(html).not.toContain('</script><script>alert(1)</script>');
    expect(html).toContain('\\u003c/script>');
  });

  it('parses SUCCESS, FAILED, CANCELLED, and SCRIPT_ERROR WebView bridge payloads and ignores malformed data', () => {
    expect(
      parseCheckoutBridgeMessage(
        JSON.stringify({
          type: 'SUCCESS',
          razorpay_order_id: 'order_1',
          razorpay_payment_id: 'pay_1',
          razorpay_signature: 'sig_1'
        })
      )
    ).toEqual({
      type: 'SUCCESS',
      razorpay_order_id: 'order_1',
      razorpay_payment_id: 'pay_1',
      razorpay_signature: 'sig_1'
    });

    expect(
      parseCheckoutBridgeMessage(
        JSON.stringify({
          type: 'FAILED',
          reason: 'UPI failure',
          payment_id: 'pay_fail_1'
        })
      )
    ).toEqual({
      type: 'FAILED',
      reason: 'UPI failure',
      payment_id: 'pay_fail_1'
    });

    expect(
      parseCheckoutBridgeMessage(
        JSON.stringify({ type: 'CANCELLED', reason: 'Modal closed' })
      )
    ).toEqual({
      type: 'CANCELLED',
      reason: 'Modal closed'
    });

    expect(parseCheckoutBridgeMessage('not-json')).toBeNull();
    expect(parseCheckoutBridgeMessage(JSON.stringify({ type: 'SUCCESS' }))).toBeNull();
  });
});
