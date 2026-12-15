/**
 * Formats an SES `Source` header with a clean display name when given a bare address.
 */
export function formatSenderAddress(senderEmail: string, displayName: string): string {
  const trimmed = senderEmail.trim();
  if (!trimmed || trimmed.includes('<')) {
    return trimmed;
  }
  return `${displayName} <${trimmed}>`;
}

/**
 * Extracts a bare email address suitable for `ReplyToAddresses`.
 */
export function extractEmailAddress(senderEmail: string): string {
  const trimmed = senderEmail.trim();
  const match = /<([^>]+)>/.exec(trimmed);
  return (match?.[1] ?? trimmed).trim();
}

/**
 * Escapes HTML special characters in dynamic notification text.
 */
export function escapeHtmlText(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
