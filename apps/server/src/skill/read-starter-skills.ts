import type { DefinitionsInForce } from '@heynixie/definitions';
import type { Log } from '@heynixie/log/records';
import { loadSkillPin } from '@heynixie/skills';
import type { ToolRun } from '@heynixie/tools/definition';
import { readRunSkillList } from './read-run-skill-list';

// The skills a run may pass to a task it starts: those its own skill.read can read, which is the
// thread's pin once it has one, and still in force, because a task pins from the skills in force.
// Reading records no pin, because a start's policy check plans the start too.
export async function readStarterSkills(
  log: Log,
  inForce: Pick<DefinitionsInForce, 'conversationSkills' | 'skills'> | null,
  run: ToolRun,
): Promise<readonly string[]> {
  const list = readRunSkillList(run, inForce);

  const pin = await loadSkillPin(log, run.thread);

  const readable =
    pin === null
      ? list
      : pin
          .map((skill) => skill.name)
          .filter((name) => run.skills === undefined || list.includes(name));

  const inForceNames = new Set(inForce?.skills.map((skill) => skill.name));

  return readable.filter((name) => inForceNames.has(name));
}
