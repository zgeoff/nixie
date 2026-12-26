import { formatMessageTime, toSentenceStart } from '@heynixie/agent';
import type { ContextSource } from '@heynixie/agent';
import type { z } from 'zod';
import { renderBreak } from '../accounts/render-break.ts';
import { ACCOUNT_SUBJECT_TYPE } from '../constants.ts';
import type { GoogleOptions } from '../types.ts';
import { statusOutput } from './build-read-status.ts';

// The lines about each account that is broken, off or about to end. They lead a transcript as it opens,
// and a stretch of background work reads each account once.
export function makeStatusContext(options: Pick<GoogleOptions, 'ownerName'>): ContextSource {
  return async (query) => {
    // The actions of an answer just ended, and no turn begins.
    if (query.opening === null && query.text === '' && query.changed.length > 0) {
      return [];
    }

    const result = await query.act('google.read-status', {});

    if (result.kind !== 'done') {
      throw new Error(
        `google.read-status ended ${result.kind}, so nixie can't say how the Google accounts are`,
      );
    }

    const accounts = statusOutput
      .parse(result.value)
      .accounts.filter((account) => query.opening !== null || account.isNew);

    if (accounts.length === 0) {
      return [];
    }

    const lines = accounts.map((account) => renderLine(account, query.zone, options.ownerName));

    const block = {
      title: 'Google accounts',
      text: [...lines, renderRules(options.ownerName)].join(' '),
      sources: accounts.map((account) => ({ type: ACCOUNT_SUBJECT_TYPE, id: account.accountID })),
    };

    return query.opening === null ? [block] : [{ ...block, isStatus: true as const }];
  };
}

// A plain address on one line. Any other text could pass for nixie's own words in a status line.
const PLAIN_ADDRESS = /^[\w.%+-]{1,64}@[a-z0-9.-]{1,253}$/iu;

type StatusAccount = z.infer<typeof statusOutput>['accounts'][number];

function renderLine(account: StatusAccount, zone: string, ownerName: string): string {
  const name = PLAIN_ADDRESS.test(account.address)
    ? `The Google account ${account.address}`
    : 'A Google account';

  const owner = toSentenceStart(ownerName);
  const page = 'on the Google page, at /google';

  const formatTime = (atMs: number | null) =>
    atMs === null ? null : formatMessageTime(atMs, zone, null);

  if (!account.isOn) {
    return `${name} is turned off. ${owner} can turn it on from the Google page, at /google.`;
  }

  if (account.isPastEnd && account.brokenSinceMs === account.endsAtMs) {
    return `${name} needs a new sign-in, because its last one ended at ${String(formatTime(account.endsAtMs))}. ${owner} can sign in to it again ${page}.`;
  }

  if (account.state === 'working') {
    return `${name} works, and its sign-in ends at ${String(formatTime(account.endsAtMs))}. ${owner} can sign in to it again ${page}.`;
  }

  const times = {
    since: formatTime(account.brokenSinceMs),
    lastWorked: formatTime(account.lastWorkedAtMs),
  };

  return `${name} doesn't work. ${renderBreak(account, times)} ${owner} can sign in to it again ${page}.`;
}

function renderRules(ownerName: string): string {
  return [
    `Tell ${ownerName} about an account when a request needs it or ${ownerName} asks.`,
    'Tell of a long break once, when the news says so.',
    `Mention a sign-in that ends soon only when it matters to the request or ${ownerName} asks.`,
    'Say each of these once in a session.',
  ].join(' ');
}
