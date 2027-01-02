import type { ReadTx } from '@heynixie/kernel';
import { toExactOptional } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { hasReworded } from '../decide/has-reworded.ts';
import { hasUrgentBrought } from '../decide/has-urgent-brought.ts';
import { markItems } from '../decide/mark-items.ts';
import { pickHoldUntilMs } from '../decide/pick-hold-until-ms.ts';
import { pickQuietHeld } from '../decide/pick-quiet-held.ts';
import { readHoldFacts } from '../decide/read-hold-facts.ts';
import { readSources } from '../decide/read-sources.ts';
import { readQuietEndMs } from '../settings/read-quiet-end-ms.ts';
import { parseCovers } from '../state/parse-notification-event.ts';
import { readBrowser } from '../state/read-browser.ts';
import { readKeys } from '../state/read-keys.ts';
import { readNotice } from '../state/read-notice.ts';
import { readRegistration } from '../state/read-registration.ts';
import { readToldCount } from '../state/read-told-count.ts';
import type {
  BrowserRow,
  CoveredItem,
  NoticeRow,
  NotificationsOptions,
  NotificationsScope,
  PushPayload,
  WaitingItem,
} from '../types.ts';
import { buildMessagePayload } from './build-message-payload.ts';
import { buildRingPayload } from './build-ring-payload.ts';
import { buildWaitingPayload } from './build-waiting-payload.ts';
import type { WebPush } from './post-web-push.ts';

interface QuietWait {
  readonly kind: 'quiet';
}

export type NextPush =
  | {
      readonly kind: 'push';
      readonly push: WebPush;
      readonly keyRef: string;

      // The count that it tells, or null for a message or a ring.
      readonly toldCount: number | null;
      readonly covers?: readonly CoveredItem[];

      // How often the browser had registered, to tell a late answer.
      readonly registrations: number;
    }
  | { readonly kind: 'off' | 'nothing' | 'held' }
  | QuietWait;

interface AskedPush {
  readonly noticeID: string;
  readonly browserID: string;
}

type Said =
  | {
      readonly kind: 'said';
      readonly payload: PushPayload;
      readonly toldCount: number | null;
      readonly covers?: readonly CoveredItem[];
      readonly timeToLiveSeconds: number;
    }
  | { readonly kind: 'nothing' | 'held' }
  | QuietWait;

// What to push now. It counts again and asks again whether to hold it, because a push can wait a long
// time for a busy push service or for nixie to start.
export async function readNextPush(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
  asked: AskedPush,
): Promise<NextPush> {
  const browser = await readBrowser(tx, 'browser_id', asked.browserID);
  const notice = await readNotice(tx, asked.noticeID);
  const keys = await readKeys(tx);

  if (browser === null || notice === null || keys === null || options.origin === null) {
    return { kind: 'off' };
  }

  const registration = await readRegistration(tx, browser);
  const isLive = await options.isSessionLive(tx.wired, browser.session_id);

  if (registration === null || !isLive) {
    return { kind: 'off' };
  }

  const origin = options.origin;

  const said = await match(notice.kind)
    .returnType<Promise<Said>>()
    .with('ring', () => readRing(tx, options, notice, origin))
    .with('count', () => readCount(tx, { options, notice, browser, origin }))
    .with('message', () => readMessage(tx, { options, notice, origin }))
    .exhaustive();

  return said.kind === 'said'
    ? {
        kind: 'push',
        push: {
          payload: said.payload,
          registration,
          timeToLiveSeconds: said.timeToLiveSeconds,
          publicKey: keys.public_key,
          origin: options.origin,
          nowMs: tx.nowMs,
        },
        keyRef: keys.key_ref,
        toldCount: said.toldCount,
        ...toExactOptional({ covers: said.covers }),
        registrations: browser.registrations,
      }
    : said;
}

async function readRing(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
  notice: NoticeRow,
  origin: string,
): Promise<Said> {
  invariant(
    notice.link !== null &&
      notice.ends_at_ms !== null &&
      notice.cause_type !== null &&
      notice.cause_id !== null,
    'a ring has a link, an end and a cause',
  );

  if (options.calls === undefined) {
    return { kind: 'nothing' };
  }

  const isRinging = await options.calls.isRinging(tx.wired, {
    type: notice.cause_type,
    id: notice.cause_id,
  });

  return isRinging
    ? {
        kind: 'said',
        payload: buildRingPayload(notice.link, origin),
        toldCount: null,
        timeToLiveSeconds: Math.max(0, Math.ceil((notice.ends_at_ms - tx.nowMs) / 1000)),
      }
    : { kind: 'nothing' };
}

interface CountParts {
  readonly options: NotificationsOptions;
  readonly notice: NoticeRow;
  readonly browser: BrowserRow;
  readonly origin: string;
}

const KEPT_FOR_SECONDS = 3600;

