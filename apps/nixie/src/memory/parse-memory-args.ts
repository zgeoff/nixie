import { parseArgs } from 'node:util';
import { match } from 'ts-pattern';

export const MEMORY_COMMANDS = [
  'memory-show',
  'memory-edit',
  'memory-retire',
  'memory-restore',
  'memory-forget',
  'memory-pin',
  'memory-unpin',
  'reset',
] as const;

export type MemoryCommandName = (typeof MEMORY_COMMANDS)[number];

interface ItemVersion {
  readonly itemID: string;
  readonly version: number;
}

export type MemoryArgs =
  | { readonly kind: 'show'; readonly itemID: string }
  | ({ readonly kind: 'edit'; readonly text: string } & ItemVersion)
  | ({ readonly kind: 'retire' | 'restore' | 'forget' } & ItemVersion)
  | { readonly kind: 'pin'; readonly itemID: string; readonly isPinned: boolean }
  | { readonly kind: 'forget-all'; readonly isConfirmed: boolean }
  | { readonly kind: 'usage' };

const USAGE = { kind: 'usage' } as const;

// Reads what follows a memory command: an item ID, an <item ID>@<version>, edit's --text, or reset's
// --only memories [--yes]. Any other word or flag, or one left out, is a usage mistake.
export function parseMemoryArgs(command: MemoryCommandName, args: readonly string[]): MemoryArgs {
  if (command === 'reset') {
    return parseReset(args);
  }

  const given = parseItem(args);

  if (given === null || (given.text === null) === (command === 'memory-edit')) {
    return USAGE;
  }

  const item = parseItemVersion(given.item);
  const text = given.text;

  return match(command)
    .returnType<MemoryArgs>()
    .with('memory-show', () => ({ kind: 'show', itemID: given.item }))
    .with('memory-pin', () => ({ kind: 'pin', itemID: given.item, isPinned: true }))
    .with('memory-unpin', () => ({ kind: 'pin', itemID: given.item, isPinned: false }))
    .with('memory-edit', () =>
      item === null || text === null ? USAGE : { kind: 'edit', ...item, text },
    )
    .with('memory-retire', () => (item === null ? USAGE : { kind: 'retire', ...item }))
    .with('memory-restore', () => (item === null ? USAGE : { kind: 'restore', ...item }))
    .with('memory-forget', () => (item === null ? USAGE : { kind: 'forget', ...item }))
    .exhaustive();
}

function parseReset(args: readonly string[]): MemoryArgs {
  try {
    const flags = parseArgs({
      args: [...args],
      options: { only: { type: 'string' }, yes: { type: 'boolean' } },
    }).values;

    return flags.only === 'memories'
      ? { kind: 'forget-all', isConfirmed: flags.yes === true }
      : USAGE;
  } catch {
    return USAGE;
  }
}

interface GivenItem {
  readonly item: string;
  readonly text: string | null;
}

function parseItem(args: readonly string[]): GivenItem | null {
  try {
    const parsed = parseArgs({
      args: [...args],
      options: { text: { type: 'string' } },
      allowPositionals: true,
    });

    const [item, ...rest] = parsed.positionals;
    const text = parsed.values.text;

    return item === undefined || item === '' || text === '' || rest.length > 0
      ? null
      : { item, text: text ?? null };
  } catch {
    return null;
  }
}

function parseItemVersion(item: string): ItemVersion | null {
  const at = item.lastIndexOf('@');
  const version = item.slice(at + 1);

  return at < 1 || !/^[1-9]\d*$/u.test(version)
    ? null
    : { itemID: item.slice(0, at), version: Number(version) };
}
