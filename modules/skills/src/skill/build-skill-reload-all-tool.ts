import type { ToolDefinition } from '@heynixie/tools/definition';
import type { SkillToolsContext } from '../types';
import { runSkillReload } from './run-skill-reload';
import { skillReloadOutput } from './skill-reload-output';

export function buildSkillReloadAllTool(context: SkillToolsContext): ToolDefinition {
  return {
    name: 'skill.reload_all',
    description:
      'Moves all of your skills to their newest versions from the definitions, for the rest of ' +
      'this task, and returns the old and new version of each. A skill added to your list joins, ' +
      'and one removed leaves. The catalog shows the change from the next turn.',
    input: { type: 'object', properties: {}, additionalProperties: false },
    output: skillReloadOutput,
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { skills: 'owner_data' },
    },
    execution: 'direct',
    run: (_call, tool) => runSkillReload(context, tool.run, null),
  };
}
