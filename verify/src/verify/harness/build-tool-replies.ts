import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import { getUserMessageID } from './get-user-message-id.ts';
import type { ScriptedReply } from './types.ts';

type ToolScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['toolUses']>;

const MESSAGE_MARK = '$message';

// The calls in order. The model reads the user's newest message from the log first when a call names it.
export function buildToolReplies(toolUses: ToolScript): ScriptedReply[] {
  const readsMessage = JSON.stringify(toolUses).includes(`"${MESSAGE_MARK}"`);

  return [
    ...(readsMessage
      ? [
          {
            toolUse: {
              name: 'log_read',
              input: { threadID: 'conversation', include: ['user'], newestFirst: true, limit: 1 },
            },
          },
        ]
      : []),
    ...toolUses.map((use): ScriptedReply => {
      const isNaming = JSON.stringify(use.input).includes(`"${MESSAGE_MARK}"`);

      return isNaming
        ? {
            toolUse: {
              name: use.name,
              input: (body) => replaceMark(use.input, getUserMessageID(body)),
            },
          }
        : { toolUse: use };
    }),
  ];
}

function replaceMark(
  input: ToolScript[number]['input'],
  messageID: string,
): ToolScript[number]['input'] {
  return Object.fromEntries(
    Object.entries(input).map(([name, value]) => [
      name,
      Array.isArray(value)
        ? value.map((item) => (item === MESSAGE_MARK ? messageID : item))
        : value,
    ]),
  );
}
