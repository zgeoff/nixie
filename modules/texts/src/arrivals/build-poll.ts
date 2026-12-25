import type { ReadTx, Worker, WorkerContext, WriteTx } from '@heynixie/kernel';
import type { OfferedTriggers } from '@heynixie/threads';
import { toSettledResult } from '@zgeoff/std';
import { NUMBER_KINDS, NUMBER_SUBJECT_TYPE, TEXT_KINDS, TEXT_SUBJECT_TYPE } from '../constants.ts';
import { readNumber } from '../state/read-number.ts';
import type {
  ArrivedText,
  ConnectedNumber,
  ProviderKeys,
  TextsOptions,
  TextsScope,
} from '../types.ts';
import { buildPollRetry } from './build-poll-retry.ts';
import type { PollRetry } from './build-poll-retry.ts';
import { isTextMatch } from './is-text-match.ts';
import { pickNewTexts } from './pick-new-texts.ts';
import type { TEXT_OFFERS } from './text-offers.ts';

// How far behind its place each poll looks, for a text that the provider lists late.
const LOOKS_BACK_MS = 24 * 60 * 60_000;
const LONGEST_SLEEP_MS = 60 * 60_000;

type Fire = OfferedTriggers<typeof TEXT_OFFERS>['fire'];

// Reads the texts that came to the connected number. New texts, what they wake and the poll's place go
// in one commit, so a crash leaves all of it for the next poll.
export function buildPoll(
  options: Pick<TextsOptions, 'provider' | 'pollIntervalMs'>,
  keys: Pick<ProviderKeys, 'seal'>,
  fire: Fire,
): Worker<TextsScope> {
  const provider = options.provider;

  // In memory, so a restart asks at once. A key that you connect since starts the wait again.
  const state: { retry: PollRetry | null } = { retry: null };

  const listArrived = (
    context: WorkerContext<TextsScope>,
    number: ConnectedNumber,
  ): Promise<readonly ArrivedText[]> =>
    provider.listArrived(
      {
        network: context.network,
        signal: context.signal,
        secret: keys.seal(number.secretRef),
        accountID: number.accountID,
      },
      {
        number: number.number,
        sinceMs: Math.max(number.startsAtMs, number.placeMs - LOOKS_BACK_MS),
      },
    );

  const pollOnce = async (
    context: WorkerContext<TextsScope>,
    number: ConnectedNumber,
  ): Promise<void> => {
    const listed = await listArrived(context, number);

    if (listed.length > 0) {
      await context.write((tx) => writeArrivals(tx, listed, { number, fire }));
    }
  };

  return {
    name: 'poll',
    everyMs: LONGEST_SLEEP_MS,
    runsWhileHeld: 'only-a-pause',
    wakesOn: { kinds: [NUMBER_KINDS.connected] },
    reaches: async (tx) => {
      const number = await readNumber(tx);

      return number === null ? [] : [{ origin: provider.origin, coveredBy: number.connectedBy }];
    },
    work: async (context) => {
      const number = await context.read((tx) => readNumber(tx));

      if (number === null) {
        state.retry = null;

        return { nextAtMs: null };
      }

      const earlier = state.retry?.connectedBy === number.connectedBy ? state.retry : null;

      if (earlier !== null && earlier.retryAtMs > context.atMs) {
        return { nextAtMs: earlier.retryAtMs, isStillFailing: true };
      }

      const polled = await toSettledResult(pollOnce(context, number));

      if (polled.status === 'fulfilled') {
        state.retry = null;

        return { nextAtMs: context.atMs + options.pollIntervalMs };
      }

      state.retry = buildPollRetry(earlier, {
        connectedBy: number.connectedBy,
        nowMs: context.atMs,
      });

      return { nextAtMs: state.retry.retryAtMs, failures: [polled.reason] };
    },
  };
}

interface ArrivalParts {
  // The number as it was when the poll began.
  readonly number: ConnectedNumber;
  readonly fire: Fire;
}

async function writeArrivals(
  tx: WriteTx<TextsScope>,
  listed: readonly ArrivedText[],
  parts: ArrivalParts,
): Promise<void> {
  const number = await readNumber(tx);

  // You disconnected it while the poll was out.
  if (number?.numberID !== parts.number.numberID) {
    return;
  }

  const fresh = pickNewTexts(listed, {
    startsAtMs: number.startsAtMs,
    providerIDs: await readKnownIDs(tx, listed),
  });

  for (const text of fresh) {
    await writeArrival(tx, text, parts);
  }

  const placeMs = Math.max(number.placeMs, ...fresh.map((text) => text.receivedAtMs));

  if (placeMs > number.placeMs) {
    await tx.append({
      kind: NUMBER_KINDS.polled,
      subject: { type: NUMBER_SUBJECT_TYPE, id: number.numberID },
      clear: { placeMs },
    });
  }
}

async function readKnownIDs(
  tx: Pick<ReadTx<TextsScope>, 'db'>,
  listed: readonly ArrivedText[],
): Promise<ReadonlySet<string>> {
  const rows = await tx.db
    .selectFrom('texts_texts')
    .select('provider_id')
    .where('direction', '=', 'in')
    .where(
      'provider_id',
      'in',
      listed.map((text) => text.providerID),
    )
    .execute();

  return new Set(rows.flatMap((row) => (row.provider_id === null ? [] : [row.provider_id])));
}

// An older text, such as one from before an outage, is kept and wakes nobody.
const WAKES_WITHIN_MS = 60 * 60_000;

async function writeArrival(
  tx: WriteTx<TextsScope>,
  text: ArrivedText,
  parts: ArrivalParts,
): Promise<void> {
  const subject = tx.newSubject(TEXT_SUBJECT_TYPE);

  await tx.append({
    kind: TEXT_KINDS.arrived,
    subject,
    clear: {
      providerID: text.providerID,
      receivedAtMs: text.receivedAtMs,
      numberID: parts.number.numberID,
    },
    payload: { from: text.from, body: text.body },
    copies: [],
  });

  if (text.receivedAtMs < tx.nowMs - WAKES_WITHIN_MS) {
    return;
  }

  await parts.fire(tx.wired, 'arrived', {
    fromMs: text.receivedAtMs,

    // The end of the time that the text was stamped with, so a wait that was set within it hears it.
    atMs: text.receivedAtMs + text.precisionMs - 1,
    uses: [{ type: NUMBER_SUBJECT_TYPE, id: parts.number.numberID }],
    isMatch: (match) => isTextMatch(match, text),
    message: {
      key: text.providerID,
      value: { textID: subject.id, from: text.from, body: text.body },
      copies: [subject],
    },
  });
}
