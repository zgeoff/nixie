import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type PromptAppend = NonNullable<z.output<typeof controlRoutes.addReply.input>['promptAppend']>;

// The edit names the version that the model read, so the model reads the prompt first.
export function buildPromptReplies(append: PromptAppend): ScriptedReply[] {
  return [
    { toolUse: { name: 'instructions_read', input: { prompt: append.prompt } } },
    {
      toolUse: {
        name: 'instructions_edit',
        input: (body: ScriptedBody) => ({
          prompt: append.prompt,
          ...(append.part === undefined ? {} : { part: append.part }),
          version: findReadVersion(body, append.prompt),
          append: append.text,
          reason: append.reason,
        }),
      },
    },
  ];
}

const readSchema = z.looseObject({ version: z.int().nullable() });

function findReadVersion(body: ScriptedBody, prompt: string): number | null {
  const read = collectToolResults(body, 'instructions_read').findLast(
    (result) => result.input['prompt'] === prompt,
  );

  const found = readSchema.safeParse(read?.value).data;

  invariant(found !== undefined, `the request holds no read of the prompt ${prompt}`);

  return found.version;
}
