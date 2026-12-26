import { match } from 'ts-pattern';
import { z } from 'zod';
import { actThroughHost, refuseCommand } from '../host/act-through-host.ts';
import type { HostActionCommand, HostOutcome } from '../host/act-through-host.ts';
import { escapeControls } from '../host/escape-controls.ts';
import type { MemoryArgs } from './parse-memory-args.ts';

export interface MemoryCommand extends HostActionCommand {
  readonly args: Exclude<MemoryArgs, { kind: 'usage' }>;
  readonly print: (line: string, stream?: 'stderr') => void;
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
    .with({ kind: 'forget-all' }, () => actThroughHost(command, 'memory.forget', { all: true }))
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

function formatForgotten(forgotten: z.output<typeof forgottenSchema>): string {
  const count = forgotten.itemIDs.length;

  const quotes =
    forgotten.mayLeaveQuotes === true
      ? ' One of its records was damaged, so a message that quotes it may stay.'
      : '';

  return `nixie forgot ${count} ${count === 1 ? 'fact' : 'facts'}. Backups you've already made keep them until you delete them. Copies in messages, replies, notes and summaries stay. The model provider keeps anything nixie already sent it.${quotes}`;
}

function formatOutcome(args: MemoryCommand['args'], outcome: HostOutcome): string {
  if (outcome.kind === 'refused') {
    return outcome.line;
  }

  return args.kind === 'forget-all'
    ? formatForgotten(forgottenSchema.parse(outcome.value))
    : JSON.stringify(outcome.value);
}
