import type { GuestAsk } from '@heynixie/computer-wire';
import type { Clock } from '@zgeoff/std';
import { toSettledResult } from '@zgeoff/std';
import type { BankCheckWait } from '../browser/await-bank-check.ts';
import { awaitBankCheck } from '../browser/await-bank-check.ts';
import { awaitSettledPage } from '../browser/await-settled-page.ts';
import type { TabReply } from '../browser/build-stop.ts';
import { buildStop } from '../browser/build-stop.ts';
import type { Tab } from '../browser/types.ts';
import { readFrameFields } from '../page/read-frame-fields.ts';
import { toOrigin } from '../page/to-origin.ts';
import { readOwnWords } from './read-own-words.ts';

export interface LandingOptions {
  readonly signal: AbortSignal;
  readonly clock: Clock;

  // how long a bank's check gets to show
  readonly settleMs: number;
}

const QUIET_LIMIT_MS = 3000;
const CARD_PART = /(?:^|\s)cc-(?:number|exp|csc)/iu;

// Where a tab stands after a fill, once a bank's check over the page has ended or the time is up.
export async function readLanding(
  tab: Tab,
  ask: Extract<GuestAsk, { kind: 'read-landing' }>,
  options: LandingOptions,
): Promise<TabReply> {
  // a frame of the page's own site, or one that took the card, is no check of the bank's
  const known = [toOrigin(tab.page.url()), ...ask.paymentOrigins];

  const wait: BankCheckWait = {
    settleMs: options.settleMs,
    limitMs: ask.timeLimitMs,
    clock: options.clock,
    signal: options.signal,
  };

  const bankCheck = await awaitBankCheck(tab.page, known, wait);

  await awaitSettledPage(tab, QUIET_LIMIT_MS);

  if (tab.page.isClosed()) {
    return buildStop('gone');
  }

  // a form can put a password after the ? or the #
  const address = tab.page.url().replace(/[?#].*$/su, '');
  const origin = toOrigin(address);
  const documents = tab.documents;
  const wantsReceipt = bankCheck !== 'timeout' && ask.receiptOrigin === origin;
  const before = wantsReceipt ? await readReceipt(tab, origin) : null;

  const frames = await readFrameFields(tab.page.frames());

  const after = wantsReceipt ? await readReceipt(tab, origin) : null;

  // A shop can replace the checkout without navigating. Sample the fields again if its words changed.
  const current = before === after ? frames : await readFrameFields(tab.page.frames());
  const receipt = before === after || after === null ? after : await readReceipt(tab, origin);

  if (documents !== tab.documents || tab.page.isClosed() || toOrigin(tab.page.url()) !== origin) {
    return buildStop('changed');
  }

  const shown = current.flatMap((frame) =>
    frame.fields
      .filter((field) => field.isVisible)
      .map((field) => ({ origin: frame.origin, field })),
  );

  return {
    kind: 'landing',
    origin,
    address,
    hasMoved: tab.documents !== ask.page,
    hasPasswordField: shown.some(
      (one) => one.origin === origin && one.field.type?.toLowerCase() === 'password',
    ),
    hasCardField: shown.some((one) => CARD_PART.test(one.field.autocomplete ?? '')),
    bankCheck,
    ...(receipt !== null && receipt === after ? { text: receipt } : {}),
  };
}

async function readReceipt(tab: Tab, origin: string): Promise<string | null> {
  const read = await toSettledResult(readOwnWords(tab, origin));

  return read.status === 'fulfilled' ? read.value : null;
}
