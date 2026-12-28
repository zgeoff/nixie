import type { ToolOutcome, ToolSurface } from '@heynixie/agent';
import { MOST_RESULT_CHARS } from '../constants.ts';
import type { ToolRequest, ToolText } from '../types.ts';
import { parseToolInput } from './parse-tool-input.ts';
import type { Given } from './types.ts';
import type { ToolUsed } from './write-tool-use.ts';

interface RequestOptions {
  readonly tools: ToolSurface;
  readonly threadID: string;
  readonly given: Given;

  // Keeps what a request came to, before the service reads it.
  readonly keep: (used: ToolUsed) => Promise<void>;

  // Calls an action off, once the call is over.
  readonly signal: AbortSignal;

  // The session that asked is over, so nothing more of its reply begins.
  readonly sessionOver: AbortSignal;
}

export interface ToolResults {
  readonly texts: readonly ToolText[];

  // What the results show the model, which counts only once the service has taken them.
  readonly items: readonly string[];
}

// Runs the tools that one reply asks for, in order. Each acts under the service's own request ID, so a
// request that comes again acts no second time.
export async function runToolRequests(
  requests: readonly ToolRequest[],
  options: RequestOptions,
): Promise<ToolResults | null> {
  const texts: ToolText[] = [];
  const items: string[] = [];

  for (const request of requests) {
    if (options.sessionOver.aborted || options.signal.aborted) {
      return null;
    }

    const came = await runToolRequest(request, options, [...options.given.items, ...items]);

    await options.keep({
      toolUseID: request.id,
      text: came.text,
      outcome: came.outcome,
    });

    const shown = came.outcome;

    texts.push({ id: request.id, text: came.text });
    items.push(...(shown?.shownItems ?? []));
  }

  return { texts, items };
}

interface Came {
  readonly text: string;

  // What the text shows the model, or null when it shows nothing of a tool.
  readonly outcome: ToolOutcome | null;
}

async function runToolRequest(
  request: ToolRequest,
  options: RequestOptions,
  seenItems: readonly string[],
): Promise<Came> {
  const input = parseToolInput(request.input);

  if (input === null) {
    return {
      text: 'The arguments were no JSON object, so nothing ran. Check them and ask again.',
      outcome: null,
    };
  }

  try {
    const outcome = await options.tools.use({
      threadID: options.threadID,
      toolUseID: request.id,
      name: request.name,
      input,
      seenItems,
      loaded: null,
      signal: options.signal,
    });

    return outcome.text.length > MOST_RESULT_CHARS
      ? { text: 'The result is too long for a call. Ask for a smaller result.', outcome: null }
      : { text: outcome.text, outcome };
  } catch {
    return {
      text: 'No confirmed outcome. Do not repeat an action to find out what happened.',
      outcome: null,
    };
  }
}
