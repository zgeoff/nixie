import { SILENT_END_NAME } from '../constants.ts';
import { buildSilentEndTool } from './build-silent-end-tool.ts';
import type { Definitions, SentDefinitions } from './types.ts';

// The prompt and the tools that start loaded, whose change opens a new transcript. The silent end is the
// loop's own, so no other tool takes its name.
export function pickStartingDefinitions(
  definitions: Pick<Definitions, 'system' | 'loaded' | 'versions'>,
): SentDefinitions {
  return {
    system: definitions.system,
    ...(definitions.versions === undefined ? {} : { versions: definitions.versions }),
    tools: [
      ...definitions.loaded.filter((tool) => tool.name !== SILENT_END_NAME),
      buildSilentEndTool(),
    ],
  };
}
