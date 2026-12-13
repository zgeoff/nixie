import type { DefinitionsInForce } from '@heynixie/definitions';
import type { ToolRun } from '@heynixie/tools/definition';
import { readRunSkillList } from './read-run-skill-list';

export function readStarterSkills(
  inForce: Pick<DefinitionsInForce, 'conversationSkills' | 'skills'> | null,
  run: ToolRun,
): readonly string[] {
  const readable = readRunSkillList(run, inForce);

  const inForceNames = new Set(inForce?.skills.map((skill) => skill.name));

  return readable.filter((name) => inForceNames.has(name));
}
