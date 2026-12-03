import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import { phoneDeclarations } from '../connector/phone-declarations';
import { phoneToolNames } from '../connector/phone-tool-names';
import type { TextForgetter } from '../types';
import { textInput } from './text-input';

const inputSchema = z.strictObject({ text: z.string() });

// phone.forget: erases nixie's copy of one received text, the wakes that showed it and every copy
// in a session. The text stays at the provider.
export function buildPhoneForgetTool(forgetter: TextForgetter): ToolDefinition {
  return {
    name: phoneToolNames.forget,
    description:
      'Erases one text that your own phone received, for good: its sender, its body and ' +
      'every wake that showed it, from your records and sessions. Use it when ' +
      '{{ owner.name }} asks you to forget a text, or for a code you no longer need. It ' +
      'cannot be undone. The text stays at the phone provider. It hides at once, and the ' +
      'erasing finishes after your turn.',
    input: {
      type: 'object',
      properties: { text: textInput },
      required: ['text'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { text: { type: 'string' }, status: { type: 'string', enum: ['forgetting'] } },
      required: ['text', 'status'],
      additionalProperties: false,
    },
    declaration: phoneDeclarations.forget,
    execution: 'direct',
    run: async (call, toolContext) => {
      const parsed = inputSchema.safeParse(call.input);

      if (!parsed.success) {
        return { status: 'error', message: z.prettifyError(parsed.error) };
      }

      const forgotten = await forgetter.forgetBeside({
        text: parsed.data.text,
        thread: toolContext.run.thread,
      });

      if (forgotten.status === 'refused') {
        return { status: 'error', message: `UNKNOWN_TEXT: no text has the ID ${parsed.data.text}` };
      }

      if (forgotten.status === 'unavailable') {
        return { status: 'error', message: 'the forget of a text has not started yet; try again' };
      }

      return {
        status: 'ok',
        result: { text: forgotten.shortID, status: 'forgetting' },
        record: { text: forgotten.shortID },
      };
    },
  };
}
