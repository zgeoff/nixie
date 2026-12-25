import { parseArgs } from 'node:util';

export type PlaceCommand =
  | { readonly kind: 'list' }
  | { readonly kind: 'mark-known'; readonly place: string; readonly name?: string }
  | { readonly kind: 'unmark'; readonly placeID: string };

export type PlaceArgs =
  | { readonly kind: 'command'; readonly command: PlaceCommand }
  | { readonly kind: 'usage' };

// Reads the words after places: list, mark-known <place> [--name <name>], or unmark <place ID>. Any other
// word or flag, or one left out or empty, is a usage mistake.
export function parsePlaceArgs(args: readonly string[]): PlaceArgs {
  try {
    const parsed = parseArgs({
      args: [...args],
      options: { name: { type: 'string' } },
      allowPositionals: true,
    });

    return pickCommand(parsed.positionals, parsed.values.name);
  } catch {
    return { kind: 'usage' };
  }
}

function pickCommand(words: readonly string[], name: string | undefined): PlaceArgs {
  const [verb, target, ...rest] = words;

  if (rest.length > 0 || target === '' || name === '') {
    return { kind: 'usage' };
  }

  if (verb === 'mark-known' && target !== undefined) {
    return {
      kind: 'command',
      command: { kind: 'mark-known', place: target, ...(name === undefined ? {} : { name }) },
    };
  }

  if (name !== undefined) {
    return { kind: 'usage' };
  }

  if (verb === 'unmark' && target !== undefined) {
    return { kind: 'command', command: { kind: 'unmark', placeID: target } };
  }

  return verb === 'list' && target === undefined
    ? { kind: 'command', command: { kind: 'list' } }
    : { kind: 'usage' };
}
