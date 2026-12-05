'use client';

import React, { useState } from 'react';
import { Upload, Download } from 'lucide-react';
import { apiRequest, apiUploadMultipart, ApiClientError } from '@/lib/api/client';
import { validateUploadFileClient } from '@/lib/validation/forms';
import { useAuth } from '@/features/auth/AuthContext';
import type { DocumentRecord } from '@/types/api';
import { Button, ErrorBanner } from '@/components/ui/primitives';

export function DocumentUploader({
  purpose = 'RESUME',
  relatedEntityId,
  onUploaded
}: {
  purpose?: DocumentRecord['purpose'];
  relatedEntityId?: string;
  onUploaded?: (doc: DocumentRecord) => void;
}) {
  const { idToken } = useAuth();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploadedDoc, setUploadedDoc] = useState<DocumentRecord | null>(null);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !idToken) return;
    setError(null);

    const validationError = validateUploadFileClient(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    setUploading(true);
    try {
      const formData = new FormData();
      formData.append('purpose', purpose);
      if (relatedEntityId) formData.append('relatedEntityId', relatedEntityId);
      formData.append('file', file);

      const res = await apiUploadMultipart<DocumentRecord>('/documents/upload', formData, idToken);
      setUploadedDoc(res.data);
      onUploaded?.(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async () => {
    if (!uploadedDoc || !idToken) return;
    setError(null);
    try {
      const res = await apiRequest<{ downloadUrl: string }>(
        `/documents/${uploadedDoc.documentId}/download-url`,
        { method: 'POST', token: idToken }
      );
      window.open(res.data.downloadUrl, '_blank', 'noopener,noreferrer');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to generate download link.');
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium text-slate-800">Private Document Upload ({purpose})</p>
          <p className="text-xs text-slate-500">PDF, JPG, or PNG only • Maximum 5 MB</p>
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-indigo-700 ring-1 ring-indigo-200 hover:bg-indigo-50">
          <Upload className="h-3.5 w-3.5" aria-hidden="true" />
          {uploading ? 'Uploading...' : 'Select File'}
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            className="sr-only"
            disabled={uploading}
            onChange={handleFileChange}
          />
        </label>
      </div>

      {error && <ErrorBanner message={error} />}

      {uploadedDoc && (
        <div className="flex items-center justify-between rounded-md bg-white px-3 py-2 text-xs ring-1 ring-slate-200">
          <span className="truncate font-medium text-slate-700">
            {uploadedDoc.filename} ({Math.ceil(uploadedDoc.sizeBytes / 1024)} KB)
          </span>
          <Button type="button" variant="ghost" onClick={handleDownload}>
            <Download className="h-3.5 w-3.5" />
            Pre-signed Download
          </Button>
        </div>
      )}
    </div>
  );
}
