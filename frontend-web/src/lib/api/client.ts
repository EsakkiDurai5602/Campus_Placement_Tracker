import { publicConfig } from '../config/env';
import type { ApiSuccessEnvelope } from '@/types/api';

export class ApiClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = 'ApiClientError';
  }
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    token?: string | null;
    body?: unknown;
    headers?: Record<string, string>;
  } = {}
): Promise<ApiSuccessEnvelope<T>> {
  const url = `${publicConfig.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const headers: Record<string, string> = {
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...options.headers
  };

  const res = await fetch(url, {
    method: options.method ?? 'GET',
    headers,
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {})
  });

  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.success) {
    throw new ApiClientError(
      payload?.error?.code ?? 'REQUEST_FAILED',
      payload?.error?.message ?? `Request failed (${res.status})`,
      res.status
    );
  }
  return payload as ApiSuccessEnvelope<T>;
}

export async function apiUploadMultipart<T>(
  path: string,
  formData: FormData,
  token: string
): Promise<ApiSuccessEnvelope<T>> {
  const url = `${publicConfig.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`
    },
    body: formData
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok || !payload?.success) {
    throw new ApiClientError(
      payload?.error?.code ?? 'UPLOAD_FAILED',
      payload?.error?.message ?? `Upload failed (${res.status})`,
      res.status
    );
  }
  return payload as ApiSuccessEnvelope<T>;
}
