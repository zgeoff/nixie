import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type DrawScript = NonNullable<z.output<typeof controlRoutes.addReply.input>['draw']>;

// The first picture, drawn or brought in from a file, then its edit, its name and its pin. Each step
// names the picture by the result of the one before, so a step after a failed one fails its request.
export function buildImageReplies(script: DrawScript): ScriptedReply[] {
  const profile = script.profile === undefined ? {} : { profile: script.profile };

  const first =
    'file' in script
      ? { name: 'images_import', input: { fileID: script.file } }
      : { name: 'images_draw', input: { prompt: script.prompt, ...profile } };

  const edit = script.edit;
  const newest = edit === undefined ? first.name : 'images_draw';

  return [
    { toolUse: first },
    ...(edit === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'images_draw',
              input: (body: ScriptedBody) => ({
                prompt: edit,
                fromImageID: getImageID(body, first.name),
                ...profile,
              }),
            },
          },
        ]),
    ...(script.pinAs === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'images_name',
              input: (body: ScriptedBody) => ({
                imageID: getImageID(body, newest),
                name: script.pinAs ?? '',
              }),
            },
          },
          {
            toolUse: {
              name: 'images_pin',
              input: (body: ScriptedBody) => ({ imageID: getImageID(body, newest) }),
            },
          },
        ]),
  ];
}

const madeSchema = z.looseObject({ imageID: z.string() });

function getImageID(body: ScriptedBody, tool: string): string {
  const result = collectToolResults(body, tool).at(-1);
  const made = madeSchema.safeParse(result?.value).data;

  invariant(made !== undefined, `the last result of ${tool} names no picture`);

  return made.imageID;
}
