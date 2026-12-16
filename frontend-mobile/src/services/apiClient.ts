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

function parseApiEnvelope<T>(
  rawText: string,
  statusCode: number,
  defaultCode: string,
  defaultMessage: string
): ApiEnvelope<T> {
  let payload: (ApiEnvelope<T> & { error?: { code?: string; message?: string } }) | null = null;
  try {
    payload = rawText
      ? (JSON.parse(rawText) as ApiEnvelope<T> & { error?: { code?: string; message?: string } })
      : null;
  } catch {
    payload = null;
  }
  if (statusCode < 200 || statusCode >= 300 || !payload?.success) {
    throw new MobileApiError(
      payload?.error?.code ?? defaultCode,
      payload?.error?.message ?? defaultMessage,
      statusCode
    );
  }
  return payload;
}

function uploadWithXhr<T>(url: string, formData: FormData, token: string): Promise<ApiEnvelope<T>> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', url);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.onload = () => {
      try {
        resolve(
          parseApiEnvelope<T>(
            xhr.responseText,
            xhr.status,
            'UPLOAD_FAILED',
            `Upload failed (${xhr.status})`
          )
        );
      } catch (err) {
        reject(err);
      }
    };
    xhr.onerror = () => {
      reject(new MobileApiError('NETWORK_ERROR', 'Network request failed during upload.', 0));
    };
    xhr.ontimeout = () => {
      reject(new MobileApiError('TIMEOUT', 'Upload request timed out.', 0));
    };
    xhr.onabort = () => {
      reject(new MobileApiError('ABORTED', 'Upload was canceled.', 0));
    };
    xhr.send(formData);
  });
}

export async function mobileUploadMultipart<T>(
  path: string,
  formData: FormData,
  token: string
): Promise<ApiEnvelope<T>> {
  const url = `${mobileConfig.apiBaseUrl}${path.startsWith('/') ? path : `/${path}`}`;
  // Expo SDK 58 replaces global fetch with expo/fetch, which rejects RN { uri, name, type }
  // FormData entries. XMLHttpRequest routes through React Native's native networking stack.
  if (typeof XMLHttpRequest !== 'undefined') {
    return uploadWithXhr<T>(url, formData, token);
  }
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: formData
  });
  const text = await res.text().catch(() => '');
  return parseApiEnvelope<T>(text, res.status, 'UPLOAD_FAILED', `Upload failed (${res.status})`);
}
