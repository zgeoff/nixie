import type { HostAction, HostActionAnswer } from '@heynixie/contract/host';
import type { LongHostAnswer } from '@heynixie/local-server';
import { match } from 'ts-pattern';
import { z } from 'zod';
import { escapeControls } from '../host/escape-controls.ts';
import type { HOST_ACTIONS } from '../start/constants.ts';
import type { RulesArgs, RulesCommandName } from './parse-rules-args.ts';
import { toRulesListing } from './to-rules-listing.ts';

export interface RulesCommand {
  readonly args: Exclude<RulesArgs, { kind: 'usage' }>;
  readonly socketPath: string;
  readonly print: (line: string) => void;

  // Asks the nixie that runs beside the socket to act as the host.
  readonly requestAction: (action: HostAction) => Promise<LongHostAnswer<HostActionAnswer>>;
}

type Outcome =
  | { readonly kind: 'done'; readonly value: unknown }
  | { readonly kind: 'refused'; readonly line: string };

// Reads the rules, the cards that wait or the mandates of the running nixie, answers a card or ends a
// mandate, and prints what came of it as JSON. Returns the exit code.
export async function runRulesCommand(command: RulesCommand): Promise<number> {
  const outcome = await match(command.args)
    .returnType<Promise<Outcome>>()
    .with({ kind: 'list' }, (list) => resolveListing(command, list.of))
    .with({ kind: 'end' }, (end) => act(command, 'rules.end-mandate', { mandate: end.mandate }))
    .with({ kind: 'approve' }, (approve) =>
      resolveAnswer(command, approve.proposal, { choice: 'approve' }),
    )
    .with({ kind: 'reject' }, (reject) =>
      resolveAnswer(command, reject.proposal, {
        choice: 'reject',
        ...(reject.reason === null ? {} : { note: reject.reason }),
      }),
    )
    .exhaustive();

  const printed = match(outcome)
    .with({ kind: 'done' }, (done) => ({ code: 0, line: JSON.stringify(done.value) }))
    .with({ kind: 'refused' }, (refused) => ({ code: 1, line: refused.line }))
    .exhaustive();

  // a card, a rule or a reason may hold text from outside
  command.print(escapeControls(printed.line));

  return printed.code;
}

const standingSchema = z.object({ mandates: z.array(z.unknown()) });

async function resolveListing(command: RulesCommand, of: RulesCommandName): Promise<Outcome> {
  const listed = await match(of)
    .with('rules', () => act(command, 'rules.list', {}))
    .with('proposals', () => act(command, 'kernel.questions', { state: 'open' }))
    .with('mandates', () => act(command, 'rules.list-standing', {}))
    .exhaustive();

  if (listed.kind === 'refused') {
    return listed;
  }

  const value = of === 'mandates' ? standingSchema.parse(listed.value).mandates : listed.value;

  return { kind: 'done', value: toRulesListing(value) };
}

type HostOperation = (typeof HOST_ACTIONS)[number];

async function act(
  command: RulesCommand,
  operation: HostOperation,
  input: HostAction['input'],
): Promise<Outcome> {
  const requested = await command.requestAction({ operation, input });

  return match(requested)
    .returnType<Outcome>()
    .with({ kind: 'answered', answer: { kind: 'done' } }, (answered) => ({
      kind: 'done',
      value: answered.answer.value,
    }))
    .with({ kind: 'answered', answer: { kind: 'asked' } }, () =>
      refuse('asked', 'your rules ask before this, so answer the card in the browser'),
    )
    .with({ kind: 'answered', answer: { kind: 'refused' } }, (answered) =>
      refuse(answered.answer.reason, answered.answer.detail),
    )
    .with({ kind: 'answered', answer: { kind: 'unfinished' } }, (answered) =>
      refuse('unfinished', answered.answer.detail),
    )
    .with({ kind: 'not-running' }, () =>
      refuse('not-running', `no nixie answers at ${command.socketPath}; run nixie start first`),
    )
    .with({ kind: 'failed' }, (failed) => refuse('failed', `nixie answered ${failed.detail}`))
    .with({ kind: 'cut-off' }, (cut) =>
      refuse('cut-off', `nixie stopped answering, and may have acted already: ${cut.detail}`),
    )
    .with({ kind: 'unfinished' }, () =>
      refuse('unfinished', 'nixie took this on, and still works on it'),
    )
    .exhaustive();
}

