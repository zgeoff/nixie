import type { AttentionStatus } from '@heynixie/connections/runtime';
import { connectionStatusText } from './connection-status-text';
import { fillStatusText } from './fill-status-text';

// The sentence that tells the model what to ask the user to do about a status: turn a connection
// that they turned off back on, or reconnect any other.
export function renderConnectionFix(status: AttentionStatus): string {
  return status === 'disconnected'
    ? connectionStatusText.turnOnFix
    : fillStatusText(connectionStatusText.reconnectFix, {
        place: connectionStatusText.reconnectPlace,
      });
}
