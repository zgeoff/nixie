import type { ServiceContext, WiredTx, WorkerContext, WriteTx } from '@heynixie/kernel';
import { toSettledResult } from '@zgeoff/std';
import invariant from 'tiny-invariant';
import type { GuestUse, ModelEvent, PricedRequest } from '../../types.ts';
import type { BuiltLoop } from '../build-loop-feature.ts';
import { createGuestHolder } from '../service/create-guest-holder.ts';
import { openChosenProvider } from '../service/open-chosen-provider.ts';
import type { ChosenModel, LoopServiceOptions } from '../service/types.ts';
import type { AskRow } from '../state/types.ts';
import { waitForAbort } from '../turn/wait-for-abort.ts';
import type { LoopScope } from '../types.ts';
import {
  AGENT_ASK_TYPE,
  ASK_KINDS,
  ASK_LIMIT_MS,
  ASK_WORK,
  CUT_USAGE_WAIT_MS,
  DEFAULT_ASKS_AT_ONCE,
} from './constants.ts';
import { createAskSlots } from './create-ask-slots.ts';
import { createLiveAsk } from './create-live-ask.ts';
import type { AskCut, LiveAsk } from './create-live-ask.ts';
import { pickAskEnd } from './pick-ask-end.ts';
import type { LastEvent, PickedAskEnd } from './pick-ask-end.ts';
import { toAskKey } from './to-ask-key.ts';
import type { Answered, Ask, NoAnswer } from './types.ts';
import { writeAskEnd } from './write-ask-end.ts';

export interface AskerParts<Profile> {
  readonly options: Pick<LoopServiceOptions<Profile>, 'harness' | 'model' | 'scrubber'>;
  readonly guest: GuestUse | null;
  readonly loop: Pick<BuiltLoop, 'runPort'>;
  readonly context: ServiceContext;

  // It never throws.
  readonly tellPriced: (wired: WiredTx, end: PricedRequest) => Promise<void>;
}

export interface Asker {
  readonly ask: (feature: string, ask: Ask) => Promise<Answered>;

  // Cuts each ask that was out while something was forgotten, and ends each one that an earlier run of
  // nixie left open.
  readonly runUpkeep: (context: WorkerContext<LoopScope>) => Promise<void>;
}

interface PlacedAsk<Profile> {
  readonly feature: string;
  readonly ask: Ask;
  readonly chosen: ChosenModel<Profile>;
  readonly live: LiveAsk;
}

interface SeenEvent {
  last: LastEvent;
}

