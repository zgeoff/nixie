import type { Listing } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { ToolStep } from '../../types.ts';
import type { ToolWording, WordingOptions, WordsHost } from '../types.ts';

export interface ToolWords {
  // The listing under the name and the words that the distribution gives its tool, or null when that
  // name belongs to another operation's tool. The capability is the one of the thread that reads them.
  readonly word: (
    listing: Listing,
    capability: Pick<ToolStep['capability'], 'findListing'>,
  ) => Listing | null;

  // The operation behind a name that a model uses, worded, or null when the thread has no such tool.
  readonly findTool: (
    capability: Pick<ToolStep['capability'], 'findListing'>,
    name: string,
  ) => Listing | null;
}

// The names and the words of the tools whose operations name no tool of their own, such as the
// kernel's.
export function createToolWords(
  host: Pick<WordsHost, 'findListing' | 'log'>,
  options: Pick<WordingOptions, 'toolWording'>,
): ToolWords {
  // A copy, so what is checked here is what the model reads, whatever the caller changes later.
  const given = Object.entries(structuredClone(options.toolWording ?? {}));

  // A distribution may leave any feature out, and keeps one set of words.
  const installed = given.flatMap(([operation, wording]) => {
    const listing = host.findListing(operation);

    return listing === null ? [] : [{ operation, wording, listing }];
  });

  const tools = new Map(installed.map((one) => [one.operation, one.wording]));

  const issues = collectWordingIssues(installed);

  if (issues.length > 0) {
    throw new Error(`tools can't be worded: ${issues.join('; ')}`);
  }

  const renamed = new Map(
    [...tools].flatMap(([operation, wording]) =>
      wording.name === undefined ? [] : [[wording.name, operation] as const],
    ),
  );

  const reported = new Set<string>();

  const word: ToolWords['word'] = (listing, capability) => {
    const wording = tools.get(listing.operation);
    const name = wording?.name ?? listing.toolName;
    const holder = renamed.get(name.toLowerCase());

    if (holder !== undefined && holder !== listing.operation) {
      if (!reported.has(listing.operation)) {
        reported.add(listing.operation);
        host.log('tools.name_taken', { operation: listing.operation, holder }, 'warn');
      }

      return null;
    }

    return wording === undefined ? listing : buildWorded(listing, wording, capability);
  };

  return {
    word,
    findTool: (capability, name) => {
      const found = capability.findListing(renamed.get(name) ?? name);
      const worded = found === null ? null : word(found, capability);

      return worded !== null && (worded.toolName === name || worded.operation === name)
        ? worded
        : null;
    },
  };
}

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/u;

interface WordedOperation {
  readonly operation: string;
  readonly wording: ToolWording;
  readonly listing: Listing;
}

function collectWordingIssues(installed: readonly WordedOperation[]): readonly string[] {
  const holders = new Map<string, string>();

  const issues: string[] = [];

  for (const one of installed) {
    const operation = one.operation;
    const wording = one.wording;
    const name = wording.name;

    if (name !== undefined) {
      if (!TOOL_NAME.test(name)) {
        issues.push(
          `the name ${name} of ${operation} must be lowercase letters, digits and underscores, starting with a letter, at most 64 long`,
        );
      }

      const holder = holders.get(name);

      if (holder !== undefined) {
        issues.push(`${holder} and ${operation} share the name ${name}`);
      }

      holders.set(name, operation);
    }

    const fields = pickProperties(one.listing);

    const unknown = [...Object.keys(wording.fields ?? {}), ...(wording.clientFields ?? [])].filter(
      (field) => !Object.hasOwn(fields, field),
    );

    issues.push(...unknown.map((field) => `${operation} has no field ${field}`));
  }

  return issues;
}

function pickProperties(listing: Listing): Readonly<Record<string, unknown>> {
  const properties = listing.input['properties'];

  return isRecord(properties) ? properties : {};
}

function buildWorded(
  listing: Listing,
  wording: ToolWording,
  capability: Pick<ToolStep['capability'], 'findListing'>,
): Listing {
  const fields = Object.entries(wording.fields ?? {});
  const properties = { ...pickProperties(listing) };

  for (const [field, description] of fields) {
    const node = properties[field];

    properties[field] = { ...(isRecord(node) ? node : {}), description };
  }

  for (const field of wording.clientFields ?? []) {
    delete properties[field];
  }

  const added = Object.entries(wording.alongside ?? {}).flatMap(([operation, sentence]) =>
    capability.findListing(operation) === null ? [] : [sentence],
  );

  return {
    ...listing,
    toolName: wording.name ?? listing.toolName,
    description: [wording.description ?? listing.description, ...added].join(' '),
    input:
      fields.length === 0 && wording.clientFields === undefined
        ? listing.input
        : { ...listing.input, properties },
  };
}
