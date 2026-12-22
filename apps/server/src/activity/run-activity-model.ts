import type { OneOffOptions, OneOffRequest } from '@heynixie/sessions/runner';
import { runOneOffRequest } from '@heynixie/sessions/runner';

export type ActivityModelOptions = OneOffOptions;

export type ActivityModelInput = Omit<OneOffRequest, 'maxTokens'>;

export async function runActivityModel(
  options: ActivityModelOptions,
  input: ActivityModelInput,
): Promise<string | null> {
  try {
    const end = await runOneOffRequest(options, { ...input, maxTokens: 256 });

    if (input.signal.aborted || end?.kind !== 'answer' || end.frame.stop !== 'end') {
      return null;
    }

    const blocks = end.frame.message.content;

    const text = blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text)
      .join('')
      .trim();

    return blocks.some((block) => block.type === 'call') || text.length === 0 ? null : text;
  } catch {
    // A missing credential, a stopped guest or an unavailable sandbox leaves the spinner alone.
    return null;
  }
}
