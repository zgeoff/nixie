import type { ToolSurface } from '@heynixie/agent';
import type { SubjectRef } from '@heynixie/kernel';
import { MOST_RESULT_CHARS } from '../constants.ts';
import type { ToolRequest, ToolText } from '../types.ts';
import { parseToolInput } from './parse-tool-input.ts';
import type { Given } from './types.ts';

// The speech service takes text alone, so its model would describe a picture that it never got.
const NO_PICTURES =
  "You can't see pictures on a call, so never say what one shows. A task that you create can look at it.";

interface RequestOptions {
  readonly tools: ToolSurface;
  readonly threadID: string;
  readonly given: Given;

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
  readonly isUntraced: boolean;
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
  let isUntraced = false;

  for (const request of requests) {
    if (options.sessionOver.aborted || options.signal.aborted) {
      return null;
    }

    const input = parseToolInput(request.input);

    if (input === null) {
      texts.push({
        id: request.id,
        text: 'The arguments were no JSON object, so nothing ran. Check them and ask again.',
      });

      continue;
    }

    try {
      const outcome = await options.tools.use({
        threadID: options.threadID,
        toolUseID: request.id,
        name: request.name,
        input,
        seen: [...options.given.sources, ...sources],
        seenItems: [...options.given.items, ...items],
        loaded: null,
        signal: options.signal,
      });

      if (outcome.text.length > MOST_RESULT_CHARS) {
        texts.push({
          id: request.id,
          text: 'The result is too long for a call. Ask for a smaller result.',
        });
      } else {
        const hasPictures = (outcome.pictures ?? []).length > 0;

        texts.push({
          id: request.id,
          text: hasPictures ? `${outcome.text}\n\n${NO_PICTURES}` : outcome.text,
        });

        if (outcome.sources === 'untraced') {
          isUntraced = true;
        } else {
          sources.push(...outcome.sources);
        }

        if (outcome.actionID !== undefined) {
          sources.push({ type: 'kernel.action', id: outcome.actionID });
        }

        items.push(...(outcome.shownItems ?? []));
      }
    } catch {
      texts.push({
        id: request.id,
        text: 'No confirmed outcome. Do not repeat an action to find out what happened.',
      });
    }
  }

  return { texts, sources, items, isUntraced };
}
