import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectToolResults } from './collect-tool-results.ts';
import type { controlRoutes } from './control-routes.ts';
import type { ScriptedBody, ScriptedReply } from './types.ts';

type SkillScript = Pick<
  z.output<typeof controlRoutes.addReply.input>,
  'skillRead' | 'skillWrite' | 'skillEdit' | 'skillRetire'
>;

// The model reads skills, writes a new one, replaces a passage of one, and retires one, in that order.
export function buildSkillReplies(script: SkillScript): ScriptedReply[] {
  const write = script.skillWrite;
  const edit = script.skillEdit;

  return [
    ...(script.skillRead?.names ?? []).map((name) => ({
      toolUse: { name: 'skills_read', input: { name } },
    })),
    ...(write === undefined
      ? []
      : [
          {
            toolUse: {
              name: 'skills_write',
              input: {
                name: write.name,
                files: [
                  {
                    path: 'SKILL.md',
                    text: `---\nname: ${write.name}\ndescription: ${write.description}\n---\n${write.text}\n`,
                  },
                ],
              },
            },
          },
        ]),
    ...(edit === undefined
      ? []
      : [
          { toolUse: { name: 'skills_read', input: { name: edit.name } } },
          {
            toolUse: {
              name: 'skills_edit',
              input: (body: ScriptedBody) => ({
                name: edit.name,
                version: getReadVersion(body, edit.name),
                changes: [{ find: edit.find, replace: edit.replace }],
              }),
            },
          },
        ]),
    ...(script.skillRetire === undefined
      ? []
      : [{ toolUse: { name: 'skills_retire', input: { name: script.skillRetire } } }]),
  ];
}

const readSchema = z.looseObject({ version: z.string() });

// The edit names the version that the model read, so the model reads the skill first.
function getReadVersion(body: ScriptedBody, name: string): string {
  const read = collectToolResults(body, 'skills_read').findLast(
    (result) => result.input['name'] === name,
  );

  const found = readSchema.safeParse(read?.value).data;

  invariant(found !== undefined, `the request holds no read of the skill ${name}`);

  return found.version;
}
