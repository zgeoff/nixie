import type { Log } from '@heynixie/kernel';
import type { Received } from './pick-received.ts';

export function logReceived(log: Log, set: number, received: Received): void {
  const level = received.outcome === 'failed' ? 'warn' : 'info';

  log('backups.received', { set, outcome: received.outcome }, level);
}
