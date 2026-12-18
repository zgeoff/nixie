import type {
  GateDecision,
  GateQuery,
  InstructionGate,
  OfferedTool,
  ToolHolder,
  ToolOutcome,
  ToolUse,
} from '@heynixie/agent';
import type { ActionResult } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';
import { readSurfaceTools } from './listing/read-surface-tools.ts';
import { resolveToolOutcome } from './resolve-tool-outcome.ts';
import { TOOL_SEARCH_NAME } from './search/constants.ts';
import { runToolSearch } from './search/run-tool-search.ts';
import { resolveToolInput } from './translate/resolve-tool-input.ts';
import type { ToolSurfaceOptions } from './types.ts';

// Runs one tool use through the thread's capability: the instruction gate first, then the model's
// short IDs and times to exact values, the action, and back to short IDs and times in the zone.
export async function runToolUse(
  options: ToolSurfaceOptions,
  capability: ToolHolder['capability'],
  use: ToolUse,
): Promise<ToolOutcome> {
  const tools = await readSurfaceTools(options, capability);

  const isSearching = use.listing?.canLoad === true;

  if (isSearching && use.name === TOOL_SEARCH_NAME) {
    return runToolSearch(
      tools.map((tool) => tool.spec),
      use.input,
    );
  }

  const tool = tools.find((candidate) => candidate.spec.name === use.name);

  if (tool === undefined) {
    return {
      kind: 'invalid',
      text: `You have no tool named ${use.name}.`,
      isError: true,
      sources: [],
      isPrivate: false,
    };
  }

  if (
    isSearching &&
    tool.spec.isDeferred === true &&
    use.listing?.loaded.includes(use.name) !== true
  ) {
    return {
      kind: 'invalid',
      text: `${use.name} is a deferred tool that no search has loaded, so it did not run. Call ${TOOL_SEARCH_NAME} to load it, then call it again.`,
      isError: true,
      sources: [],
      isPrivate: false,
    };
  }

  const listing = tool.listing;

  const decision = await askGates(
    [...(options.gate === null ? [] : [options.gate]), ...(use.gates ?? [])],
    {
      threadID: use.threadID,
      operation: listing.operation,
      name: use.name,
      seen: use.seen,
      seenMarks: use.seenMarks,
    },
    use.signal,
  );

  if (decision.kind === 'stop') {
    return {
      kind: 'gated',
      text: decision.text,
      isError: true,
      sources: decision.sources,
      isPrivate: false,
      ...(decision.marks.length === 0 ? {} : { marks: decision.marks }),
    };
  }

  const translated = await resolveToolInput(
    tool.offered?.inputSchema ?? listing.input,
    use.input,
    options.shortIDs,
    options.zone(),
  );

  const result: ActionResult =
    translated.kind === 'invalid'
      ? translated
      : await capability.actUnchecked(
          listing.operation,
          buildOfferedInput(tool.offered, translated.value),
          { signal: use.signal },
        );

  const shown = tool.offered === null ? listing : { ...listing, input: tool.offered.inputSchema };

  return resolveToolOutcome(shown, pickShownIssues(tool.offered, result), options, use.threadID);
}

// The first gate that stops the use answers for all of them.
async function askGates(
  gates: readonly InstructionGate[],
  query: GateQuery,
  signal: AbortSignal,
): Promise<GateDecision> {
  for (const gate of gates) {
    const decision = await gate(query, signal);

    if (decision.kind === 'stop') {
      return decision;
    }
  }

  return { kind: 'run' };
}

// The operation's input from the model's arguments: those the tool fixes win.
function buildOfferedInput(offered: OfferedTool | null, given: unknown): unknown {
  if (offered === null) {
    return given;
  }

  return offered.under === undefined
    ? { ...(isRecord(given) ? given : {}), ...offered.fixed }
    : { [offered.under]: given, ...offered.fixed };
}

// An issue names the field as the model has it, without the one its arguments went under.
function pickShownIssues(offered: OfferedTool | null, result: ActionResult): ActionResult {
  const under = offered?.under;

  if (result.kind !== 'invalid' || under === undefined) {
    return result;
  }

  return {
    ...result,
    issues: result.issues.map((issue) =>
      issue.path[0] === under ? { ...issue, path: issue.path.slice(1) } : issue,
    ),
  };
}
