import { join } from 'node:path';
import { isRecord, readOptionalText } from '@zgeoff/std';
import type { V1CallsSource } from './types.ts';

export interface V1CallsFiles {
  // The config.yaml that v1 started with, or null when none was given.
  readonly v1ConfigFile: string | null;

  // v1's definitions folder, or null when none was given.
  readonly definitionsDir: string | null;
}

// Reads what v1 kept about calls outside its store. It resolves no credential.
export async function readV1VoiceFiles(
  files: V1CallsFiles,
): Promise<Omit<V1CallsSource, 'isDoNotDisturbOn'>> {
  const config =
    files.v1ConfigFile === null ? undefined : await readOptionalText(files.v1ConfigFile);

  const readDefinition = async (name: string) => {
    if (files.definitionsDir === null) {
      return null;
    }

    const text = await readOptionalText(join(files.definitionsDir, 'voice', name));

    return text ?? null;
  };

  return {
    voice: config === undefined ? null : parseVoiceSection(config),
    voiceFile: await readDefinition('voice.yaml'),
    linesFile: await readDefinition('lines.yaml'),
  };
}

// The import refuses a config that is no YAML before any importer converts.
function parseVoiceSection(config: string): unknown {
  try {
    const parsed: unknown = Bun.YAML.parse(config);

    return isRecord(parsed) ? (parsed['voice'] ?? null) : null;
  } catch {
    return null;
  }
}
