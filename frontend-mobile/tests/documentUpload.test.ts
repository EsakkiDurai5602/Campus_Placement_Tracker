import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MAX_RESUME_BYTES,
  resolvePickedDocumentFile,
  validatePickedDocumentSize
} from '../src/features/documents/uploadUtils';
import { MobileApiError, mobileUploadMultipart } from '../src/services/apiClient';

describe('Mobile Document Picker & Multipart Upload', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('validates picked document sizes against 1 byte .. 5 MB', () => {
    expect(validatePickedDocumentSize(undefined)).toBeNull();
    expect(validatePickedDocumentSize(1024)).toBeNull();
    expect(validatePickedDocumentSize(MAX_RESUME_BYTES)).toBeNull();
    expect(validatePickedDocumentSize(0)).toBe('Selected file is empty.');
    expect(validatePickedDocumentSize(MAX_RESUME_BYTES + 1)).toBe('Resume must be 5 MB or smaller.');
  });

  it('normalizes Android MIME types and missing extensions consistently', () => {
    expect(
      resolvePickedDocumentFile({
        uri: 'file:///cache/resume.pdf',
        name: 'resume.pdf',
        mimeType: 'application/pdf'
      })
    ).toEqual({
      kind: 'native-uri',
      uri: 'file:///cache/resume.pdf',
      name: 'resume.pdf',
      type: 'application/pdf'
    });

    expect(
      resolvePickedDocumentFile({
        uri: 'file:///cache/scan.jpg',
        name: 'scan.jpg',
        mimeType: 'image/jpg'
      })
    ).toEqual({
      kind: 'native-uri',
      uri: 'file:///cache/scan.jpg',
      name: 'scan.jpg',
      type: 'image/jpeg'
    });

    expect(
      resolvePickedDocumentFile({
        uri: 'file:///cache/transcript.png',
        name: 'transcript.png',
        mimeType: 'application/octet-stream'
      })
    ).toEqual({
      kind: 'native-uri',
      uri: 'file:///cache/transcript.png',
      name: 'transcript.png',
      type: 'image/png'
    });

    expect(
      resolvePickedDocumentFile({
        uri: 'file:///cache/doc-without-ext',
        name: 'Resume',
        mimeType: 'application/pdf'
      })
    ).toEqual({
      kind: 'native-uri',
      uri: 'file:///cache/doc-without-ext',
      name: 'Resume.pdf',
      type: 'application/pdf'
    });
  });

  it('uploads FormData via XMLHttpRequest so Expo native { uri, name, type } parts succeed', async () => {
    const requests: Array<{
      method: string;
      url: string;
      headers: Record<string, string>;
      body: unknown;
    }> = [];

    class MockXmlHttpRequest {
      status = 0;
      responseText = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      onabort: (() => void) | null = null;
      private method = '';
      private url = '';
      private headers: Record<string, string> = {};

      open(method: string, url: string) {
        this.method = method;
        this.url = url;
      }

      setRequestHeader(name: string, value: string) {
        this.headers[name] = value;
      }

      send(body: unknown) {
        requests.push({ method: this.method, url: this.url, headers: this.headers, body });
        this.status = 201;
        this.responseText = JSON.stringify({
          success: true,
          data: { documentId: 'doc-123', filename: 'resume.pdf' },
          meta: { requestId: 'req-1' }
        });
        this.onload?.();
      }
    }

    vi.stubGlobal('XMLHttpRequest', MockXmlHttpRequest);

    const formData = {
      parts: [
        ['purpose', 'RESUME'],
        ['file', { uri: 'file:///cache/resume.pdf', name: 'resume.pdf', type: 'application/pdf' }]
      ]
    } as unknown as FormData;

    const result = await mobileUploadMultipart<{ documentId: string; filename: string }>(
      '/documents/upload',
      formData,
      'jwt-token-1'
    );

    expect(result.data).toEqual({ documentId: 'doc-123', filename: 'resume.pdf' });
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe('POST');
    expect(requests[0]?.url).toContain('/documents/upload');
    expect(requests[0]?.headers).toEqual({ Authorization: 'Bearer jwt-token-1' });
    expect(requests[0]?.body).toBe(formData);
  });

  it('propagates backend validation errors and network failures from XMLHttpRequest as MobileApiError', async () => {
    class ErrorXmlHttpRequest {
      status = 0;
      responseText = '';
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      open() {}
      setRequestHeader() {}
      send() {
        this.status = 400;
        this.responseText = JSON.stringify({
          success: false,
          error: { code: 'BAD_REQUEST', message: 'File content does not match PDF signature.' }
        });
        this.onload?.();
      }
    }

    vi.stubGlobal('XMLHttpRequest', ErrorXmlHttpRequest);

    await expect(
      mobileUploadMultipart('/documents/upload', {} as FormData, 'jwt-token-1')
    ).rejects.toMatchObject({
      name: 'MobileApiError',
      code: 'BAD_REQUEST',
      message: 'File content does not match PDF signature.',
      statusCode: 400
    } satisfies Partial<MobileApiError>);

    class NetworkFailXmlHttpRequest {
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      send() {
        this.onerror?.();
      }
    }

    vi.stubGlobal('XMLHttpRequest', NetworkFailXmlHttpRequest);

    await expect(
      mobileUploadMultipart('/documents/upload', {} as FormData, 'jwt-token-1')
    ).rejects.toMatchObject({
      name: 'MobileApiError',
      code: 'NETWORK_ERROR',
      statusCode: 0
    } satisfies Partial<MobileApiError>);
  });
});
