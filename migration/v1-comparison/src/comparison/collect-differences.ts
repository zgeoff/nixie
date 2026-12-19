import { isDeepStrictEqual } from 'node:util';
import invariant from 'tiny-invariant';
import { renderMessage } from '../transcript/render-message.ts';
import type { Transcript, TranscriptMessage, TranscriptRequest, TranscriptTool } from '../types.ts';

export interface Difference {
  // the side that sent the part, which the other side never sent in the same place
  readonly side: 'v1' | 'v2';
  readonly thread: string;

  // what differs: the system prompt, a tool by its name, or a message
  readonly part: string;

  // the step of the script, counted from 1
  readonly step: number;

  readonly text: string;
}

// Lists each system prompt, tool and added message that only one side sent to a thread in a step of
// the script. A part counts as sent by both when the other side sent the same text there.
export function collectDifferences(v1: Transcript, v2: Transcript): readonly Difference[] {
  invariant(
    isDeepStrictEqual(
      v1.steps.map((step) => step.name),
      v2.steps.map((step) => step.name),
    ),
    'v1 and v2 ran the same steps of the script',
  );

  const v1Threads = v1.requests.map((request) => request.thread);
  const v2Threads = v2.requests.map((request) => request.thread);
  const threads = [...new Set([...v1Threads, ...v2Threads])];

  return v1.steps.flatMap((_step, index) =>
    threads.flatMap((thread) => collectStepDifferences({ v1, v2, thread, index })),
  );
}

interface StepOfThread {
  readonly v1: Transcript;
  readonly v2: Transcript;
  readonly thread: string;
  readonly index: number;
}

function collectStepDifferences(given: StepOfThread): readonly Difference[] {
  const v1Requests = collectStepRequests(given.v1, given.index, given.thread);
  const v2Requests = collectStepRequests(given.v2, given.index, given.thread);
  const v1Parts = [...collectSystems(v1Requests), ...collectTools(v1Requests)];
  const v2Parts = [...collectSystems(v2Requests), ...collectTools(v2Requests)];
  const v1Messages = collectStepMessages(given.v1, given.index, given.thread);
  const v2Messages = collectStepMessages(given.v2, given.index, given.thread);

  return collectOneSided({
    thread: given.thread,
    step: given.index + 1,
    v1: [...v1Parts, ...v1Messages],
    v2: [...v2Parts, ...v2Messages],
  });
}

interface IndexedRequest {
  readonly index: number;
  readonly request: TranscriptRequest;
}

function collectStepRequests(
  transcript: Transcript,
  stepIndex: number,
  thread: string,
): readonly IndexedRequest[] {
  const first = transcript.steps[stepIndex]?.firstRequest ?? 0;
  const end = transcript.steps[stepIndex + 1]?.firstRequest ?? transcript.requests.length;

  return transcript.requests
    .slice(first, end)
    .map((request, offset) => ({ index: first + offset, request }))
    .filter((indexed) => indexed.request.thread === thread);
}

interface Part {
  readonly part: string;
  readonly text: string;
}

function collectSystems(requests: readonly IndexedRequest[]): readonly Part[] {
  const systems = requests.map((indexed) => indexed.request.system);

  return [...new Set(systems)].map((system) => ({
    part: 'the system prompt',
    text: markPartial(system, systems.filter((other) => other === system).length, requests),
  }));
}

// v1 and v2 send different numbers of requests in a step, so a prompt or a tool counts once per
// step. One that only some of the step's requests had says so, and a drop partway through shows.
const IN_SOME_REQUESTS = "\n\n(in some of the step's requests only)";

function markPartial(text: string, count: number, requests: readonly IndexedRequest[]): string {
  return count < requests.length ? `${text}${IN_SOME_REQUESTS}` : text;
}

// Each tool the step's requests offered, as its name, description and input schema.
function collectTools(requests: readonly IndexedRequest[]): readonly Part[] {
  const tools = new Map<string, { readonly name: string; count: number }>();

  for (const indexed of requests) {
    const names = indexed.request.tools.map((tool) => tool.name);

    invariant(new Set(names).size === names.length, 'a request names each tool once');

    for (const tool of indexed.request.tools) {
      const text = renderTool(tool);
      const seen = tools.get(text) ?? { name: tool.name, count: 0 };

      seen.count += 1;

      tools.set(text, seen);
    }
  }

  return [...tools].map(([text, tool]) => ({
    part: `the tool ${tool.name}`,
    text: markPartial(text, tool.count, requests),
  }));
}

function renderTool(tool: TranscriptTool): string {
  return `#### ${tool.name}\n\n${tool.description}\n\n${JSON.stringify(tool.inputSchema, null, 2)}`;
}

// The messages that the thread's requests in the step added. A request adds the messages that come
// after those its thread's request before it held, or all of its messages when the thread's
// history was rebuilt, as after a compaction or a forget.
function collectStepMessages(
  transcript: Transcript,
  stepIndex: number,
  thread: string,
): readonly Part[] {
  return collectStepRequests(transcript, stepIndex, thread).flatMap((indexed) => {
    const before = transcript.requests
      .slice(0, indexed.index)
      .findLast((earlier) => earlier.thread === thread);

    return collectAddedMessages(before?.messages ?? [], indexed.request.messages).map(
      (message) => ({ part: 'a message', text: renderMessage(message, null) }),
    );
  });
}

function collectAddedMessages(
  before: readonly TranscriptMessage[],
  after: readonly TranscriptMessage[],
): readonly TranscriptMessage[] {
  const isKept =
    before.length <= after.length && isDeepStrictEqual(before, after.slice(0, before.length));

  return isKept ? after.slice(before.length) : after;
}

interface SidedParts {
  readonly thread: string;
  readonly step: number;
  readonly v1: readonly Part[];
  readonly v2: readonly Part[];
}

// The parts of each side that the other side's list lacks, counting a part that a side sent twice
// as two, so a message that v2 sends once more than v1 shows.
function collectOneSided(given: SidedParts): readonly Difference[] {
  return [
    ...collectSide(given, 'v1', given.v1, given.v2),
    ...collectSide(given, 'v2', given.v2, given.v1),
  ];
}

type Side = Difference['side'];

function collectSide(
  given: SidedParts,
  side: Side,
  own: readonly Part[],
  other: readonly Part[],
): readonly Difference[] {
  const unmatched = other.map((part) => `${part.part}\n${part.text}`);

  return own.flatMap((part): readonly Difference[] => {
    const found = unmatched.indexOf(`${part.part}\n${part.text}`);

    if (found !== -1) {
      unmatched.splice(found, 1);

      return [];
    }

    return [{ side, thread: given.thread, part: part.part, step: given.step, text: part.text }];
  });
}
