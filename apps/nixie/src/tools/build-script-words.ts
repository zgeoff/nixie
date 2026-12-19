import type { ScriptWords } from '@heynixie/scripts';
import { buildToolSchema } from './schema/build-tool-schema.ts';
import { renderZonedTime } from './time/render-zoned-time.ts';
import { buildReplacedValue } from './translate/build-replaced-value.ts';
import type { Replacement } from './translate/build-replaced-value.ts';
import { collectMeaningSlots } from './translate/collect-meaning-slots.ts';
import { resolveToolInput } from './translate/resolve-tool-input.ts';
import { resolveToolOutput } from './translate/resolve-tool-output.ts';
import type { ToolSurfaceOptions } from './types.ts';

// The regular tools' own translation of short IDs and times, for scripts.
export function buildScriptWords(
  surface: Pick<ToolSurfaceOptions, 'shortIDs' | 'zone'>,
): ScriptWords {
  const shortIDs = surface.shortIDs;

  return {
    zone: surface.zone,
    resolveInput: (schema, input, zone) => resolveToolInput(schema, input, shortIDs, zone),
    resolveOutput: async (schema, value, zone) => {
      const translated = await resolveToolOutput(schema, value, shortIDs, zone);

      const replacements: Replacement[] = [];

      // Without the weekday that a model reads, which a script's Date can't take.
      for (const slot of collectMeaningSlots(schema, value, 'time')) {
        if (typeof slot.value === 'number') {
          const shown = renderZonedTime(slot.value, zone);

          replacements.push({ path: slot.path, value: shown.replace(/ \(.*\)$/u, '') });
        }
      }

      for (const slot of collectMeaningSlots(schema, value, 'file')) {
        const shortID =
          typeof slot.value === 'string'
            ? await shortIDs.readShortID({ type: 'files.file', id: slot.value })
            : null;

        if (shortID !== null) {
          replacements.push({ path: slot.path, value: shortID });
        }
      }

      return buildReplacedValue(translated, replacements);
    },
    buildSchema: buildToolSchema,
  };
}
