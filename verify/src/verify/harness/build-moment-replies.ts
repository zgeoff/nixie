import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type MomentScript = Pick<
  z.output<typeof controlRoutes.addReply.input>,
  'keepMoment' | 'reflectMoment'
>;

export function buildMomentReplies(script: MomentScript): ScriptedReply[] {
  return [
    ...(script.keepMoment === undefined ? [] : buildKeep(script.keepMoment)),
    ...(script.reflectMoment === undefined ? [] : buildReflection(script.reflectMoment)),
  ];
}

// The model reads the newest messages from the conversation's log, then keeps all from the oldest of
// them to the newest, with the tool uses between.
function buildKeep(script: NonNullable<MomentScript['keepMoment']>): ScriptedReply[] {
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

// A reflection names the version that the model read, so the model reads the moment first.
function buildReflection(script: NonNullable<MomentScript['reflectMoment']>): ScriptedReply[] {
  const momentID = script.moment;

  return [
    { toolUse: { name: 'moments_read', input: { momentID } } },
    {
      toolUse: {
        name: 'moments_reflect',
        input: (body: ScriptedBody) => ({
          momentID,
          version: getReadVersion(body, momentID),
          text: script.text,
        }),
      },
    },
  ];
}

const readSchema = z.looseObject({ version: z.int() });

function getReadVersion(body: ScriptedBody, momentID: string): number {
  const read = collectToolResults(body, 'moments_read').findLast(
    (result) => result.input['momentID'] === momentID,
  );

  const found = readSchema.safeParse(read?.value).data;

  invariant(found !== undefined, `the request holds no read of the moment ${momentID}`);

  return found.version;
}
