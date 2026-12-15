import { readFile } from 'node:fs/promises';
import { isRecord } from '@zgeoff/std';
import { serverConfigSchema } from '../config/server-config-schema';

export interface HealthAddress {
  readonly host: string;
  readonly port: number;
}

// Reads only the server section, so the probe never loads the schemas of the other sections. Like
// the full loader, it ignores a key it does not know and takes the defaults for a missing section.
export async function readHealthAddress(path: string): Promise<HealthAddress> {
  const text = await readFile(path, 'utf8');

  const raw = parseYAML(path, text);
  const section = isRecord(raw) ? raw['server'] : undefined;

  // only a missing section takes the defaults; an explicit null is refused, as the full loader does
  const copy = copySection(section);
  const server = parseServerSection(path, copy);

  // A server on a wildcard address answers on loopback inside its container.
  const isWildcard = ['0.0.0.0', '::'].includes(server.hostname);

  return { host: isWildcard ? '127.0.0.1' : server.hostname, port: server.port };
}

function parseYAML(path: string, text: string): unknown {
  try {
    return Bun.YAML.parse(text);
  } catch {
    throw new Error(`nixie refuses the deployment configuration in ${path}: it is not YAML`);
  }
}

function copySection(section: unknown): unknown {
  if (isRecord(section)) {
    return { ...section };
  }

  return section === undefined ? {} : section;
}

function parseServerSection(path: string, section: unknown) {
  for (;;) {
    const result = serverConfigSchema.safeParse(section);

    if (result.success) {
      return result.data;
    }

    const unrecognized = result.error.issues.filter((issue) => issue.code === 'unrecognized_keys');

    if (!isRecord(section) || unrecognized.length !== result.error.issues.length) {
      const issues = result.error.issues
        .filter((issue) => unrecognized.length === 0 || issue.code !== 'unrecognized_keys')
        .map((issue) => `${['server', ...issue.path].join('.')}: ${issue.message}`);

      throw new Error(
        `nixie refuses the deployment configuration in ${path}:\n${issues.join('\n')}`,
      );
    }

    for (const issue of unrecognized) {
      for (const key of issue.keys) {
        Reflect.deleteProperty(section, key);
      }
    }
  }
}
