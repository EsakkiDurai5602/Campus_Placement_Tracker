import { mobileConfig } from '../config/env';

export class MobileApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'MobileApiError';
  }
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T;
  meta: { requestId: string; nextCursor?: string };
}

export async function mobileApiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<ApiEnvelope<T>> {
  const url = `${mobileConfig.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const res = await fetch(url, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...options.headers
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.success) {
    throw new MobileApiError(
      payload?.error?.code ?? 'REQUEST_FAILED',
      payload?.error?.message ?? `Request failed (${res.status})`,
      res.status
    );
  }
  return payload as ApiEnvelope<T>;
}

export async function mobileUploadMultipart<T>(
  path: string,
  formData: FormData,
  token: string
): Promise<ApiEnvelope<T>> {
  const url = `${mobileConfig.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.success) {
    throw new MobileApiError(
      payload?.error?.code ?? 'UPLOAD_FAILED',
      payload?.error?.message ?? `Upload failed (${res.status})`,
      res.status
    );
  }
  return payload as ApiEnvelope<T>;
}
