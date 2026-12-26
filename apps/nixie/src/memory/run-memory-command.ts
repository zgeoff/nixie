import { match } from 'ts-pattern';
import { z } from 'zod';
import { actThroughHost, refuseCommand } from '../host/act-through-host.ts';
import type { HostActionCommand, HostOutcome } from '../host/act-through-host.ts';
import { escapeControls } from '../host/escape-controls.ts';
import type { MemoryArgs } from './parse-memory-args.ts';

export interface MemoryCommand extends HostActionCommand {
  readonly args: Exclude<MemoryArgs, { kind: 'usage' }>;
  readonly print: (line: string, stream?: 'stderr') => void;

  // resolves when you stop the command, which ends a reset after the fact it is on
  readonly stopRequested: Promise<void>;
}

const RESET_WARNING = [
  'This forgets every fact in memory, with every version, and keeps the conversation, the notes and all the rest.',
  'Only a restore from a backup undoes it.',
  'The model provider keeps anything nixie already sent it.',
  'Run nixie reset --only memories --yes to forget them.',
].join('\n');

const forgottenSchema = z.object({
  itemIDs: z.array(z.string()),
  mayLeaveQuotes: z.boolean().optional(),
});

// Reads or changes one fact of the running nixie and prints what came of it as JSON, or forgets every
// fact. Returns the exit code.
export async function runMemoryCommand(command: MemoryCommand): Promise<number> {
  const args = command.args;

  if (args.kind === 'forget-all' && !args.isConfirmed) {
    command.print(RESET_WARNING);

    return 2;
  }

  const outcome = await match(args)
    .returnType<Promise<HostOutcome>>()
    .with({ kind: 'show' }, (show) => resolveItem(command, show.itemID))
    .with({ kind: 'edit' }, (edit) =>
      actThroughHost(command, 'memory.edit', {
        itemID: edit.itemID,
        version: edit.version,
        text: edit.text,
      }),
    )
    .with({ kind: 'retire' }, { kind: 'restore' }, (change) =>
      actThroughHost(command, `memory.${change.kind}`, {
        itemID: change.itemID,
        version: change.version,
      }),
    )
    .with({ kind: 'forget' }, (forget) => resolveForget(command, forget.itemID, forget.version))
    .with({ kind: 'pin' }, (pin) => resolvePin(command, pin.itemID, pin.isPinned))
    .with({ kind: 'forget-all' }, () => resolveForgetAll(command))
    .exhaustive();

  // Keep the single-item command's JSON on stdout.
  if (args.kind === 'forget' && outcome.kind === 'done') {
    command.print(formatForgotten(forgottenSchema.parse(outcome.value)), 'stderr');
  }

  // a fact, a quote or a rule's name may hold text from outside
  command.print(escapeControls(formatOutcome(args, outcome)));

  return outcome.kind === 'done' ? 0 : 1;
}

const itemSchema = z.looseObject({
  itemID: z.string(),
  version: z.int(),
  state: z.enum(['active', 'retired']),
});

const recalledSchema = z.object({ items: z.array(itemSchema) });

type ItemOutcome =
  | { readonly kind: 'done'; readonly value: z.output<typeof itemSchema> }
  | Extract<HostOutcome, { kind: 'refused' }>;

// The fact with its history, or a refusal when nixie can't read it.
async function resolveItem(command: MemoryCommand, itemID: string): Promise<ItemOutcome> {
  const recalled = await actThroughHost(command, 'memory.recall', {
    itemIDs: [itemID],
    includeHistory: true,
  });

  if (recalled.kind === 'refused') {
    return recalled;
  }

  const [item] = recalledSchema.parse(recalled.value).items;

  return item === undefined
    ? refuseCommand(
        'not-found',
        `nixie can read no fact with the ID ${itemID}; the memory page lists each one, and forgets a damaged one`,
      )
    : { kind: 'done', value: item };
}

// A forget names the state that the fact was shown in, which the command line leaves out.
async function resolveForget(
  command: MemoryCommand,
  itemID: string,
  version: number,
): Promise<HostOutcome> {
  const read = await resolveHeldItem(command, itemID);

  if (read.kind === 'refused') {
    return read;
  }

  const item = read.value;

  return item.version === version
    ? actThroughHost(command, 'memory.forget', {
        items: [{ itemID: item.itemID, version, state: item.state }],
      })
    : refuseCommand(
        'stale',
        `the fact is at version ${item.version} now, so nothing was forgotten`,
      );
}

