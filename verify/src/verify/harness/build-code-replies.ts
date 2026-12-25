import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

// A run of the program, and the send of the first file it wrote. The send names the file by the ID
// that the run's result gave, so a run that wrote no file fails the request instead.
export function buildCodeReplies(
  code: NonNullable<z.output<typeof controlRoutes.addReply.input>['codeRun']>,
): ScriptedReply[] {
  return [
    {
      toolUse: {
        name: 'code_run',
        input: {
          language: code.language,
          program: code.program,
          ...(code.files === undefined
            ? {}
            : { files: code.files.map((given) => ({ path: given.path, fileID: given.file })) }),
          ...(code.skills === undefined ? {} : { skills: code.skills }),
        },
      },
    },
    ...(code.send === true
      ? [
          {
            toolUse: {
              name: 'files_send',
              input: (body: ScriptedBody) => ({
                fileID: getWrittenFileID(body),
                ...(code.caption === undefined ? {} : { caption: code.caption }),
              }),
            },
          },
        ]
      : []),
  ];
}

// The assistant reads a file field as an object with the file's short ID under file.
const fileSchema = z.looseObject({ fileID: z.looseObject({ file: z.string() }) });
const ranSchema = z.looseObject({ files: z.array(fileSchema) });

function getWrittenFileID(body: ScriptedBody): string {
  const result = collectToolResults(body, 'code_run').at(-1);
  const ran = ranSchema.safeParse(result?.value).data;
  const fileID = ran?.files[0]?.fileID.file;

  invariant(fileID !== undefined, 'the result of the code run names no file');

  return fileID;
}
