import { done, field, refuse } from '@heynixie/kernel';
import type { ActionOrigin, Operation, ReadTx } from '@heynixie/kernel';
import { findAskingThread } from '@heynixie/threads';
import invariant from 'tiny-invariant';
import { P, match } from 'ts-pattern';
import { z } from 'zod';
import { pickTries } from '../call/pick-tries.ts';
import { probeIsConnected } from '../connection/probe-is-connected.ts';
import { toContacts } from '../connection/to-contacts.ts';
import {
  CHANGES_CODING,
  CODING_KINDS,
  KEY_WINDOW_MS,
  SEND_WAIT_MS,
  SESSION_SUBJECT_TYPE,
} from '../constants.ts';
import { writeCodingEvent } from '../record/write-coding-event.ts';
import { codingRefusal } from '../refusals/coding-refusal.ts';
import type { CodingRefusal } from '../refusals/coding-refusal.ts';
import { describeCodingRefusal } from '../refusals/describe-coding-refusal.ts';
import { readService } from '../state/read-service.ts';
import { readSessionWords } from '../state/read-session-words.ts';
import { readSession } from '../state/read-session.ts';
import type { CodingParts, CodingScope, ConnectedService, SessionRow } from '../types.ts';
import { buildStartInput } from './build-start-input.ts';
import type { StartInput } from './build-start-input.ts';
import { parseRepository } from './parse-repository.ts';
import { runStartAttempt } from './run-start-attempt.ts';
import type { StartedSession } from './run-start-attempt.ts';
import { startIntent } from './start-intent.ts';
import type { StartIntent } from './start-intent.ts';
import { writeStartOutcome } from './write-start-outcome.ts';

const startOutput = z.object({
  codingID: field.id(SESSION_SUBJECT_TYPE),
  state: z.enum(['running', 'waiting', 'idle', 'ended', 'gone']),
});

type StartOutput = z.infer<typeof startOutput>;

const DESCRIPTION = [
  'Starts a coding session, in which a coding agent works on a repository, or joins one that runs already.',
  'Use it when {{ owner.name }} wants code written or changed in a repository.',
  'Give repo for a new session, or session to join one that coding_find_sessions found.',
  'The events in watch wake you as it works.',
  'Read it with coding_read, and change its course with coding_steer.',
].join(' ');

// A new session or one to join, as one action with one card. The session shows from the moment the
// action applies, before the service has it.
export function buildStart(
  parts: CodingParts,
): Operation<
  CodingScope,
  StartInput,
  StartOutput,
  CodingRefusal,
  undefined,
  StartIntent,
  StartedSession
