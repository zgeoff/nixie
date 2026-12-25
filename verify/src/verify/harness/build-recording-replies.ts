import invariant from 'tiny-invariant';
import type { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type RecordingQuestion = NonNullable<z.output<typeof controlRoutes.addReply.input>['askRecording']>;

// A question about a recording. With no ID given, it names the last file that the request names, as
// a model does after you send one.
export function buildRecordingReplies(
  asked: RecordingQuestion,
  filter: Pick<ScriptedReply, 'when'> = {},
): ScriptedReply[] {
  const { fileID, ...question } = asked;

  return [
    {
      toolUse: {
        name: 'recordings_ask',
        input: (body: ScriptedBody) => ({ fileID: fileID ?? getLastFileID(body), ...question }),
      },
      ...filter,
    },
  ];
}

function getLastFileID(body: ScriptedBody): string {
  const fileID = JSON.stringify(body.messages ?? [])
    .match(/\bfle_\w+/gu)
    ?.at(-1);

  invariant(fileID !== undefined, 'the request names no file');

  return fileID;
}
