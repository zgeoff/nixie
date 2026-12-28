import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { JsonObject } from '../../core-tier/types.ts';
import { defineFeature } from '../../feature-kit/define-feature.ts';
import type {
  FinalOutcome,
  ProbeContext,
  ProbeResult,
  RetryRule,
  SendTimes,
  WhenUnknown,
} from '../../types.ts';
import type { Lane } from '../types.ts';

interface WireIntent {
  readonly text: string;
  readonly office: string;
}

// What a wire declares about its send, each left out as a feature leaves it out.
export interface WireTerms {
  readonly changesData?: boolean;
  readonly retry?: RetryRule;
  readonly timeLimitMs?: number;
  readonly settlesWithinMs?: number;
  readonly whenUnknown?: WhenUnknown;
  readonly runsWhileHeld?: true;
  readonly tries?: (intent: WireIntent) => number;
  readonly startBeforeMs?: (intent: WireIntent, times: SendTimes) => number | null;
  readonly lane?: (intent: WireIntent) => Lane;
  readonly foundID?: (sent: string) => string;
}

// What an office gets of one attempt or one probe.
interface WireAsk extends WireIntent {
  readonly key: string;
  readonly attempt: number;
  readonly signal: AbortSignal;
}

export interface WireAttempt extends WireAsk {
  readonly given: JsonObject | null;

  // Notes the attempt in the feature's own write.
  readonly note: () => Promise<void>;

  // Reads the feature's own tables, and calls back from inside the read.
  readonly check: (inside: () => void) => Promise<void>;
}

interface WireLook extends WireAsk {
  readonly isRestored: boolean;
}

// The telegraph offices a test plays: how each attempt and each probe answers, and what each was
// asked. A line with no look declares no probe.
export interface Line {
  readonly terms: WireTerms;
  readonly impacts?: (WireIntent | undefined)[];
  attempt: (wire: WireAttempt) => Promise<string>;
  look: ((wire: WireLook) => Promise<ProbeResult<string>>) | null;

  // The key of each attempt and of each probe, in order.
  readonly attempts: string[];
  readonly looks: string[];

  // What the record step heard of each wire that ended.
  readonly ended: FinalOutcome<string>[];
}

// A feature that sends a wire, which declares only what the line's terms say.
export function buildTestWire(line: Line) {
  const kit = defineFeature<object>()({
    name: 'wire',
    subjects: { job: { shortIDPrefix: 'job', forget: 'plain' } },
    migrations: [],
  });

  const notes = kit.projection({
    name: 'notes',
    version: 1,
    kinds: ['wire.noted'],
    reset: () => Promise.resolve(),
    apply: () => Promise.resolve(),
    forget: () => Promise.resolve(),
  });

  const { changesData, retry, ...terms } = line.terms;

  const send = kit.operation({
    description: 'Sends a wire.',
    input: z.object({ text: z.string(), office: z.string() }),
    output: z.null(),
    impact: (input, _tx, intent) => {
      line.impacts?.push(intent);

      return {
        changesData: changesData ?? true,
        undoable: false,
        destinations: [{ kind: 'service', id: input.office }],
        widensAccess: false,
        uses: [],
        price: 0,
      };
    },
    describe: (input) => ({ sentence: `Wire ${input.text}`, fields: [] }),
    apply: (tx, input) => tx.send(input),
    send: {
      intent: z.object({ text: z.string(), office: z.string() }),
      retry: retry ?? { kind: 'never' },
      ...terms,
      attempt: (intent, context) => {
        line.attempts.push(context.key);

        return line.attempt({
          ...intent,
          key: context.key,
          attempt: context.attempt,
          signal: context.signal,
          given: context.given,
          check: (inside) =>
            context.read(() => {
              inside();

              return Promise.resolve();
            }),
          note: () =>
            context.write(async (tx) => {
              await tx.append({ kind: 'wire.noted', subject: tx.newSubject('wire.job') });
            }),
        });
      },
      ...(line.look === null
        ? {}
        : {
            probe: (intent: WireIntent, context: ProbeContext) => {
              line.looks.push(context.key);

              invariant(line.look !== null, 'a line keeps the probe it began with');

              return line.look({
                ...intent,
                key: context.key,
                attempt: context.attempt,
                signal: context.signal,
                isRestored: context.isRestored,
              });
            },
          }),
      record: (_tx, _intent, outcome) => {
        line.ended.push(outcome);

        return Promise.resolve();
      },
    },
  });

  return kit.feature({ projections: [notes], operations: { 'wire.send': send } });
}
