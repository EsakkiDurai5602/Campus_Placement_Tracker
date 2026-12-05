import { mobileConfig } from '../config/env';

export function connectMobileRealtime(
  idToken: string,
  onEvent: (evt: Record<string, unknown>) => void
): () => void {
  if (!mobileConfig.wsBaseUrl || !idToken || typeof WebSocket === 'undefined') {
    return () => undefined;
  }

  let closed = false;
  let retry = 0;
  let ws: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const open = () => {
    if (closed) return;
    // RN WebSocket constructor supports protocols array in third arg or standard headers
    ws = new WebSocket(mobileConfig.wsBaseUrl, ['placetrack', `bearer.${idToken}`]);
    ws.onopen = () => {
      retry = 0;
    };
    ws.onmessage = (msg) => {
      try {
        onEvent(JSON.parse(String(msg.data)) as Record<string, unknown>);
      } catch {
        // Ignore malformed frames
      }
    };
    ws.onclose = () => {
      if (closed) return;
      timer = setTimeout(open, Math.min(30_000, 1000 * Math.pow(2, retry++)));
    };
  };

  open();
  return () => {
    closed = true;
    if (timer) clearTimeout(timer);
    ws?.close();
  };
}
