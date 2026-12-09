import type { ScriptedModelRequest, ScriptedReply } from '@heynixie/testing';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { collectBodyMatches } from './collect-body-matches';

type ScriptedBody = NonNullable<ScriptedModelRequest['body']>;

interface TaskSkillScript {
  // the skills the start names, which the task reads first
  readonly skills?: readonly string[] | undefined;

  // more skills the task reads after those
  readonly skillReads?: readonly string[] | undefined;

  readonly skillReport?: { readonly answer: string } | undefined;
}

interface ReplyCondition {
  readonly when: (body: ScriptedBody) => boolean;
}

// The task's report quotes what its read of the start's first skill returned, so the report shows
// whether the read gave the skill's own instructions; a request with no such read fails instead.
export function buildTaskSkillReplies(
  script: TaskSkillScript,
  forTask: ReplyCondition,
): ScriptedReply[] {
  const reads = [...(script.skills ?? []), ...(script.skillReads ?? [])].map((name) => ({
    toolUse: { name: 'mcp__nixie__skill_read', input: { name } },
    when: forTask.when,
  }));

  if (script.skillReport === undefined) {
    return reads;
  }

  const [name] = script.skills ?? [];

  invariant(name !== undefined, 'a skill report needs a skill that the start names');

  return [
    ...reads,
    {
      toolUse: {
        name: 'mcp__nixie__task_report',
        input: (body: ScriptedBody) => ({ summary: readSkillText(body, name) }),
      },
      when: forTask.when,
    },
  ];
}

const skillReadUseSchema = z.looseObject({
  type: z.literal('tool_use'),
  id: z.string(),
  name: z.literal('mcp__nixie__skill_read'),
  input: z.looseObject({ name: z.string() }),
});

const toolResultBlockSchema = z.looseObject({
  type: z.literal('tool_result'),
  tool_use_id: z.string(),
  content: z.unknown(),
});

const skillReadSchema = z.looseObject({ skill: z.string(), text: z.string() });

// Only the result block of the task's own skill.read call counts, matched by the call's ID, so a
// message that quotes the same skill can't stand in for the read.
function readSkillText(body: ScriptedBody, name: string): string {
  const blocks = (body.messages ?? []).flatMap(
    (message) => z.array(z.unknown()).safeParse(message.content).data ?? [],
  );

  const read = blocks
    .map((block) => skillReadUseSchema.safeParse(block).data)
    .findLast((use) => use?.input.name === name);

  invariant(read !== undefined, `the request holds no read of the skill ${name}`);

  const result = blocks
    .map((block) => toolResultBlockSchema.safeParse(block).data)
    .find((block) => block?.tool_use_id === read.id);

  const skill = collectBodyMatches(
    { messages: [{ role: 'user', content: result?.content }] },
    skillReadSchema,
  ).find((match) => match.skill === name);

  invariant(skill !== undefined, `the read of the skill ${name} returned no skill text`);

  return skill.text;
}
