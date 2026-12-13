import type { JSONObject } from '@heynixie/log/records';
import { defineTool, wholeNumber } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { codingDeclarations } from '../connector/coding-declarations';
import { codingToolNames } from '../connector/coding-tool-names';
import { readStartStates } from '../start/read-start-states';
import type { CodingAdapter, CodingContext, SessionRead } from '../types';
import { codingTaskInput } from './coding-task-input';
import { collectTail } from './collect-tail';
import { readCodingNotes } from './read-coding-notes';
import { readToolBinding } from './read-tool-binding';
import { toCutText } from './to-cut-text';

const cutTextSchema = z.strictObject({ text: z.string(), cut: z.boolean() });

const noteSchema = z.strictObject({
  at: z.string(),
  label: z.enum(['progress', 'blocked', 'decision']),
  text: z.string(),
  part: z.int().positive().exactOptional(),
});

const notesInput = z
  .strictObject({
    before: z
      .string()
      .max(100)
      .exactOptional()
      .describe(
        'Pass next from the previous page, even if empty. Leave it out for the newest notes.',
      ),
  })
  .exactOptional()
  .describe(
    'Pass {} to read only the notes saved for this task, even offline or after it ends. ' +
      'You get up to 20 notes and 8,000 characters, newest first. Long notes span numbered parts. ' +
      'Leave out prompt and tail.',
  );

const outputSchema = z.strictObject({
  state: z.string().exactOptional(),
  proposalID: z.string().exactOptional(),
  question: z.string().nullable().exactOptional(),
  lastReply: z.union([z.null(), cutTextSchema]).exactOptional(),
  prompt: z.union([z.null(), cutTextSchema]).exactOptional(),
  tail: z.unknown().exactOptional(),
  notes: z.array(noteSchema).exactOptional(),
  next: z.string().exactOptional(),
});

// Read the live session or a local page of notes. Every text is outside content.
export function buildCodingReadTool(
  context: CodingContext,
  adapter: CodingAdapter,
): ToolDefinition {
  return defineTool({
    name: codingToolNames.read,
    description:
      "Reads a coding task's session: its state, any question it waits on, and the last " +
      '2,000 characters of its last reply. Use it when the session wakes you, or before you ' +
      'steer it. Before it starts, you can see starting, awaiting_approval with the proposal ' +
      'ID, or unknown if nixie cannot confirm the start. Pass notes to catch up on unwatched notes.',
    input: z.strictObject({
      task: codingTaskInput,
      notes: notesInput,
      prompt: z
        .boolean()
        .exactOptional()
        .describe(
          'true to add the last 2,000 characters of the input that waits in the session. ' +
            'Leave it out to skip it.',
        ),
      tail: wholeNumber()
        .min(1)
        .max(5)
        .exactOptional()
        .describe(
          'How many of its newest turns to add, from 1 to 5, up to 8,000 characters in all, ' +
            'such as 2. Leave it out for none.',
        ),
    }),
    output: outputSchema,
    declaration: codingDeclarations.read,
    execution: 'direct',
    run: async (call) => {
      const input = call.input;

      if (input.notes !== undefined) {
        if (input.prompt !== undefined || input.tail !== undefined) {
          return { status: 'error', message: 'To read notes, leave out prompt and tail.' };
        }

        return readCodingNotes(context.tasks.log, adapter.id, input.task, input.notes.before);
      }

      const found = await readToolBinding(context, adapter, input.task);

      if (found.status === 'refused') {
        if (found.isStarting === true) {
          const states = await readStartStates(context.tasks, [input.task]);

          const result = states.get(input.task);

          if (result !== undefined) {
            return { status: 'ok', result };
          }
        }

        return { status: 'error', message: found.sentence };
      }

      const reply = await adapter.read(
        { id: found.binding.sessionID },
        { prompt: input.prompt === true, tailTurns: input.tail ?? 0 },
      );

      if (reply.status !== 'ok') {
        return { status: 'error', message: `nixie could not read the session: ${reply.reason}.` };
      }

      return {
        status: 'ok',
        result: buildReadResult(reply.value, {
          prompt: input.prompt === true,
          tail: input.tail ?? 0,
        }),
      };
    },
  });
}

const replyLimit = 2000;
const promptLimit = 2000;
const tailLimit = 8000;

interface ReadAsked {
  readonly prompt: boolean;
  readonly tail: number;
}

function buildReadResult(read: SessionRead, asked: ReadAsked): JSONObject {
  return {
    state: read.state,
    question: read.question,
    lastReply: read.lastReply === null ? null : toCutText(read.lastReply, replyLimit),
    ...(asked.prompt
      ? { prompt: read.prompt === null ? null : toCutText(read.prompt, promptLimit) }
      : {}),
    ...(asked.tail > 0
      ? {
          tail:
            read.tail === 'unsupported'
              ? { unsupported: true }
              : collectTail(read.tail, asked.tail, tailLimit),
        }
      : {}),
  };
}