// The fact as a change needs it. A read that failed left the fact as it was, so a refusal says so and
// never speaks of the change.
async function resolveHeldItem(command: MemoryCommand, itemID: string): Promise<ItemOutcome> {
  const read = await resolveItem(command, itemID);

  if (read.kind === 'done') {
    return read;
  }

  return match(read.reason)
    .with('asked', () =>
      refuseCommand(
        'asked',
        'nothing changed, because your rules ask before nixie reads the fact, which this command does first. The card in the browser allows that read alone, so make the change on the memory page',
      ),
    )
    .with('cut-off', 'unfinished', (reason) =>
      refuseCommand(
        reason,
        'nothing changed, because nixie gave no answer when this command read the fact first; run it again',
      ),
    )
    .otherwise(() => ({
      ...read,
      line: `${read.line.replace(/\.$/u, '')}. Nothing changed, because this command reads the fact first.`,
    }));
}

async function resolvePin(
  command: MemoryCommand,
  itemID: string,
  isPinned: boolean,
): Promise<HostOutcome> {
  const read = await resolveHeldItem(command, itemID);

  return read.kind === 'refused'
    ? read
    : actThroughHost(command, 'memory.pin', {
        itemID: read.value.itemID,
        version: read.value.version,
        isPinned,
      });
}

const forgottenOldestSchema = forgottenSchema.extend({
  left: z.object({ items: z.int(), startedAtMs: z.int() }),
});

type ForgottenOldest = z.output<typeof forgottenOldestSchema>;

// Forgets fact by fact, each in an action of its own, so nixie answers other requests in between. A
// stop leaves the rest, which the next reset forgets.
async function resolveForgetAll(command: MemoryCommand): Promise<HostOutcome> {
  const itemIDs: string[] = [];
  let mayLeaveQuotes = false;
  let left: ForgottenOldest['left'] | null = null;

  const stop = new AbortController();

  void abortOnStop(command.stopRequested, stop);

  // a stop that came before the reset aborts within this turn of the loop, ahead of the first fact
  await Promise.resolve();

  do {
    if (stop.signal.aborted) {
      return describeStoppedReset(refuseCommand('stopped', 'you stopped it'), {
        itemIDs,
        mayLeaveQuotes,
        left: left?.items ?? 0,
      });
    }

    const outcome = await actThroughHost(command, 'memory.forget', {
      all: true,
      ...(left === null ? {} : { startedAtMs: left.startedAtMs }),
    });

    if (outcome.kind === 'refused') {
      return describeStoppedReset(outcome, { itemIDs, mayLeaveQuotes, left: left?.items ?? 0 });
    }

    const forgotten: ForgottenOldest = forgottenOldestSchema.parse(outcome.value);

    itemIDs.push(...forgotten.itemIDs);

    mayLeaveQuotes ||= forgotten.mayLeaveQuotes === true;
    left = forgotten.left;
  } while (left.items > 0);

  return { kind: 'done', value: { itemIDs, mayLeaveQuotes } };
}

async function abortOnStop(stopRequested: Promise<void>, stop: AbortController): Promise<void> {
  await stopRequested;

  stop.abort();
}

interface ResetProgress {
  readonly itemIDs: readonly string[];
  readonly mayLeaveQuotes: boolean;

  // how many facts it had still to forget
  readonly left: number;
}

const MAY_LEAVE_QUOTES = ' One of its records was damaged, so a message that quotes it may stay.';

function describeStoppedReset(
  refused: Extract<HostOutcome, { kind: 'refused' }>,
  progress: ResetProgress,
): HostOutcome {
  const stopped =
    refused.reason === 'asked'
      ? refuseCommand(
          'asked',
          'your rules ask before nixie forgets a fact, and a reset forgets them one at a time. The card in the browser covers one fact. To forget them all, change that rule first',
        )
      : refused;

  // the fact that nixie was on when it stopped answering may be gone too
  return progress.itemIDs.length === 0
    ? stopped
    : {
        ...stopped,
        line: `${stopped.line.replace(/\.$/u, '')}. nixie forgot ${formatFacts(progress.itemIDs.length)} before this, and at most ${progress.left} are left. Run nixie reset --only memories --yes again to forget the rest.${progress.mayLeaveQuotes ? MAY_LEAVE_QUOTES : ''}`,
      };
}

function formatFacts(count: number): string {
  return `${count} ${count === 1 ? 'fact' : 'facts'}`;
}

function formatForgotten(forgotten: z.output<typeof forgottenSchema>): string {
  const quotes = forgotten.mayLeaveQuotes === true ? MAY_LEAVE_QUOTES : '';

  return `nixie forgot ${formatFacts(forgotten.itemIDs.length)}. Backups you've already made keep them until you delete them. Copies in messages, replies, notes and summaries stay. The model provider keeps anything nixie already sent it.${quotes}`;
}

function formatOutcome(args: MemoryCommand['args'], outcome: HostOutcome): string {
  if (outcome.kind === 'refused') {
    return outcome.line;
  }

  return args.kind === 'forget-all'
    ? formatForgotten(forgottenSchema.parse(outcome.value))
    : JSON.stringify(outcome.value);
}
