export type CheckoutBridgeEvent =
  | {
      type: 'SUCCESS';
      razorpay_order_id: string;
      razorpay_payment_id: string;
      razorpay_signature: string;
    }
  | {
      type: 'FAILED';
      reason: string;
      payment_id?: string;
    }
  | {
      type: 'CANCELLED';
      reason: string;
    }
  | {
      type: 'SCRIPT_ERROR';
      reason: string;
    };

export function formatInr(amountPaise: number): string {
  return `₹${(amountPaise / 100).toFixed(2)}`;
}

export function buildRazorpayCheckoutHtml(options: {
  keyId: string;
  amountPaise: number;
  currency: string;
  orderId: string;
  planName: string;
  durationDays?: number;
  prefillName?: string;
  prefillEmail?: string;
}): string {
  const checkoutPayload = {
    key: options.keyId,
    amount: options.amountPaise,
    currency: options.currency,
    name: 'PlaceTrack (TEST MODE)',
    description: options.durationDays
      ? `${options.planName} (${options.durationDays} days)`
      : options.planName,
    order_id: options.orderId,
    prefill: {
      name: options.prefillName || 'Student',
      email: options.prefillEmail || ''
    },
    theme: { color: '#4f46e5' }
  };

  // Escape `<` to prevent premature script tag closure inside HTML
  const serializedOptions = JSON.stringify(checkoutPayload).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0" />
    <title>PlaceTrack Razorpay Test Checkout</title>
    <style>
      body {
        margin: 0;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
        background: #f8fafc;
        color: #0f172a;
        display: flex;
        min-height: 100vh;
        align-items: center;
        justify-content: center;
        padding: 20px;
        box-sizing: border-box;
      }
      .box {
        width: 100%;
        max-width: 360px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 16px;
        padding: 20px;
        text-align: center;
      }
      .pill {
        display: inline-block;
        background: #fef3c7;
        color: #92400e;
        font-size: 11px;
        font-weight: 700;
        padding: 4px 10px;
        border-radius: 999px;
        margin-bottom: 10px;
      }
      h1 { font-size: 16px; margin: 0 0 6px; }
      p { font-size: 13px; color: #475569; margin: 0; line-height: 1.4; }
    </style>
    <script src="https://checkout.razorpay.com/v1/checkout.js"></script>
  </head>
  <body>
    <div class="box">
      <div class="pill">RAZORPAY TEST MODE</div>
      <h1>Opening Secure Checkout...</h1>
      <p>No real money will be deducted. Use test UPI IDs such as <strong>success@razorpay</strong> or <strong>failure@razorpay</strong>.</p>
    </div>
    <script>
      (function () {
        var settled = false;
        function post(data) {
          if (window.ReactNativeWebView && typeof window.ReactNativeWebView.postMessage === 'function') {
            window.ReactNativeWebView.postMessage(JSON.stringify(data));
          }
        }
        try {
          if (typeof window.Razorpay !== 'function') {
            post({ type: 'SCRIPT_ERROR', reason: 'Razorpay Checkout SDK failed to load. Check internet connectivity.' });
            return;
          }
          var opts = ${serializedOptions};
          opts.handler = function (response) {
            settled = true;
            post({
              type: 'SUCCESS',
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature
            });
          };
          opts.modal = {
            ondismiss: function () {
              if (!settled) {
                post({ type: 'CANCELLED', reason: 'User closed Razorpay Checkout modal.' });
              }
            }
          };
          var rzp = new window.Razorpay(opts);
          rzp.on('payment.failed', function (failureRes) {
            settled = true;
            var errObj = (failureRes && failureRes.error) || {};
            var meta = errObj.metadata || {};
            post({
              type: 'FAILED',
              reason: errObj.description || 'Razorpay test payment failed.',
              payment_id: meta.payment_id || undefined
            });
          });
          rzp.open();
        } catch (err) {
          post({
            type: 'SCRIPT_ERROR',
            reason: (err && err.message) ? String(err.message) : 'Unable to launch Razorpay Checkout.'
          });
        }
      })();
    </script>
  </body>
</html>`;
}

export function parseCheckoutBridgeMessage(raw: string): CheckoutBridgeEvent | null {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed.type !== 'string') return null;

    if (
      parsed.type === 'SUCCESS' &&
      typeof parsed.razorpay_order_id === 'string' &&
      typeof parsed.razorpay_payment_id === 'string' &&
      typeof parsed.razorpay_signature === 'string'
    ) {
      return {
        type: 'SUCCESS',
        razorpay_order_id: parsed.razorpay_order_id,
        razorpay_payment_id: parsed.razorpay_payment_id,
        razorpay_signature: parsed.razorpay_signature
      };
    }

    if (parsed.type === 'FAILED') {
      return {
        type: 'FAILED',
        reason: typeof parsed.reason === 'string' ? parsed.reason : 'Razorpay test payment failed.',
        ...(typeof parsed.payment_id === 'string' ? { payment_id: parsed.payment_id } : {})
      };
    }

    if (parsed.type === 'CANCELLED') {
      return {
        type: 'CANCELLED',
        reason:
          typeof parsed.reason === 'string'
            ? parsed.reason
            : 'User closed Razorpay Checkout modal.'
      };
    }

    if (parsed.type === 'SCRIPT_ERROR') {
      return {
        type: 'SCRIPT_ERROR',
        reason:
          typeof parsed.reason === 'string'
            ? parsed.reason
            : 'Unable to load Razorpay Checkout.'
      };
    }

    return null;
  } catch {
    return null;
  }
}
