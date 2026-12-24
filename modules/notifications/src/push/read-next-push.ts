import type { ReadTx } from '@heynixie/kernel';
import invariant from 'tiny-invariant';
import { pickHoldUntilMs } from '../decide/pick-hold-until-ms.ts';
import { readHoldFacts } from '../decide/read-hold-facts.ts';
import { readSources } from '../decide/read-sources.ts';
import { readBrowser } from '../state/read-browser.ts';
import { readKeys } from '../state/read-keys.ts';
import { readNotice } from '../state/read-notice.ts';
import { readRegistration } from '../state/read-registration.ts';
import type {
  BrowserRow,
  NoticeRow,
  NotificationsOptions,
  NotificationsScope,
  PushPayload,
} from '../types.ts';
import { buildCountPayload } from './build-count-payload.ts';
import { buildRingPayload } from './build-ring-payload.ts';
import type { WebPush } from './post-web-push.ts';

export type NextPush =
  | {
      readonly kind: 'push';
      readonly push: WebPush;
      readonly keyRef: string;

      // What the browser shows once it has it, or null for a ring.
      readonly shownCount: number | null;

      // How often the browser had registered, to tell a late answer.
      readonly registrations: number;
    }
  | { readonly kind: 'off' | 'nothing' | 'held' };

interface AskedPush {
  readonly noticeID: string;
  readonly browserID: string;
}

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

  const said =
    notice.kind === 'ring'
      ? await readRing(tx, options, notice, options.origin)
      : await readCount(tx, { options, notice, browser, origin: options.origin });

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
        shownCount: said.shownCount,
        registrations: browser.registrations,
      }
    : said;
}

type Said =
  | {
      readonly kind: 'said';
      readonly payload: PushPayload;
      readonly shownCount: number | null;
      readonly timeToLiveSeconds: number;
    }
  | { readonly kind: 'nothing' | 'held' };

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
        shownCount: null,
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

  const read = await readSources(tx.wired, parts.options.sources);

  const count = read.items.length;
  const shownCount = parts.browser.shown_count ?? 0;
  const isLoud = parts.notice.level === 'alert';

  if (isLoud ? count === 0 : count === shownCount) {
    return { kind: 'nothing' };
  }

  const hold = await readHoldFacts(tx, parts.options);

  const holdUntilMs = pickHoldUntilMs(hold, {
    level: parts.notice.level,
    isUrgent: parts.notice.is_urgent === 1,
    showsCount: shownCount > 0,
  });

  if (holdUntilMs !== null) {
    return { kind: 'held' };
  }

  return {
    kind: 'said',
    payload: buildCountPayload({
      count,
      isLoud,
      pages: read.waiting.map((one) => one.page),
      hidesCount: await parts.options.hasLock(tx.wired, parts.browser.session_id),
      origin: parts.origin,
    }),
    shownCount: count,
    timeToLiveSeconds: KEPT_FOR_SECONDS,
  };
}