function refuse(reason: string, detail: string): Outcome {
  return { kind: 'refused', line: `refused ${reason}: ${detail}` };
}

const drawnSchema = z.object({ kind: z.literal('drawn'), version: z.string() });
const undrawnSchema = z.object({ kind: z.literal('failed') });

const cardSchema = z.object({
  id: z.string(),
  shortID: z.string(),
  description: z.discriminatedUnion('kind', [drawnSchema, undrawnSchema]),
});

const cardsSchema = z.array(cardSchema);

interface GivenAnswer {
  readonly choice: 'approve' | 'reject';
  readonly note?: string;
}

async function resolveAnswer(
  command: RulesCommand,
  proposal: string,
  answer: GivenAnswer,
): Promise<Outcome> {
  const listed = await act(command, 'kernel.questions', { state: 'open' });

  if (listed.kind === 'refused') {
    return listed;
  }

  const cards = cardsSchema.parse(listed.value);
  const card = cards.find((open) => open.shortID === proposal || open.id === proposal);

  if (card === undefined) {
    return refuse(
      'unknown',
      `no card that waits has the ID ${proposal}; list them with nixie proposals list`,
    );
  }

  const description = card.description;

  const answered = await act(command, 'kernel.answer', {
    questionID: card.id,
    seenDescriptionVersion: description.kind === 'drawn' ? description.version : null,
    ...answer,
  });

  return answered.kind === 'refused' ? answered : pickAnswerOutcome(answered.value);
}

const tapSchema = z.object({ level: z.string().optional() });
const ruledSchema = z.object({ text: z.string(), detail: tapSchema.optional() });
const reasonSchema = z.union([z.string(), ruledSchema]);

const resultSchema = z.object({
  kind: z.string(),
  reason: reasonSchema.optional(),
  hasBegun: z.boolean().optional(),
});

const closedStateSchema = z.object({ kind: z.enum(['answered', 'withdrawn', 'expired']) });
const issueSchema = z.object({ message: z.string() });

const answerSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.enum(['answered', 'held', 'later', 'stale', 'unknown']) }),
  z.object({ kind: z.literal('not-run'), result: resultSchema }),
  z.object({ kind: z.literal('closed'), state: closedStateSchema }),
  z.object({ kind: z.literal('invalid-edit'), issues: z.array(issueSchema) }),
]);

function pickAnswerOutcome(value: unknown): Outcome {
  return match(answerSchema.parse(value))
    .returnType<Outcome>()
    .with({ kind: 'answered' }, () => ({ kind: 'done', value }))
    .with({ kind: 'not-run', result: { hasBegun: true } }, () =>
      refuse(
        'unfinished',
        'nixie stopped partway through the action, so part of it may have run. Check what it did; nixie will not run it again on its own.',
      ),
    )
    .with({ kind: 'not-run' }, (notRun) => refuse('not-run', toNotRunWords(notRun.result)))
    .with({ kind: 'held' }, () =>
      refuse('held', 'nixie is paused, so the action waits until you resume it'),
    )
    .with({ kind: 'stale' }, () =>
      refuse('stale', 'the card changed as you answered it; list the cards and answer it again'),
    )
    .with({ kind: 'closed' }, (closed) =>
      refuse('closed', `the card is ${closed.state.kind} already`),
    )
    .with({ kind: 'invalid-edit' }, (invalid) =>
      refuse('invalid', invalid.issues.map((issue) => issue.message).join('; ')),
    )
    .with({ kind: 'later' }, { kind: 'unknown' }, (other) =>
      refuse(other.kind, 'the card no longer waits; list the cards again'),
    )
    .exhaustive();
}

function toNotRunWords(result: z.output<typeof resultSchema>): string {
  const reason = result.reason;

  if (reason === undefined) {
    return `the action ended ${result.kind}`;
  }

  if (typeof reason === 'string') {
    return reason;
  }

  return reason.detail?.level === 'every-time'
    ? 'this card takes a passkey tap of its own, so answer it in the browser'
    : reason.text;
}
