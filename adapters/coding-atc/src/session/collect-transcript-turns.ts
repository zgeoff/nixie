import type { SessionTurn } from '../types.ts';

export interface TranscriptRow {
  readonly role: string;
  readonly text: string;
  readonly tools: readonly { readonly name: string; readonly input: string }[];
}

// Groups the transcript rows, oldest first, into turns: a user row and every assistant row after it.
// Rows before the first user row make a turn with an empty user text. Keeps the last `count` turns.
export function collectTranscriptTurns(
  rows: readonly TranscriptRow[],
  count: number,
): SessionTurn[] {
  const turns: { user: string; assistant: string[]; tools: string[] }[] = [];

  for (const row of rows) {
    if (row.role === 'user') {
      turns.push({ user: row.text, assistant: [], tools: [] });
      continue;
    }

    if (row.role !== 'assistant') {
      continue;
    }

    const turn = turns.at(-1) ?? { user: '', assistant: [], tools: [] };

    if (turns.length === 0) {
      turns.push(turn);
    }

    turn.assistant.push(row.text);

    for (const tool of row.tools) {
      turn.tools.push(`${tool.name}: ${cutInput(tool.input)}`);
    }
  }

  return turns.slice(-count).map((turn) => ({
    user: turn.user,
    assistant: turn.assistant.join('\n\n'),
    tools: turn.tools,
  }));
}

const MAX_INPUT_CHARS = 200;

// atc gives a tool's whole input, which can be a file's worth of text.
function cutInput(input: string): string {
  return input.length > MAX_INPUT_CHARS ? `${input.slice(0, MAX_INPUT_CHARS)}...` : input;
}
