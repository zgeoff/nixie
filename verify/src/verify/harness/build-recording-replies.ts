import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type RecordingQuestion = NonNullable<z.output<typeof controlRoutes.addReply.input>['askRecording']>;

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

const textBlock = z.object({ type: z.literal('text'), text: z.string() });

function getLastFileID(body: ScriptedBody): string {
  let fileID: string | undefined;

  for (const message of body.messages ?? []) {
    if (message.role !== 'user') {
      continue;
    }

    const blocks =
      typeof message.content === 'string'
        ? [{ type: 'text', text: message.content }]
        : (z.array(z.unknown()).safeParse(message.content).data ?? []);

    for (const block of blocks) {
      const text = textBlock.safeParse(block).data?.text ?? '';

      for (const owner of text.matchAll(/^<owner-message [^\n]*>\n.*?^<\/owner-message>/gmsu)) {
        for (const marker of owner[0].matchAll(
          /^<dropped-audio [^\n]*? file="(?<fileID>fle_\w+)"/gmu,
        )) {
          fileID = marker.groups?.['fileID'];
        }
      }
    }
  }

  invariant(fileID !== undefined, 'the request names no recording');

  return fileID;
}
