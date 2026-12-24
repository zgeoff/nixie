import type { SurfaceHost, ToolStep } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import type { ToolSurfaceOptions, ToolWording } from '../types.ts';

export interface ToolWords {
  // The listing under the name and the words that the distribution gives its tool, or null when that
  // name belongs to another operation's tool.
  readonly word: (listing: Listing) => Listing | null;

  // The operation behind a name that a model uses, worded, or null when the thread has no such tool.
  readonly findTool: (
    capability: Pick<ToolStep['capability'], 'findListing'>,
    name: string,
  ) => Listing | null;
}

// The names and the words of the tools whose operations name no tool of their own, such as the
// kernel's.
export function createToolWords(
  host: Pick<SurfaceHost, 'findOperation'>,
  options: Pick<ToolSurfaceOptions, 'tools' | 'log'>,
): ToolWords {
  // A copy, so what is checked here is what the model reads, whatever the caller changes later.
  const tools = new Map(Object.entries(structuredClone(options.tools ?? {})));

  const issues = collectWordingIssues(host, tools);

  if (issues.length > 0) {
    throw new Error(`tools can't be worded: ${issues.join('; ')}`);
  }

  const renamed = new Map(
    [...tools].flatMap(([operation, wording]) =>
      wording.name === undefined ? [] : [[wording.name, operation] as const],
    ),
  );

  const reported = new Set<string>();

  const word = (listing: Listing): Listing | null => {
    const wording = tools.get(listing.operation);
    const name = wording?.name ?? listing.toolName;
    const holder = renamed.get(name.toLowerCase());

    if (holder !== undefined && holder !== listing.operation) {
      if (!reported.has(listing.operation)) {
        reported.add(listing.operation);
        options.log('tools.name_taken', { operation: listing.operation, holder }, 'warn');
      }

      return null;
    }

    return wording === undefined ? listing : buildWorded(listing, wording);
  };

  return {
    word,
    findTool: (capability, name) => {
      const found = capability.findListing(renamed.get(name) ?? name);
      const worded = found === null ? null : word(found);

      return worded !== null && (worded.toolName === name || worded.operation === name)
        ? worded
        : null;
    },
  };
}

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/u;

function collectWordingIssues(
  host: Pick<SurfaceHost, 'findOperation'>,
  tools: ReadonlyMap<string, ToolWording>,
): readonly string[] {
  const holders = new Map<string, string>();

  const issues: string[] = [];

  for (const [operation, wording] of tools) {
    const listing = host.findOperation(operation);

    if (listing === null) {
      issues.push(`${operation} is not installed`);
      continue;
    }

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

    const fields = pickProperties(listing);

    const unknown = Object.keys(wording.fields ?? {}).filter(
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

function buildWorded(listing: Listing, wording: ToolWording): Listing {
  const fields = Object.entries(wording.fields ?? {});
  const properties = { ...pickProperties(listing) };

  for (const [field, description] of fields) {
    const node = properties[field];

    properties[field] = { ...(isRecord(node) ? node : {}), description };
  }

  return {
    ...listing,
    toolName: wording.name ?? listing.toolName,
    description: wording.description ?? listing.description,
    input: fields.length === 0 ? listing.input : { ...listing.input, properties },
  };
}
