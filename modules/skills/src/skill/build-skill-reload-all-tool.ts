import { defineTool } from '@heynixie/tools/definition';
import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import { runSkillReload } from './run-skill-reload';
import { skillReloadOutput } from './skill-reload-output';

export function buildSkillReloadAllTool(context: SkillToolsContext): ToolDefinition {
  return defineTool({
    name: 'skill.reload_all',
    description:
      'Moves all of your skills to their newest versions, from now on, and returns the old ' +
      'and new version of each. A skill added to your list joins, and one removed leaves. ' +
      'Use it when {{ owner.name }} says the skills changed. For one skill, use ' +
      'skill.reload. Your skill list shows the change from the next turn, so read a changed ' +
      'skill again with skill.read.',
    input: z.strictObject({}),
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
  });
}
