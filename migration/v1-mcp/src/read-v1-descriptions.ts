import { isRecord, readOptionalText } from '@zgeoff/std';

// Your description of each server by its v1 ID, which v1 kept only in its config file. It reads no
// other value, and gives none for a file that is missing or that isn't YAML.
export async function readV1Descriptions(
  path: string | null,
): Promise<ReadonlyMap<string, string>> {
  const text = path === null ? undefined : await readOptionalText(path);
  const config = text === undefined ? null : parseYAML(text);
  const section = isRecord(config) ? config['mcp'] : null;
  const servers = isRecord(section) ? section['servers'] : null;
  const listed = isRecord(servers) ? servers : {};

  return new Map(
    Object.entries(listed).flatMap(([serverID, server]) => {
      const about = isRecord(server) ? server['description'] : null;

      return typeof about === 'string' ? [[serverID, about] as const] : [];
    }),
  );
}

function parseYAML(text: string): unknown {
  try {
    return Bun.YAML.parse(text);
  } catch {
    return null;
  }
}
