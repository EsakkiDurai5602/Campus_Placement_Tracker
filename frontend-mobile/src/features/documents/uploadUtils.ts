export const MAX_RESUME_BYTES = 5 * 1024 * 1024;

export type SupportedResumeMime = 'application/pdf' | 'image/jpeg' | 'image/png';

const EXT_TO_MIME: Record<string, SupportedResumeMime> = {
  '.pdf': 'application/pdf',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png'
};

const MIME_TO_DEFAULT_EXT: Record<SupportedResumeMime, string> = {
  'application/pdf': '.pdf',
  'image/jpeg': '.jpg',
  'image/png': '.png'
};

export interface PickedDocumentLike {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
  size?: number | null;
  file?: File | null;
}

export type ResolvedUploadPart =
  | { kind: 'web-file'; file: File }
  | { kind: 'native-uri'; uri: string; name: string; type: SupportedResumeMime };

/**
 * Validates picked file size against backend's 1 byte .. 5 MB limit.
 */
export function validatePickedDocumentSize(size?: number | null): string | null {
  if (size === undefined || size === null) {
    return null;
  }
  if (size <= 0) {
    return 'Selected file is empty.';
  }
  if (size > MAX_RESUME_BYTES) {
    return 'Resume must be 5 MB or smaller.';
  }
  return null;
}

function normalizeMimeType(rawMime?: string | null): SupportedResumeMime | null {
  if (!rawMime) return null;
  const base = rawMime.split(';')[0]?.trim().toLowerCase() ?? '';
  if (base === 'image/jpg') return 'image/jpeg';
  if (base === 'application/pdf' || base === 'image/jpeg' || base === 'image/png') {
    return base;
  }
  return null;
}

function extractExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  if (dot <= 0 || dot === filename.length - 1) return '';
  return filename.slice(dot).toLowerCase();
}

/**
 * Normalizes DocumentPicker output so Android providers returning `image/jpg`,
 * `application/octet-stream`, or missing extensions/MIME types still match backend rules.
 */
export function resolvePickedDocumentFile(asset: PickedDocumentLike): ResolvedUploadPart {
  if (asset.file) {
    return { kind: 'web-file', file: asset.file };
  }

  const rawName = asset.name?.trim() || '';
  const extFromName = extractExtension(rawName);
  const mimeFromExt = EXT_TO_MIME[extFromName] ?? null;
  const normalizedMime = normalizeMimeType(asset.mimeType);
  const resolvedMime: SupportedResumeMime =
    (mimeFromExt && (!normalizedMime || normalizedMime !== mimeFromExt)
      ? mimeFromExt
      : normalizedMime ?? mimeFromExt) ?? 'application/pdf';

  let resolvedName = rawName || `resume${MIME_TO_DEFAULT_EXT[resolvedMime]}`;
  if (!EXT_TO_MIME[extractExtension(resolvedName)]) {
    resolvedName = `${resolvedName}${MIME_TO_DEFAULT_EXT[resolvedMime]}`;
  }

  return {
    kind: 'native-uri',
    uri: asset.uri,
    name: resolvedName,
    type: resolvedMime
  };
}
