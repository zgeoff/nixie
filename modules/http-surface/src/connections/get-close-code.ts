import { connectionCloseCodes } from '@heynixie/contract';
import { match } from 'ts-pattern';
import type { ConnectionEnd } from './create-connection-lives.ts';

// The code that a page reads from the close. The ones under 4000 are the WebSocket standard's own.
export function getCloseCode(end: ConnectionEnd): number {
  return match(end)
    .with('finished', 'gone', () => 1000)
    .with('stopped', () => 1001)
    .with('too-big', () => 1009)
    .with('failed', () => 1011)
    .with('session-ended', () => connectionCloseCodes.sessionEnded)
    .with('refused', () => connectionCloseCodes.refused)
    .with('too-slow', () => connectionCloseCodes.tooSlow)
    .with('locked', () => connectionCloseCodes.locked)
    .exhaustive();
}
