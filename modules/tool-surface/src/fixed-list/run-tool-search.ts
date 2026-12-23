import type { ToolOutcome, ToolStep } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { fillOwnerText } from '../list/fill-owner-text.ts';
import { readOffered } from '../list/read-offered.ts';
import { renderToolForm } from '../render/render-tool-form.ts';
import { buildInvalidOutcome } from '../results/build-invalid-outcome.ts';
import { pickSearchMatches } from '../search/pick-search-matches.ts';
import type { SurfaceParts } from '../types.ts';
import { DEFAULT_SEARCH_LIMIT, TOOL_CALL_NAME, TOOL_SEARCH_INPUT } from './constants.ts';

export interface ToolSearch {
  readonly input: unknown;

  // The names of the tools whose forms the model holds.
  readonly held: ReadonlySet<string>;
}

// Finds tools among those the thread is offered now, and answers with how to use each one.
export async function runToolSearch(
  parts: SurfaceParts,
  step: ToolStep,
  asking: ToolSearch,
): Promise<ToolOutcome> {
  const asked = TOOL_SEARCH_INPUT.safeParse(asking.input);

  if (!asked.success) {
    return buildInvalidOutcome('Give a query, and a limit of 1 or more or no limit.');
  }

  const tools = await parts.host.read((wired) => readOffered(parts, step, wired));

  const offered = tools.map((tool) => tool.listing);

  const names = pickSearchMatches(
    asked.data.query,
    offered.map((listing) => toSearchable(listing)),
    asked.data.limit ?? DEFAULT_SEARCH_LIMIT,
  );

  const found = names.flatMap((name) => offered.find((listing) => listing.toolName === name) ?? []);

  return {
    kind: 'done',
    text: fillOwnerText(renderFound(found, asking.held), parts.options.ownerName),
    isError: false,
    sources: [],
    isPrivate: false,
  };
}

function toSearchable(listing: Listing) {
  const properties = listing.input['properties'];

  return {
    name: listing.toolName,
    description: listing.description,
    argumentNames: isRecord(properties) ? Object.keys(properties) : [],
    about: listing.group.about,
  };
}

// A tool whose form the model holds comes back as its name alone.
function renderFound(found: readonly Listing[], held: ReadonlySet<string>): string {
  if (found.length === 0) {
    return 'No tool matches. Search again with other words.';
  }

  const isWaiting = (listing: Listing) => !held.has(listing.toolName);

  const forms = found.map((listing) =>
    isWaiting(listing)
      ? renderToolForm({
          name: listing.toolName,
          description: listing.description,
          input: listing.input,
        })
      : `${listing.toolName}: you already have this tool. Call it by its own name.`,
  );

  return [
    ...(found.some((listing) => isWaiting(listing))
      ? [`Use a tool below with ${TOOL_CALL_NAME}.`]
      : []),
    ...forms,
  ].join('\n\n');
}
