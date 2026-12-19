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

  // the step a message came in, or null for a system prompt or a tool, which no one step owns
  readonly step: string | null;

  readonly text: string;
}

// Lists each part of what the model reads that only one side sent: each system prompt and each
// tool a thread had, and each message a step added to a thread. A part counts as sent by both when
// the other side sent the same text for the same thread, and for a message, in the same step.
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

  return threads.flatMap((thread) => collectThreadDifferences(v1, v2, thread));
}

function collectThreadDifferences(
  v1: Transcript,
  v2: Transcript,
  thread: string,
): readonly Difference[] {
  return [
    ...collectOneSided({
      thread,
      step: null,
      v1: collectThreadSystems(v1, thread),
      v2: collectThreadSystems(v2, thread),
    }),
    ...collectOneSided({
      thread,
      step: null,
      v1: collectThreadTools(v1, thread),
      v2: collectThreadTools(v2, thread),
    }),
    ...v1.steps.flatMap((step, index) =>
      collectOneSided({
        thread,
        step: step.name,
        v1: collectStepMessages(v1, index, thread),
        v2: collectStepMessages(v2, index, thread),
      }),
    ),
  ];
}

interface Part {
  readonly part: string;
  readonly text: string;
}

type Side = Difference['side'];

interface SidedParts {
  readonly thread: string;
  readonly step: string | null;
  readonly v1: readonly Part[];
  readonly v2: readonly Part[];
}

// The parts of each side that the other side's list lacks, counting a part that a side sent twice
// as two, so a message that v2 sends once more than v1 shows.
function collectOneSided(given: SidedParts): readonly Difference[] {
  const collectSide = (side: Side, own: readonly Part[], other: readonly Part[]) => {
    const unmatched = other.map((part) => part.text);

    return own.flatMap((part): readonly Difference[] => {
      const found = unmatched.indexOf(part.text);

      if (found !== -1) {
        unmatched.splice(found, 1);

        return [];
      }

      return [{ side, thread: given.thread, part: part.part, step: given.step, text: part.text }];
    });
  };

  return [...collectSide('v1', given.v1, given.v2), ...collectSide('v2', given.v2, given.v1)];
}

function collectThreadSystems(transcript: Transcript, thread: string): readonly Part[] {
  const systems = new Set(
    collectThreadRequests(transcript, thread).map((request) => request.system),
  );

  return [...systems].map((system) => ({ part: 'the system prompt', text: system }));
}

function collectThreadRequests(
  transcript: Transcript,
  thread: string,
): readonly TranscriptRequest[] {
  return transcript.requests.filter((request) => request.thread === thread);
}

// Each tool that the thread's requests offered, as its name, description and input schema.
function collectThreadTools(transcript: Transcript, thread: string): readonly Part[] {
  const tools = new Map<string, TranscriptTool>();

  for (const tool of collectThreadRequests(transcript, thread).flatMap(
    (request) => request.tools,
  )) {
    tools.set(renderTool(tool), tool);
  }

  return [...tools].map(([text, tool]) => ({ part: `the tool ${tool.name}`, text }));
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
  const first = transcript.steps[stepIndex]?.firstRequest ?? 0;
  const end = transcript.steps[stepIndex + 1]?.firstRequest ?? transcript.requests.length;

  return transcript.requests.slice(first, end).flatMap((request, offset) => {
    if (request.thread !== thread) {
      return [];
    }

    const before = transcript.requests
      .slice(0, first + offset)
      .findLast((earlier) => earlier.thread === thread);

    return collectAddedMessages(before?.messages ?? [], request.messages).map((message) => ({
      part: 'a message',
      text: renderMessage(message, null),
    }));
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
