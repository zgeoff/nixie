import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type KeepScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['keepMoment']>;

// The model reads the newest messages from the conversation's log, then keeps all from the oldest of
// them to the newest, with the tool uses between.
export function buildMomentReplies(script: KeepScript): ScriptedReply[] {
  return [
    {
      toolUse: {
        name: 'log_read',
        input: {
          threadID: 'conversation',
          include: ['user', 'assistant'],
          newestFirst: true,
          limit: script.messages,
        },
      },
    },
    {
      toolUse: {
        name: 'moments_keep',
        input: (body: ScriptedBody) => {
          const messageIDs = getMessageIDs(body);

          return { first: messageIDs.at(-1), last: messageIDs.at(0), title: script.title };
        },
      },
    },
  ];
}

const entrySchema = z.looseObject({ messageID: z.string() });
const logSchema = z.looseObject({ entries: z.array(entrySchema).min(1) });

// newest first, as the read asks for them
function getMessageIDs(body: ScriptedBody): string[] {
  const result = collectToolResults(body, 'log_read').at(-1);
  const read = logSchema.safeParse(result?.value).data;

  invariant(read !== undefined, 'the result of the log read holds no message');

  return read.entries.map((entry) => entry.messageID);
}
