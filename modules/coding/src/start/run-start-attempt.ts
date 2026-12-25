import { SendRefusedError } from '@heynixie/kernel';
import type { AttemptContext } from '@heynixie/kernel';
import { match } from 'ts-pattern';
import { runServiceCall } from '../call/run-service-call.ts';
import type { CallParts } from '../call/run-service-call.ts';
import { CODING_KINDS } from '../constants.ts';
import { startPayload } from '../record/start-payload.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { readKeptWords } from '../state/read-kept-words.ts';
import { readSession } from '../state/read-session.ts';
import type { CodingScope, ConnectedService, ServiceReply, SessionState } from '../types.ts';
import type { StartIntent } from './start-intent.ts';

// The session as the service answered, and the place in its trail just before the start.
export interface StartedSession {
  readonly externalID: string;
  readonly state: SessionState;
  readonly target: string;
  readonly cursor: string;
}

type Context = AttemptContext<CodingScope>;

export function runStartAttempt(
  context: Context,
  parts: CallParts,
  intent: StartIntent,
): Promise<StartedSession> {
  return match(intent)
    .with({ kind: 'start' }, (start) => runStart(context, parts, start))
    .with({ kind: 'join' }, (join) => runJoin(context, parts, join))
    .exhaustive();
}

const STOPPED_EARLY = 'The session was stopped before it began.';

type Intent<Kind extends StartIntent['kind']> = Extract<StartIntent, { kind: Kind }>;

async function runStart(
  context: Context,
  parts: CallParts,
  intent: Intent<'start'>,
): Promise<StartedSession> {
  const kept = await context.read(async (tx) => ({
    session: await readSession(tx, intent.codingID),
    words: await readKeptWords(tx, intent.wordsID, startPayload),
  }));

  const words = kept.words;

  if (words === null) {
    throw new SendRefusedError('The session was forgotten before it began.', {
      changed: 'nothing',
    });
  }

  const keptCursor = kept.session?.cursor ?? null;

  // A kept place means that an earlier attempt may have started the session. This one then goes out
  // even after a stop, because the repeat is how nixie learns which session to stop.
  if (keptCursor === null && kept.session?.is_stop_wanted === 1) {
    throw new SendRefusedError(STOPPED_EARLY, { changed: 'nothing' });
  }

  const cursor = await readStartCursor(context, parts, intent.codingID, keptCursor);

  try {
    const started = await runServiceCall(context, parts, (called) => {
      // A repeat goes out to a machine that you took off since, as after a stop.
      const target = keptCursor === null ? intent.target : null;
      const refusal = pickServiceRefusal(called.connected, intent, target);

      const brief = {
        name: words.name,
        prompt: words.brief,
        repo: words.repo,
        target: intent.target,
        agent: intent.agent,
        model: intent.model,
      };

      return refusal === null
        ? called.service.start(called.line, brief, context.key)
        : Promise.resolve(refusal);
    });

    if (started.kind === 'missing') {
      throw new SendRefusedError('The coding service has no such machine or agent.', {
        changed: 'nothing',
      });
    }

    return {
      externalID: started.value.sessionID,
      state: started.value.state,
      target: intent.target,
      cursor,
    };
  } catch (error) {
    // A refused start spends its place. One that an earlier attempt took stays, because that attempt
    // may have gone.
    if (error instanceof SendRefusedError && keptCursor === null) {
      await context.write((tx) =>
        writeCodingEvent(tx, {
          kind: CODING_KINDS.startTried,
          sessionID: intent.codingID,
          clear: { cursor: null },
        }),
      );
    }

    throw error;
  }
}

// The place is kept before the start leaves, so a repeat after a crash misses no early event.
async function readStartCursor(
  context: Context,
  parts: CallParts,
  codingID: string,
  keptCursor: string | null,
): Promise<string> {
  if (keptCursor !== null) {
    return keptCursor;
  }

  const cursor = await readCursor(context, parts);

  await context.write(async (tx) => {
    const session = await readSession(tx, codingID);

    // The stop came while the service was asked for the place.
    if (session?.is_stop_wanted === 1) {
      throw new SendRefusedError(STOPPED_EARLY, { changed: 'nothing' });
    }

    await writeCodingEvent(tx, {
      kind: CODING_KINDS.startTried,
      sessionID: codingID,
      clear: { cursor },
    });
  });

  return cursor;
}

async function readCursor(context: Context, parts: CallParts): Promise<string> {
  const read = await runServiceCall(context, parts, (called) =>
    called.service.readCursor(called.line),
  );

  if (read.kind === 'missing') {
    throw new SendRefusedError('The coding service has no event trail.', { changed: 'nothing' });
  }

  return read.value;
}

type Refused = Extract<ServiceReply<never>, { kind: 'refused' }>;

// Why this service may not get the call now, or null when it may. You can connect another service, or
// take a machine off, while a send waits.
function pickServiceRefusal(
  connected: ConnectedService,
  intent: Pick<StartIntent, 'serviceID'>,
  target: string | null,
): Refused | null {
  if (connected.serviceID !== intent.serviceID) {
    return { kind: 'refused', reason: 'another service was connected since', canClear: false };
  }

  return target === null || connected.targets.includes(target)
    ? null
    : { kind: 'refused', reason: 'nixie may not use its machine', canClear: false };
}

// Sends the session nothing. The place is taken before the look, so nothing in between is missed.
async function runJoin(
  context: Context,
  parts: CallParts,
  intent: Intent<'join'>,
): Promise<StartedSession> {
  const cursor = await readCursor(context, parts);

  const read = await runServiceCall(context, parts, async (called) => {
    const refusal = pickServiceRefusal(called.connected, intent, null);

    if (refusal !== null) {
      return refusal;
    }

    const reply = await called.service.read(called.line, intent.externalID, {
      prompt: false,
      turns: 0,
    });

    const target = reply.kind === 'ok' ? reply.value.target : null;

    return pickServiceRefusal(called.connected, intent, target) ?? reply;
  });

  if (read.kind === 'missing' || read.value.state === 'ended') {
    throw new SendRefusedError('The coding session has ended.', { changed: 'nothing' });
  }

  if (read.value.state === 'gone') {
    throw new SendRefusedError('The coding session is out of reach.', { changed: 'nothing' });
  }

  return {
    externalID: intent.externalID,
    state: read.value.state,
    target: read.value.target,
    cursor,
  };
}