async function readCount(tx: ReadTx<NotificationsScope>, parts: CountParts): Promise<Said> {
  const later = await tx.db
    .selectFrom('notifications_pushes as push')
    .innerJoin('notifications_notices as notice', 'notice.notice_id', 'push.notice_id')
    .select('push.notice_id')
    .where('push.browser_id', '=', parts.browser.browser_id)
    .where('push.notice_seq', '>', parts.notice.seq)
    .where('notice.kind', '=', 'count')
    .limit(1)
    .executeTakeFirst();

  // A later notice says all that this one would, so the browser never buzzes for both.
  if (later !== undefined) {
    return { kind: 'nothing' };
  }

  const items = await readItems(tx, parts.options);

  // The worker reads the same sources, says that one throws, and tells you once it answers.
  if (items === null) {
    return { kind: 'held' };
  }

  const count = items.length;
  const isLoud = parts.notice.level === 'alert';

  // Counted without this notice, which another browser may have got already.
  const toldBefore = await readToldCount(tx, parts.notice.seq);

  const prior = isLoud ? undefined : await readEarlierCoverage(tx, parts);
  const isCountTold = toldBefore > 0 || (prior !== undefined && prior.length > 0);

  if (count === 0 && (isLoud || (!isCountTold && (parts.notice.told_count ?? 0) === 0))) {
    return { kind: 'nothing' };
  }

  const isSaid =
    prior?.length === count &&
    markItems(items, prior).every((item) => !item.isNew) &&
    !hasReworded(items, prior);

  if (isSaid) {
    return { kind: 'nothing' };
  }

  const hold = await readHoldFacts(tx, parts.options);

  const covers = parseCovers(parts.notice.covers).planned;

  const holdUntilMs = pickHoldUntilMs(hold, {
    level: parts.notice.level,
    isUrgent: hasUrgentBrought(items, covers),
    isCountTold,
  });

  if (holdUntilMs !== null) {
    return { kind: 'held' };
  }

  return {
    kind: 'said',
    payload: buildWaitingPayload({
      items,
      isLoud,
      origin: parts.origin,
    }),
    toldCount: count,
    ...toExactOptional({ covers: isLoud ? pickToldCovers(items, covers) : undefined }),
    timeToLiveSeconds: KEPT_FOR_SECONDS,
  };
}

async function readItems(
  tx: ReadTx<NotificationsScope>,
  options: NotificationsOptions,
): Promise<readonly WaitingItem[] | null> {
  try {
    const read = await readSources(tx.wired, options.sources);

    return read.items;
  } catch {
    return null;
  }
}

async function readEarlierCoverage(
  tx: ReadTx<NotificationsScope>,
  parts: CountParts,
): Promise<readonly CoveredItem[] | undefined> {
  const prior = await tx.db
    .selectFrom('notifications_pushes as push')
    .innerJoin('notifications_notices as notice', 'notice.notice_id', 'push.notice_id')
    .select('notice.covers')
    .where('push.browser_id', '=', parts.browser.browser_id)
    .where('push.notice_seq', '<', parts.notice.seq)
    .where('push.state', 'in', ['sent', 'failed'])
    .where('notice.kind', '=', 'count')
    .orderBy('push.notice_seq', 'desc')
    .limit(1)
    .executeTakeFirst();

  return prior === undefined
    ? undefined
    : parseCovers(prior.covers).delivered[parts.browser.browser_id];
}

function pickToldCovers(
  items: readonly WaitingItem[],
  covers: readonly CoveredItem[],
): readonly CoveredItem[] | undefined {
  const silent = items.filter((item) => item.level === 'silent');
  const addedSilent = markItems(silent, covers).some((item) => item.isNew);

  return addedSilent ? markItems(items, covers) : undefined;
}

// A phone that is off for the night still gets it.
const MESSAGE_KEPT_FOR_SECONDS = 24 * 3600;
const storedWords = z.object({ text: z.string() });

interface MessageParts {
  readonly options: NotificationsOptions;
  readonly notice: NoticeRow;
  readonly origin: string;
}

// The worker holds a new message through quiet hours. A later try asks again here, because quiet
// hours can start between two tries.
async function readMessage(tx: ReadTx<NotificationsScope>, parts: MessageParts): Promise<Said> {
  const notice = parts.notice;

  invariant(notice.link !== null && notice.event_id !== null, 'a message has a link and words');

  const read = await tx.readPayload(notice.event_id);

  if (read.kind !== 'present') {
    return { kind: 'nothing' };
  }

  const quietEndMs = await readQuietEndMs(tx, parts.options);

  const held = pickQuietHeld([notice], quietEndMs);

  if (held.untilMs !== null) {
    return { kind: 'quiet' };
  }

  return {
    kind: 'said',
    payload: buildMessagePayload({
      noticeID: notice.notice_id,
      text: storedWords.parse(read.payload).text,
      link: notice.link,
      origin: parts.origin,
    }),
    toldCount: null,
    timeToLiveSeconds: MESSAGE_KEPT_FOR_SECONDS,
  };
}
