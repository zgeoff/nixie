import type { Transcript } from '../types.ts';

// Writes the transcript as JSON that holds each system prompt, tool and message once, with each
// request naming its parts by their place in those lists. A request repeats most of the one before
// it, so this keeps the file near the size of the text, and puts one part on each line for a diff.
export function formatRecordedRequests(transcript: Transcript): string {
  const systems = buildTable();
  const tools = buildTable();
  const messages = buildTable();

  const requests = transcript.requests.map((request) => ({
    thread: request.thread,
    system: systems.add(request.system),
    tools: request.tools.map((tool) => tools.add(tool)),
    messages: request.messages.map((message) => messages.add(message)),
  }));

  return [
    '{',
    `"steps": ${JSON.stringify(transcript.steps)},`,
    `"systems": [\n${systems.formatLines()}\n],`,
    `"tools": [\n${tools.formatLines()}\n],`,
    `"messages": [\n${messages.formatLines()}\n],`,
    `"requests": [\n${requests.map((request) => JSON.stringify(request)).join(',\n')}\n]`,
    '}',
    '',
  ].join('\n');
}

// Each distinct value once, in the order first seen, keyed by its JSON.
function buildTable() {
  const places = new Map<string, number>();

  return {
    add: (value: unknown): number => {
      const key = JSON.stringify(value);
      const place = places.get(key) ?? places.size;

      places.set(key, place);

      return place;
    },
    formatLines: (): string => [...places.keys()].join(',\n'),
  };
}
