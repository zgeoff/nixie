import type { ToolDefinition } from '@heynixie/tools/definition';
import { z } from 'zod';
import type { SkillToolsContext } from '../types';
import { runSkillReload } from './run-skill-reload';
import { skillNameInput } from './skill-name-input';
import { skillReloadOutput } from './skill-reload-output';

const reloadArguments = z.object({ name: z.string() });

export function buildSkillReloadTool(context: SkillToolsContext): ToolDefinition {
  return {
    name: 'skill.reload',
    description:
      'Moves one of your skills to its newest version, from now on, and returns its old and ' +
      'new version. Use it when {{ owner.name }} says the skill changed, or after a ' +
      'skill.write applies. To move every skill, use skill.reload_all. Your skill list shows ' +
      'the new version from the next turn, and a skill you read before stays as you read it, ' +
      'so read it again with skill.read.',
    input: {
      type: 'object',
      properties: { name: skillNameInput },
      required: ['name'],
      additionalProperties: false,
    },
    output: skillReloadOutput,
    declaration: {
      effects: ['note'],
      destinations: [],
      amount: null,
      content: [],
      results: { skills: 'owner_data' },
    },
    execution: 'direct',
    run: (call, tool) => runSkillReload(context, tool.run, reloadArguments.parse(call.input).name),
  };
}