> {
  return {
    description: DESCRIPTION,
    input: buildStartInput(parts.settings),
    content: ['name', 'brief'],
    output: startOutput,
    refusal: codingRefusal,
    describeRefusal: describeCodingRefusal,
    isOffered: probeIsConnected,
    check: async (input, tx) => {
      const plan = await readPlan(tx, input);

      return plan.kind === 'refused' ? refuse(plan.refusal) : undefined;
    },
    impact: async (input, tx) => {
      const service = await readService(tx);

      const common = { ...CHANGES_CODING, contacts: toContacts(service), price: 0 };

      if (input.session !== undefined) {
        const session = { type: SESSION_SUBJECT_TYPE, id: input.session };

        return {
          ...common,
          destinations: [{ kind: 'coding-session', id: input.session }],
          uses: [session],
        };
      }

      const repository = parseRepository(input.repo?.url ?? '');

      invariant(repository.kind === 'parsed', 'the input holds an address with a host');

      return {
        ...common,
        destinations: [{ kind: 'repository-host', id: repository.host }],
        uses: [],
      };
    },
    describe: (input, tx) => readStartCard(tx, input),
    apply: async (tx, input) => {
      const plan = await readPlan(tx, input);

      const threadID = findAskingThread(tx.action.cause);

      return match(plan)
        .with({ kind: 'refused' }, (no) => refuse(no.refusal))
        .with({ kind: 'join' }, async (join) => {
          const codingID = join.session.session_id;

          const wordsID = await writeCodingEvent(tx, {
            kind: CODING_KINDS.wordsKept,
            sessionID: codingID,
            clear: {},
            payload: { name: input.name, brief: input.brief },
          });

          return tx.send({
            kind: 'join',
            codingID,
            serviceID: join.service.serviceID,
            externalID: join.externalID,
            wordsID,
            threadID,
            watched: [...new Set(input.watch ?? parts.settings.wakeJoined)],
          });
        })
        .with({ kind: 'start' }, async (start) => {
          const repo = input.repo;

          invariant(repo !== undefined, 'a start names its repository');

          const session = tx.newSubject(SESSION_SUBJECT_TYPE);

          const details = {
            threadID,
            target: start.target,
            agent: input.agent ?? start.service.agent,
            model: input.model ?? null,
            watched: [...new Set(input.watch ?? parts.settings.wakeStarted)],
          };

          const wordsID = await writeCodingEvent(tx, {
            kind: CODING_KINDS.startBegan,
            sessionID: session.id,
            clear: { actionID: tx.action.id, ...details },
            payload: { name: input.name, brief: input.brief, repo: { ...repo } },
          });

          return tx.send({
            kind: 'start',
            codingID: session.id,
            serviceID: start.service.serviceID,
            wordsID,
            ...details,
          });
        })
        .exhaustive();
    },
    send: {
      intent: startIntent,
      retry: { kind: 'with-key', windowMs: KEY_WINDOW_MS },
      waitMs: SEND_WAIT_MS,
      tries: pickTries,
      attempt: (intent, context) => runStartAttempt(context, parts, intent),
      record: async (tx, intent, outcome) => {
        const recorded = await writeStartOutcome(tx, intent, outcome);

        return match(recorded)
          .with({ kind: 'bound' }, (bound) =>
            done({ codingID: bound.codingID, state: bound.state }),
          )
          .with({ kind: 'already-followed' }, () => refuse({ kind: 'already-followed' } as const))
          .with({ kind: P.union('failed', 'lost') }, () => {})
          .exhaustive();
      },
    },
  };
}

type Planned =
  | { readonly kind: 'start'; readonly service: ConnectedService; readonly target: string }
  | {
      readonly kind: 'join';
      readonly service: ConnectedService;
      readonly session: SessionRow;
      readonly externalID: string;
    }
  | { readonly kind: 'refused'; readonly refusal: CodingRefusal };

async function readPlan(
  tx: ReadTx<CodingScope> & { readonly action?: ActionOrigin },
  input: StartInput,
): Promise<Planned> {
  const service = await readService(tx);

  if (service === null) {
    return { kind: 'refused', refusal: { kind: 'no-service' } };
  }

  if (input.session === undefined) {
    const target = input.target ?? service.targets[0] ?? '';

    return service.targets.includes(target)
      ? { kind: 'start', service, target }
      : {
          kind: 'refused',
          refusal: { kind: 'unlisted-target', target, targets: [...service.targets] },
        };
  }

  const session = await readSession(tx, input.session);

  if (session === null || session.external_id === null) {
    return { kind: 'refused', refusal: { kind: 'unknown-session' } };
  }

  if (session.is_followed === 1) {
    return { kind: 'refused', refusal: { kind: 'already-followed' } };
  }

  return session.state === 'ended'
    ? { kind: 'refused', refusal: { kind: 'has-ended' } }
    : { kind: 'join', service, session, externalID: session.external_id };
}

async function readStartCard(tx: ReadTx<CodingScope>, input: StartInput) {
  const service = await readService(tx);

  const brief = { label: 'Brief', value: input.brief };

  if (input.session !== undefined) {
    const session = await readSession(tx, input.session);

    const words = session === null ? null : await readSessionWords(tx, [session]);

    return {
      sentence: `Join a coding session as ${input.name}`,
      fields: [
        { label: 'Session', value: words?.get(input.session)?.name ?? 'unknown' },
        { label: 'Machine', value: session?.target ?? 'unknown' },
        { label: 'State', value: session?.state ?? 'unknown' },
        brief,
      ],
    };
  }

  const agent = input.agent ?? service?.agent ?? null;

  return {
    sentence: `Start a coding session, ${input.name}`,
    fields: [
      { label: 'Repository', value: input.repo?.url ?? '' },
      { label: 'Branch, tag or commit', value: input.repo?.ref ?? '' },
      { label: 'Machine', value: input.target ?? service?.targets[0] ?? '' },
      ...(agent === null ? [] : [{ label: 'Agent', value: agent }]),
      ...(input.model === undefined ? [] : [{ label: 'Model', value: input.model }]),
      brief,
    ],
  };
}
