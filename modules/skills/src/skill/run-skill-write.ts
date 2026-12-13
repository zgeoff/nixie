import { createShortID } from '@heynixie/db/database';
import type { ToolCall, ToolContext, ToolOutcome } from '@heynixie/tools/definition';
import { addRelatedMemory } from '@heynixie/tools/related';
import type { SkillToolsContext } from '../types';
import type { SkillWritePlan } from './types';
import { writeAppliedSkill } from './write-applied-skill';

export async function runSkillWrite(
  context: SkillToolsContext,
  call: Pick<ToolCall, 'callID' | 'tool'>,
  tool: ToolContext,
  plan: SkillWritePlan,
): Promise<ToolOutcome> {
  if (plan.status === 'error') {
    return plan;
  }

  const run = tool.run;
  const skill = plan.skill;

  const isApplied = await writeAppliedSkill(context.log, {
    writeID: createShortID(),
    skill,
    baseHash: plan.baseHash,
    rule: tool.allowedBy ?? null,
    thread: run.thread,
    definitions: plan.definitions,
    provenance: { runID: run.runID, callID: call.callID, profile: run.model.profile },
    at: context.clock.now(),
    ...(run.requireUncut === undefined ? {} : { requireUncut: run.requireUncut }),
  });

  if (!isApplied) {
    return {
      status: 'error',
      message: `${skill.name} changed since you read it, so nothing was written. Read it again with skill.read`,
    };
  }

  await context.runInForceSeed();

  return addRelatedMemory(
    {
      status: 'ok',
      result: {
        status: 'applied',
        message: `Applied ${skill.name}.`,
        ...(call.tool === 'skill.edit' ? { version: skill.skillHash } : {}),
      },
    },
    context.relatedMemory,
    { callID: call.callID, text: [skill.name, ...skill.files.values()].join('\n') },
  );
}
