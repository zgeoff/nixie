import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import { getUserMessageID } from './get-user-message-id.ts';
import type { ScriptedReply } from './types.ts';

type ToolCalls = NonNullable<z.output<typeof controlRoutes.addReply.input>['toolCalls']>['calls'];

const MESSAGE_MARK = '$message';

// The calls in order. The model reads the user's newest message from the log first when a call names it.
export function buildToolReplies(
  calls: ToolCalls,
  asker: Pick<ScriptedReply, 'when'>,
): ScriptedReply[] {
  const readsMessage = JSON.stringify(calls).includes(`"${MESSAGE_MARK}"`);

  return [
    ...(readsMessage
      ? [
          {
            toolUse: {
              name: 'log_read',
              input: { threadID: 'conversation', include: ['user'], newestFirst: true, limit: 1 },
            },
            ...asker,
          },
        ]
      : []),
    ...calls.map((call): ScriptedReply => {
      const isNaming = JSON.stringify(call.input).includes(`"${MESSAGE_MARK}"`);

      return isNaming
        ? {
            toolUse: {
              name: call.name,
              input: (body) => replaceMark(call.input, getUserMessageID(body)),
            },
            ...asker,
          }
        : { toolUse: call, ...asker };
    }),
  ];
}

function replaceMark(
  input: ToolCalls[number]['input'],
  messageID: string,
): ToolCalls[number]['input'] {
  return Object.fromEntries(
    Object.entries(input).map(([name, value]) => [
      name,
      Array.isArray(value)
        ? value.map((item) => (item === MESSAGE_MARK ? messageID : item))
        : value,
    ]),
  );
}
