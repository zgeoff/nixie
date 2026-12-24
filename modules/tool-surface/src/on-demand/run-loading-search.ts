import type { ToolOutcome, ToolStep, ToolUse } from '@heynixie/agent';
import { buildToolSpecs } from '../list/build-tool-specs.ts';
import { buildInvalidOutcome } from '../results/build-invalid-outcome.ts';
import { collectFoundTools } from '../search/collect-found-tools.ts';
import { INVALID_SEARCH_TEXT, LOADING_SEARCH_INPUT, NO_MATCH_TEXT } from '../search/constants.ts';
import type { SurfaceParts } from '../types.ts';
import { readRegular } from './read-regular.ts';

// Finds tools among those the thread is offered now, and loads each one that the model doesn't hold.
// The text names them alone, because the model reads each form with its tools.
export async function runLoadingSearch(
  parts: SurfaceParts,
  step: ToolStep,
  use: Pick<ToolUse, 'input' | 'loaded'>,
): Promise<ToolOutcome> {
  const asked = LOADING_SEARCH_INPUT.safeParse(use.input);

  if (!asked.success) {
    return buildInvalidOutcome(INVALID_SEARCH_TEXT);
  }

  const offered = await parts.host.read((wired) => readRegular(parts, step, wired));

  const found = collectFoundTools(offered, asked.data);

  const held = new Set((use.loaded ?? []).map((tool) => tool.name));

  const fresh = found.filter((listing) => !held.has(listing.toolName));
  const known = found.filter((listing) => held.has(listing.toolName));

  const lines = [
    ...(fresh.length === 0
      ? []
      : [`Loaded, best match first: ${fresh.map((listing) => listing.toolName).join(', ')}.`]),
    ...(known.length === 0
      ? []
      : [`You already have: ${known.map((listing) => listing.toolName).join(', ')}.`]),
  ];

  return {
    kind: 'done',
    text: lines.length === 0 ? NO_MATCH_TEXT : lines.join('\n'),
    isError: false,
    sources: [],
    isPrivate: false,
    ...(fresh.length === 0 ? {} : { loads: buildToolSpecs(parts, fresh) }),
  };
}
