import type { ToolOutcome, ToolStep } from '@heynixie/agent';
import type { Listing } from '@heynixie/kernel';
import { readOffered } from '../list/read-offered.ts';
import { renderListingForm } from '../render/render-listing-form.ts';
import { buildInvalidOutcome } from '../results/build-invalid-outcome.ts';
import { collectFoundTools } from '../search/collect-found-tools.ts';
import { FIXED_SEARCH_INPUT, INVALID_SEARCH_TEXT, NO_MATCH_TEXT } from '../search/constants.ts';
import type { SurfaceParts } from '../types.ts';
import { TOOL_CALL_NAME } from './constants.ts';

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
  const asked = FIXED_SEARCH_INPUT.safeParse(asking.input);

  if (!asked.success) {
    return buildInvalidOutcome(INVALID_SEARCH_TEXT);
  }

  const offered = await parts.host.read((wired) => readOffered(parts, step, wired));

  const found = collectFoundTools(offered, asked.data);

  return {
    kind: 'done',
    text: renderFound(parts, found, asking.held),
    isError: false,
    sources: [],
    isPrivate: false,
  };
}

// A tool whose form the model holds comes back as its name alone.
function renderFound(
  parts: SurfaceParts,
  found: readonly Listing[],
  held: ReadonlySet<string>,
): string {
  if (found.length === 0) {
    return NO_MATCH_TEXT;
  }

  const isWaiting = (listing: Listing) => !held.has(listing.toolName);

  const forms = found.map((listing) =>
    isWaiting(listing)
      ? renderListingForm(parts, listing)
      : `${listing.toolName}: you already have this tool. Call it by its own name.`,
  );

  return [
    ...(found.some((listing) => isWaiting(listing))
      ? [`Use a tool below with ${TOOL_CALL_NAME}.`]
      : []),
    ...forms,
  ].join('\n\n');
}
