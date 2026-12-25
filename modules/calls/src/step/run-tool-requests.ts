import type { ToolOutcome, ToolSurface } from '@heynixie/agent';
import type { SubjectRef } from '@heynixie/kernel';
import { MOST_RESULT_CHARS } from '../constants.ts';
import type { ToolRequest, ToolText } from '../types.ts';
import { parseToolInput } from './parse-tool-input.ts';
import type { Given } from './types.ts';
import type { KeptUse, ToolUsed } from './write-tool-use.ts';

interface RequestOptions {
  readonly tools: ToolSurface;
  readonly threadID: string;
  readonly given: Given;

  // Keeps what a request came to, before the service reads it.
  readonly keep: (request: ToolRequest, used: Omit<ToolUsed, 'named'>) => Promise<KeptUse>;

  // Calls an action off, once the call is over.
  readonly signal: AbortSignal;

  // The session that asked is over, so nothing more of its reply begins.
  readonly sessionOver: AbortSignal;
}

export interface ToolResults {
  readonly texts: readonly ToolText[];

  // What the results show the model, which counts only once the service has taken them.
  readonly sources: readonly SubjectRef[];
  readonly items: readonly string[];
}

// Runs the tools that one reply asks for, in order. Each acts under the service's own request ID, so a
// request that comes again acts no second time.
export async function runToolRequests(
  requests: readonly ToolRequest[],
  options: RequestOptions,
): Promise<ToolResults | null> {
  const texts: ToolText[] = [];
  const sources: SubjectRef[] = [];
  const items: string[] = [];

  for (const request of requests) {
    if (options.sessionOver.aborted || options.signal.aborted) {
      return null;
    }

    const forgetSeq = options.given.forgetSeq;

    const came = await runToolRequest(request, options, {
      sources: [...options.given.sources, ...sources],
      items: [...options.given.items, ...items],
    });

    const kept = await options.keep(request, {
      toolUseID: request.id,
      text: came.text,
      outcome: came.outcome,
      forgetSeq,
    });

    if (kept.kind === 'forgotten') {
      texts.push({ id: request.id, text: 'What this tool gave was forgotten since.' });
    } else {
      const shown = came.outcome;

      texts.push({ id: request.id, text: came.text });
      sources.push(...(shown === null || shown.sources === 'untraced' ? [] : shown.sources));

      if (shown?.actionID !== undefined) {
        sources.push({ type: 'kernel.action', id: shown.actionID });
      }

      items.push(...(shown?.shownItems ?? []));
    }
  }

  return { texts, sources, items };
}

interface Seen {
  readonly sources: readonly SubjectRef[];
  readonly items: readonly string[];
}

interface Came {
  readonly text: string;

  // What the text shows the model, or null when it shows nothing of a tool.
  readonly outcome: ToolOutcome | null;
}

async function runToolRequest(
  request: ToolRequest,
  options: RequestOptions,
  seen: Seen,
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
      seen: seen.sources,
      seenItems: seen.items,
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