// Sends each ask as one request with no tools and no thread, a few at a time.
export function createAsker<Profile>(parts: AskerParts<Profile>): Asker {
  const context = parts.context;
  const guest = parts.guest;
  const options = parts.options;
  const slots = createAskSlots(options.model.asks?.atOnce ?? DEFAULT_ASKS_AT_ONCE);

  const liveAsks = new Set<LiveAsk>();

  const write = <T>(work: (tx: WriteTx<LoopScope>) => Promise<T>): Promise<T> =>
    context.write((tx) => parts.loop.runPort(tx.wired, work));

  const readModel = (feature: string, role: string): Promise<ChosenModel<Profile> | null> => {
    const asks = options.model.asks;

    return asks === undefined || options.harness === null
      ? Promise.resolve(null)
      : context.read((tx) => asks.readModel(tx.wired, feature, role));
  };

  // Runs an ask whose place has come, for a minute at most.
  const runPlaced = async (feature: string, ask: Ask, sinceSeq: number): Promise<Answered> => {
    const live = createLiveAsk(sinceSeq, ask.signal);

    const over = new AbortController();

    const cutWhenLate = async (): Promise<void> => {
      await context.clock.sleep(ASK_LIMIT_MS, over.signal);

      if (!over.signal.aborted) {
        live.cut('silent');
      }
    };

    liveAsks.add(live);
    void toSettledResult(cutWhenLate());

    try {
      const chosen = await readModel(feature, ask.role);

      return chosen === null
        ? buildNone('no-model')
        : await runChosen({ feature, ask, chosen, live });
    } catch (error) {
      const cut = live.readCut();

      // Once nixie stops, the store refuses the write that would end the ask, and the next start ends it.
      if (cut === null) {
        throw error;
      }

      return buildNone(toReason(cut));
    } finally {
      liveAsks.delete(live);
      live.close();
      over.abort();
    }
  };

  const runChosen = async (placed: PlacedAsk<Profile>): Promise<Answered> => {
    const ask = placed.ask;
    const chosen = placed.chosen;
    const live = placed.live;
    const guests = createGuestHolder(guest);
    const harness = options.harness;

    invariant(harness !== null, 'an ask goes out only on a model that is set');

    const opening: { isOver: boolean; guest: Promise<unknown> } = {
      isOver: true,
      guest: Promise.resolve(),
    };

    const waitForGuest = async (box: Promise<unknown>): Promise<void> => {
      await toSettledResult(box);

      opening.isOver = true;
    };

    const opened = await openChosenProvider(chosen, {
      harness,
      openGuest: (key, signal) => {
        const box = guests.open(key, signal);

        opening.isOver = false;
        opening.guest = waitForGuest(box);

        return box;
      },
      openNetwork: () =>
        context.openNetwork({
          feature: chosen.owner ?? placed.feature,
          work: ASK_WORK,
          reaches: chosen.reaches,
          signal: live.signal,
        }),
      tellSent: null,
    });

    if (opened.kind === 'refused') {
      return buildNone('no-model');
    }

    try {
      const row = await write((tx) => writeStart(tx, placed));

      if (row === null) {
        return buildNone('forgotten');
      }

      const stream = opened.provider.stream(
        {
          cacheKey: toAskKey(row.request_id),
          system: options.scrubber.scrubText(ask.system),
          tools: [],
          messages: [{ role: 'user', text: options.scrubber.scrubText(ask.prompt) }],
          maxTokens: ask.maxTokens,
        },
        live.signal,
      );

      const last = await waitForLastEvent(stream, live);

      const picked = pickAskEnd(
        last,
        live.readCut(),
        (text) => options.scrubber.scanText(text, { shapes: false }) !== null,
      );

      const isOpen = opening.isOver;

      // Before the end is recorded, so no forget fits between that commit and the answer.
      if (isOpen) {
        await toSettledResult(guests.close());
      }

      const answered = await writeEnd(row, picked, live);

      if (!isOpen) {
        void removeLateGuest(opening.guest, row.request_id);
      }

      return answered;
    } finally {
      opened.close();
    }
  };

  // The ask has its ID before its start commits, so the upkeep never takes it for one left behind.
  const writeStart = async (
    tx: WriteTx<LoopScope>,
    placed: PlacedAsk<Profile>,
  ): Promise<AskRow | null> => {
    const lastForgetSeq = await tx.readLastForgetSeq();

    if (lastForgetSeq !== placed.live.sinceSeq) {
      return null;
    }

    const requestID = tx.newID();

    const named = {
      feature: placed.feature,
      role: placed.ask.role,
      provider: placed.chosen.provider,
      model: placed.chosen.model,
    };

    placed.live.requestID = requestID;

    const event = await tx.append({
      kind: ASK_KINDS.started,
      subject: { type: AGENT_ASK_TYPE, id: requestID },
      clear: { ...named, requestID },
      payload: {},
    });

    return {
      ...named,
      request_id: requestID,
      started_at_ms: event.atMs,
      started_seq: event.seq,
    };
  };

  // Waits for the end of the stream. One that was cut may still tell what it used, for a moment.
  const waitForLastEvent = async (
    stream: AsyncIterable<ModelEvent>,
    live: LiveAsk,
  ): Promise<LastEvent> => {
    const over = new AbortController();

    const seen: SeenEvent = { last: null };

    const waitPastCut = async (): Promise<void> => {
      await waitForAbort(live.signal);

      await context.clock.sleep(CUT_USAGE_WAIT_MS, over.signal);
    };

    try {
      await Promise.race([readLastEvent(stream, seen), waitPastCut()]);

      return seen.last;
    } finally {
      over.abort();
    }
  };

  // Looks for a forget once more in the commit that ends the ask, so an answer is given only when
  // nothing was forgotten since the ask began.
  const writeEnd = async (row: AskRow, picked: PickedAskEnd, live: LiveAsk): Promise<Answered> => {
    const isKept = await write(async (tx) => {
      const lastForgetSeq = await tx.readLastForgetSeq();

      const isForgotten = picked.text !== null && lastForgetSeq !== live.sinceSeq;
      const forgotten = { outcome: 'forgotten' } as const;

      await writeAskEnd(tx, { ...picked, ...(isForgotten ? forgotten : {}), ask: row }, parts);

      return !isForgotten;
    });

    if (!isKept) {
      return buildNone('forgotten');
    }

    return picked.outcome === 'answered'
      ? { kind: 'answered', text: picked.text }
      : buildNone(picked.outcome);
  };

  // A sandbox that was still being made when its ask ended goes as soon as it is there.
  const removeLateGuest = async (opening: Promise<unknown>, requestID: string): Promise<void> => {
    await opening;

    const removed = await toSettledResult(
      write(async (tx) => {
        await guest?.remove(tx.wired, toAskKey(requestID));
      }),
    );

    if (removed.status === 'rejected') {
      context.log('agent.ask_sandbox_left', { requestID }, 'warn');
    }
  };

  const writeLeftEnd = async (tx: WriteTx<LoopScope>, row: AskRow): Promise<void> => {
    await writeAskEnd(
      tx,
      {
        ask: row,
        outcome: 'interrupted',
        error: null,
        usage: null,
        isFree: false,
      },
      parts,
    );
  };

  return {
    ask: async (feature, ask) => {
      const sinceSeq = await (ask.lastForgetSeq ?? context.read((tx) => tx.readLastForgetSeq()));
      const release = await slots.take(ask.signal);

      if (release === null) {
        return buildNone('stopped');
      }

      try {
        return await runPlaced(feature, ask, sinceSeq);
      } finally {
        release();
      }
    },
    runUpkeep: async (worker) => {
      const lastForgetSeq = await worker.read((tx) => tx.readLastForgetSeq());

      for (const live of liveAsks) {
        if (live.sinceSeq !== lastForgetSeq) {
          live.cut('forgotten');
        }
      }

      await worker.write(async (tx) => {
        const rows = await tx.db.selectFrom('agent_asks').selectAll().execute();

        const liveIDs = new Set([...liveAsks].map((live) => live.requestID));

        for (const row of rows.filter((candidate) => !liveIDs.has(candidate.request_id))) {
          await writeLeftEnd(tx, row);
        }
      });
    },
  };
}

function buildNone(reason: NoAnswer): Answered {
  return { kind: 'none', reason };
}

function toReason(cut: AskCut): NoAnswer {
  return cut === 'silent' ? 'failed' : cut;
}

// Notes the answer or the failure that ends a stream, and nothing for a stream that throws or ends
// with neither. The note comes first, because a provider may take a while to tidy up after its end.
async function readLastEvent(stream: AsyncIterable<ModelEvent>, seen: SeenEvent): Promise<void> {
  try {
    for await (const event of stream) {
      if (event.kind === 'answer' || event.kind === 'failed') {
        seen.last = event;

        return;
      }
    }
  } catch {
    // The ask ends as failed.
  }
}
