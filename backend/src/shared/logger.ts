const SENSITIVE_KEYS = new Set([
  'otp',
  'code',
  'password',
  'token',
  'accesstoken',
  'idtoken',
  'refreshtoken',
  'authorization',
  'secret',
  'keysecret',
  'signedurl',
  'signature'
]);

/**
 * Recursively redacts sensitive authentication, OTP, token, and URL fields before logging.
 */
export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitive(item, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (SENSITIVE_KEYS.has(k.toLowerCase())) {
        out[k] = '[REDACTED]';
      } else {
        out[k] = redactSensitive(v, depth + 1);
      }
    }
    return out;
  }
  return value;
}

export interface Logger {
  info(event: string, data?: Record<string, unknown>): void;
  warn(event: string, data?: Record<string, unknown>): void;
  error(event: string, data?: Record<string, unknown>): void;
}

/**
 * Creates a structured JSON CloudWatch logger bound to a correlation requestId.
 */
export function createLogger(requestId: string): Logger {
  const emit = (level: 'INFO' | 'WARN' | 'ERROR', event: string, data?: Record<string, unknown>) => {
    const payload = {
      level,
      event,
      requestId,
      timestamp: new Date().toISOString(),
      ...(data ? { data: redactSensitive(data) } : {})
    };
    if (level === 'ERROR') {
      console.error(JSON.stringify(payload));
    } else {
      console.log(JSON.stringify(payload));
    }
  };

  return {
    info: (event, data) => emit('INFO', event, data),
    warn: (event, data) => emit('WARN', event, data),
    error: (event, data) => emit('ERROR', event, data)
  };
}
