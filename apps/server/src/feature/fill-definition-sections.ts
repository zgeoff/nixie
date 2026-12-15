import { voiceDefinitionSection } from '@heynixie/calls';
import { definitionSections, moduleSkills } from '@heynixie/definitions';
import type { DefinitionSection } from '@heynixie/definitions';
import { widgetSkill } from '@heynixie/devices';
import { mcpDefinitionSection } from '@heynixie/mcp';

interface DefinitionSectionsConfig {
  readonly devices?: unknown;
  readonly voice?: unknown;
  readonly mcp?: unknown;
}

// Fills the folders of the definitions that the features add, and leaves out those of a feature that
// is off. It runs before any part starts, because the seed of the definitions reads the list.
export function fillDefinitionSections(config: DefinitionSectionsConfig): void {
  const sections: readonly DefinitionSection[] = [
    ...(config.voice === undefined ? [] : [voiceDefinitionSection]),
    ...(config.mcp === undefined ? [] : [mcpDefinitionSection]),
  ];

  moduleSkills.set([{ ...widgetSkill, isEnabled: config.devices !== undefined }]);
  definitionSections.set(sections);
  definitionSections.setKeptFolders([mcpDefinitionSection.folder]);
}
