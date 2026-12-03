import type { ToolDefinition } from '@heynixie/tools/definition';
import { checkSendArguments } from '../connector/check-send-arguments';
import { phoneDeclarations } from '../connector/phone-declarations';
import { phoneToolNames } from '../connector/phone-tool-names';

// phone.send: queues one text from the assistant's own number. The action's outcome holds the sent
// text's ID and the action's ID. A number that is not in E.164 form and a body over 640 characters
// end the call as plain error text, so neither asks for an approval.
export function buildPhoneSendTool(): ToolDefinition {
  return {
    name: phoneToolNames.send,
    description:
      'Sends a text from your own phone number to one number. Use it when ' +
      '{{ owner.name }} asks you to text someone, or to answer a text. It waits for ' +
      "{{ owner.name }}'s review unless an allow rule covers the number, and an approval " +
      "for one number never covers another. The result holds the sent text's ID when it " +
      "finishes within a few seconds, and the action's ID otherwise.",
    input: {
      type: 'object',
      properties: {
        to: {
          type: 'string',
          description: 'The number to text, in E.164 form, such as +61400000000.',
        },
        body: {
          type: 'string',
          minLength: 1,
          description:
            'The text to send, up to 640 characters, where an emoji counts as 1, such as ' +
            '"Running 10 minutes late".',
        },
      },
      required: ['to', 'body'],
      additionalProperties: false,
    },
    output: { type: 'object' },
    declaration: phoneDeclarations.send,
    execution: 'queued',
    clear: (input) => Promise.resolve(checkSendArguments(input)),
    run: () =>
      Promise.resolve({ status: 'error', message: `${phoneToolNames.send} runs only queued` }),
  };
}
