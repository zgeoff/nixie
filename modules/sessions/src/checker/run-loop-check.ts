import type { Clock } from '@heynixie/clock';
import type { Logger } from '@heynixie/logger';
import type { ModelPrices } from '@heynixie/models';
import { buildCallCost } from '@heynixie/models';
import type { GuestCommand, Sandbox } from '@heynixie/sandbox';
import type { LoopHostFrame, ModelCallUsage } from '@heynixie/wire/loop';
import { match } from 'ts-pattern';
import { buildBoundedGuest } from '../loop/build-bounded-guest';
import type { RequestEnd } from '../loop/run-loop-request';
import { runLoopRequest } from '../loop/run-loop-request';
import type { StartLoopGuest } from '../loop/types';

export interface LoopCheck {
  readonly sandbox: Sandbox;
  readonly command: GuestCommand;
  readonly startGuest: StartLoopGuest;
  readonly frame: Extract<LoopHostFrame, { type: 'request' }>;

  // the profile's prices, or null when it has none
  readonly prices: ModelPrices | null;

  readonly clock: Clock;

  // runs once when the guest's stop ends with no confirmed exit
  readonly onAbandoned: () => void;

  readonly signal: AbortSignal;

  readonly log: Logger;
}

interface CheckMarks {
  spawnMs: number | null;
  replyMs: number | null;
  end: RequestEnd | null;
}

// Starts a guest for the check's one request and stops it once the request ends. It gives the
// answer's text parsed as JSON, or undefined for text that is not JSON, and throws when the request
// ended with no answer.
export async function runLoopCheck(check: LoopCheck): Promise<unknown> {
  const startedAt = performance.now();
  const readElapsedMs = () => Math.round(performance.now() - startedAt);
  const marks: CheckMarks = { spawnMs: null, replyMs: null, end: null };

  try {
    const started = await check.startGuest(check.sandbox, check.command);

    marks.spawnMs = readElapsedMs();

    const guest = buildBoundedGuest(started, {
      clock: check.clock,
      log: (event, fields) => {
        check.log(event, { request: check.frame.request, ...fields }, 'warn');
      },
      onAbandoned: check.onAbandoned,
    });

    try {
      marks.end = await runLoopRequest(guest, check.frame, {
        interrupt: new AbortController().signal,
        stop: check.signal,
        afterSend: () => Promise.resolve(),
        log: (event, fields) => {
          check.log(event, fields, 'warn');
        },
      });

      marks.replyMs = readElapsedMs();
    } finally {
      await guest.stop();
    }

    return toCheckOutput(marks.end);
  } finally {
    check.log('checker.timed', {
      request: check.frame.request,
      outcome: marks.end?.kind ?? (check.signal.aborted ? 'aborted' : 'error'),
      spawnMs: marks.spawnMs,
      replyMs: marks.replyMs,
      totalMs: readElapsedMs(),
      costUSD: buildCheckCost(marks.end, check.prices),
      ...pickEndFailure(marks.end),
    });
  }
}

// The text of an answer that ended normally, joined across its text blocks, parsed as JSON. An
// answer cut off or refused, and every other end of the request, throws, so the checker gives its
// "unsure" answer.
function toCheckOutput(end: RequestEnd): unknown {
  return match(end)
    .with({ kind: 'answer', frame: { stop: 'end' } }, (answer) =>
      parseJSONText(
        answer.frame.message.content
          .flatMap((block) => (block.type === 'text' ? [block.text] : []))
          .join(''),
      ),
    )
    .with({ kind: 'answer' }, (answer) => {
      throw new Error(`the check's answer stopped at ${answer.frame.stop}`);
    })
    .with({ kind: 'failed' }, (failed) => {
      throw new Error(`the check guest failed: ${failed.frame.error}: ${failed.frame.detail}`);
    })
    .with({ kind: 'guest_failed' }, (failed) => {
      throw new Error(`the check guest failed: ${failed.detail}`);
    })
    .with({ kind: 'aborted' }, () => {
      throw new Error('the check was aborted');
    })
    .exhaustive();
}

function parseJSONText(text: string): unknown {
  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return undefined;
  }
}

// The dollars of the usage the provider reported, at the profile's prices. A request whose end
// reported no usage counts nothing, and a profile with no prices gives null.
function buildCheckCost(end: RequestEnd | null, prices: ModelPrices | null): number | null {
  if (prices === null) {
    return null;
  }

  const usage = end === null ? null : pickEndUsage(end);

  return usage === null ? 0 : buildCallCost(usage, prices);
}

function pickEndUsage(end: RequestEnd): ModelCallUsage | null {
  return match(end)
    .with({ kind: 'answer' }, { kind: 'failed' }, (ended) => ended.frame.usage ?? null)
    .with({ kind: 'guest_failed' }, { kind: 'aborted' }, (ended) => ended.usage)
    .exhaustive();
}

// The error of a request that ended with no answer. Its detail is the guest's or the provider's free
// text, which the loop step keeps only in an erasable field, so the log leaves it out.
function pickEndFailure(end: RequestEnd | null): Readonly<Record<string, string>> {
  return match(end)
    .with({ kind: 'failed' }, (failed) => ({ error: failed.frame.error }))
    .with({ kind: 'guest_failed' }, () => ({ error: 'guest' }))
    .with({ kind: 'answer' }, { kind: 'aborted' }, null, () => ({}))
    .exhaustive();
}
