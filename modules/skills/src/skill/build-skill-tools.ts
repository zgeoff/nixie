import type { ToolDefinition } from '@heynixie/tools/definition';
import type { SkillToolsContext } from '../types';
import { buildSkillEditTool } from './build-skill-edit-tool';
import { buildSkillReadTool } from './build-skill-read-tool';
import { buildSkillRetireTool } from './build-skill-retire-tool';
import { buildSkillWriteTool } from './build-skill-write-tool';

export function buildSkillTools(context: SkillToolsContext): readonly ToolDefinition[] {
  return [
    buildSkillReadTool(context),
    buildSkillWriteTool(context),
    buildSkillEditTool(context),
    buildSkillRetireTool(context),
  ];
}
