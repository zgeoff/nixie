import type { Clock } from '@zgeoff/std';
import { systemClock, toSettledResult } from '@zgeoff/std';
import { z } from 'zod';
import type { LeavingRequest, ScanLeaving } from './types.ts';

const SCAN_LIMIT_MS = 30_000;
const NO_ANSWER = 'the scan did not answer';

// Chromium shares the forward's 64 connections with the scans.
const MAX_ACTIVE = 4;

export function makeLeavingScan(port: number, clock: Clock = systemClock): ScanLeaving {
  const waiting = new Set<(granted: boolean) => void>();

  let active = 0;

  return async (request) => {
    const controller = new AbortController();

    const slot = Promise.withResolvers<boolean>();

    const cancel = clock.schedule(() => {
      controller.abort();
      waiting.delete(slot.resolve);
      slot.resolve(false);
    }, SCAN_LIMIT_MS);

    if (active === MAX_ACTIVE) {
      waiting.add(slot.resolve);

      if (!(await slot.promise)) {
        return NO_ANSWER;
      }
    } else {
      active += 1;
    }

    try {
      return await readScan(port, request, clock, controller.signal);
    } catch {
      return NO_ANSWER;
    } finally {
      cancel();

      const next = waiting.values().next();

      if (next.done === true) {
        active -= 1;
      } else {
        waiting.delete(next.value);
        next.value(true);
      }
    }
  };
}

const MAX_BACKOFF_MS = 1000;

async function readScan(port: number, request: LeavingRequest, clock: Clock, signal: AbortSignal) {
  const body = JSON.stringify(request);
  let delayMs = 25;

  while (!signal.aborted) {
    const result = await toSettledResult(readVerdict(port, body, signal));

    if (result.status === 'fulfilled') {
      return signal.aborted ? NO_ANSWER : result.value;
    }

    if (!isDroppedConnection(result.reason)) {
      return NO_ANSWER;
    }

    await clock.sleep(delayMs, signal);

    delayMs = Math.min(MAX_BACKOFF_MS, delayMs * 2);
  }

  return NO_ANSWER;
}

const answerSchema = z.object({ rule: z.string().nullable() });

async function readVerdict(port: number, body: string, signal: AbortSignal) {
  const response = await fetch(`http://127.0.0.1:${String(port)}/scan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    redirect: 'error',
    keepalive: false,
    signal,
  });

  if (response.status !== 200) {
    if (response.body !== null) {
      await toSettledResult(response.body.cancel());
    }

    return `the scan answered ${String(response.status)}`;
  }

  const answer: unknown = await response.json();

  return answerSchema.parse(answer).rule;
}

function isDroppedConnection(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    (error.code === 'ECONNRESET' || error.code === 'EPIPE')
  );
}
