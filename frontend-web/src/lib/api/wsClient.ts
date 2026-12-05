import { publicConfig } from '../config/env';

export interface RealtimeEvent {
  type: string;
  applicationId?: string;
  driveId?: string;
  status?: string;
  [key: string]: unknown;
}

/**
 * Connects to PlaceTrack API Gateway WebSocket API using subprotocol JWT handshake
 * and automatically reconnects with exponential backoff.
 */
export function connectRealtimeSocket(
  idToken: string,
  onEvent: (evt: RealtimeEvent) => void,
  onStatusChange?: (connected: boolean) => void
): () => void {
  if (!publicConfig.wsBaseUrl || !idToken || typeof WebSocket === 'undefined') {
    return () => undefined;
  }

  let closedByCaller = false;
  let retryAttempt = 0;
  let socket: WebSocket | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const connect = () => {
    if (closedByCaller) return;
    socket = new WebSocket(publicConfig.wsBaseUrl, ['placetrack', `bearer.${idToken}`]);

    socket.onopen = () => {
      retryAttempt = 0;
      onStatusChange?.(true);
    };

    socket.onmessage = (msg) => {
      try {
        const parsed = JSON.parse(String(msg.data)) as RealtimeEvent;
        onEvent(parsed);
      } catch {
        // Ignore non-JSON frames
      }
    };

    socket.onclose = () => {
      onStatusChange?.(false);
      if (closedByCaller) return;
      const delayMs = Math.min(30_000, 1000 * Math.pow(2, retryAttempt));
      retryAttempt += 1;
      timer = setTimeout(connect, delayMs);
    };
  };

  connect();

  return () => {
    closedByCaller = true;
    if (timer) clearTimeout(timer);
    socket?.close();
  };
}
