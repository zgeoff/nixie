import type { ConnectedServer, ListedTool, Offer, OfferedTool, ToolCorrections } from '../types.ts';
import { findCorrectionFault } from './find-correction-fault.ts';
import { omitArgument } from './omit-argument.ts';

// The tools of a server as your corrections have them, and each one that nixie can't offer with the
// reason. The log keeps only what the server said, so a correction counts from the next start on.
export function buildOffer(
  server: Pick<ConnectedServer, 'name' | 'listing'>,
  corrections: ToolCorrections,
): Offer {
  const listing = server.listing;

  if (listing === null) {
    return { tools: [], leftOut: [] };
  }

  const toFullName = (tool: Pick<ListedTool, 'name'>) => `${server.name}.${tool.name}`;

  const corrected = listing.tools.map((tool) => ({
    listed: tool,
    tool: correctTool(tool, corrections[toFullName(tool)] ?? null),
  }));

  const readers = new Set(
    corrected.filter((one) => one.tool.isReadOnly).map((one) => toFullName(one.tool)),
  );

  const judged = corrected.map((one) => ({
    tool: one.tool,
    fault: findFault(one.listed, one.tool, readers),
  }));

  const listed = new Set([...listing.tools, ...listing.leftOut].map((tool) => toFullName(tool)));

  const unlisted = Object.keys(corrections).filter(
    (name) => name.startsWith(`${server.name}.`) && !listed.has(name),
  );

  return {
    tools: judged.flatMap((one) => (one.fault === null ? [one.tool] : [])),
    leftOut: [
      ...listing.leftOut,
      ...judged.flatMap((one) =>
        one.fault === null ? [] : [{ name: one.tool.name, reason: one.fault }],
      ),
      ...unlisted.map((name) => ({
        name: name.slice(server.name.length + 1),
        reason: 'you correct it, and the server does not list it',
      })),
    ],
  };
}

function correctTool(tool: ListedTool, correction: OfferedTool['correction']): OfferedTool {
  if (correction === null) {
    return { ...tool, listedInput: tool.inputSchema, correction };
  }

  const key = correction.repeatKey;

  return {
    ...tool,
    listedInput: tool.inputSchema,
    inputSchema: key === null ? tool.inputSchema : omitArgument(tool.inputSchema, key),
    isReadOnly: !correction.changesData,
    isUndoable: correction.isUndoable,
    correction,
  };
}

function findFault(
  listed: ListedTool,
  tool: OfferedTool,
  readers: ReadonlySet<string>,
): string | null {
  if (tool.correction !== null) {
    return findCorrectionFault(tool.correction, {
      listed: listed.inputSchema,
      shown: tool.inputSchema,
      readers,
    });
  }

  return listed.hasOddHints ? 'what it says about itself is neither true nor false' : null;
}
