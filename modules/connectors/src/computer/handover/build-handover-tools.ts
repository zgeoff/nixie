import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { ComputerToolOptions } from '../computer-tool-options';
import { refuseComputer } from '../run-computer-call';

// The tools by which the assistant asks the user to take the desktop, withdraws the ask, and takes
// the desktop back. They belong to the conversation alone.
export function buildHandoverTools(options: ComputerToolOptions): readonly ToolDefinition[] {
  return [buildHandoverTool(options), buildCancelTool(options), buildTakeBackTool(options)];
}

export const handoverToolNames = [
  'computer.handover',
  'computer.handover_cancel',
  'computer.take_back',
] as const;

const maxReasonChars = 500;
const handoverArguments = z.object({ reason: z.string().min(1).max(maxReasonChars) });

function buildHandoverTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.handover',
    description: [
      'Asks {{ owner.name }} to take over your computer, and shows your reason on a banner in ',
      "every open window of nixie's app. Use it for what only a person can do, such as a ",
      'CAPTCHA, a check by their bank, or a page that wants a person. Use it too for a sign-up ',
      'that wants a phone number or a texted code, when you have no phone tools or the site ',
      'refuses your number. The computer stays yours until {{ owner.name }} takes over. Then ',
      'your clicks, typing and commands wait, other changes are refused with TAKEN_OVER, and ',
      'you can still read the screen. A message tells you when they hand it back or the ask ',
      'lapses. One ask stands at a time, so a second is refused with ALREADY_ASKED.',
    ].join(''),
    input: {
      type: 'object',
      properties: {
        reason: {
          type: 'string',
          minLength: 1,
          maxLength: maxReasonChars,
          description: `What they will find and why it needs them, up to ${String(maxReasonChars)} characters, such as "itch.io asks for a CAPTCHA".`,
        },
      },
      required: ['reason'],
      additionalProperties: false,
    },
    output: {
      type: 'object',
      properties: { asked: { type: 'boolean' }, refused: { type: 'object' } },
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: ['reason'],
      results: { asked: 'owner_data', refused: 'untrusted' },
    },
    execution: 'direct',
    run: async (call) => {
      const input = handoverArguments.parse(call.input);

      const asked = await options.computer.handover.ask(input.reason);

      if (asked.kind === 'asked') {
        return { status: 'ok', result: { asked: true } };
      }

      return {
        status: 'ok',
        ...(asked.kind === 'already_asked'
          ? refuseComputer(
              'ALREADY_ASKED',
              'an ask for a take-over already stands; wait for the user, or cancel it first',
            )
          : refuseComputer('TAKEN_OVER', 'the user already holds the computer')),
      };
    },
  };
}

function buildCancelTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.handover_cancel',
    description: [
      'Withdraws your standing ask for {{ owner.name }} to take over the computer, and clears ',
      'its banner. Use it when you got past the problem or gave up on it. With no ask ',
      'standing, it is refused with NOT_ASKED. To end a take-over that has started, use ',
      'computer.take_back.',
    ].join(''),
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: { cancelled: { type: 'boolean' }, refused: { type: 'object' } },
      additionalProperties: false,
    },
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { cancelled: 'owner_data', refused: 'untrusted' },
    },
    execution: 'direct',
    run: async () => {
      const cancelled = await options.computer.handover.cancel();

      return {
        status: 'ok',
        ...(cancelled.kind === 'cancelled'
          ? { result: { cancelled: true } }
          : refuseComputer('NOT_ASKED', 'no ask for a take-over stands')),
      };
    },
  };
}

function buildTakeBackTool(options: ComputerToolOptions): ToolDefinition {
  return {
    name: 'computer.take_back',
    description: [
      'Takes the computer back from {{ owner.name }} at once, and their input stops reaching ' +
        'the desktop. Use it only when you can no longer wait for them to hand it back, because ' +
        'they are at the screen and may lose what they were doing, such as a half-solved ' +
        "CAPTCHA. When they don't hold the computer, it is refused with NOT_TAKEN_OVER.",
    ].join(''),
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: {
      type: 'object',
      properties: { durationSeconds: { type: 'number' }, refused: { type: 'object' } },
      additionalProperties: false,
    },
    declaration: {
      effects: ['computer_take_back'],
      destinations: [],
      amount: null,
      content: [],
      results: { durationSeconds: 'owner_data', refused: 'untrusted' },
    },
    execution: 'direct',
    run: async () => {
      const ended = await options.computer.takeover.end('assistant');

      return {
        status: 'ok',
        ...(ended.kind === 'ended'
          ? { result: { durationSeconds: ended.durationSeconds } }
          : refuseComputer('NOT_TAKEN_OVER', 'the user does not hold the computer')),
      };
    },
  };
}
