import { voiceDefinitionSection } from '@heynixie/calls';
import { definitionSections } from '@heynixie/definitions';
import type { DefinitionSection } from '@heynixie/definitions';
import { mcpDefinitionSection } from '@heynixie/mcp';

interface DefinitionSectionsConfig {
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

  definitionSections.set(sections);
  definitionSections.setKeptFolders([mcpDefinitionSection.folder]);
}
