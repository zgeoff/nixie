import { createFastmailMailbox } from './create-fastmail-mailbox.ts';
import type { FastmailMailbox } from './create-fastmail-mailbox.ts';

export interface StandInFastmail extends FastmailMailbox {
  readonly origin: string;
  readonly stop: () => Promise<void>;
}

interface StandInOptions {
  readonly nowMs?: () => number;
}

// A mailbox at Fastmail on loopback, whose session names this server for the API and for downloads.
export function startStandInFastmail(options: StandInOptions = {}): StandInFastmail {
  const mailbox = createFastmailMailbox(options.nowMs ?? Date.now);

  const site = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    idleTimeout: 0,
    maxRequestBodySize: 64 * 1024 * 1024,
    fetch: mailbox.answerRequest,
  });

  const origin = `http://127.0.0.1:${String(site.port)}`;

  mailbox.behaviour.names.api = origin;
  mailbox.behaviour.names.download = origin;

  return { ...mailbox, origin, stop: () => site.stop(true) };
}
