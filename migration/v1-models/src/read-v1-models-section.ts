import { isRecord, readOptionalText } from '@zgeoff/std';

export type V1ModelsSection =
  | { readonly kind: 'not-given' }
  | { readonly kind: 'read'; readonly models: unknown; readonly hasSpendStop: boolean }
  | { readonly kind: 'unreadable'; readonly detail: string };

// The models section of v1's config file, and whether a spendStop section stands beside it. It
// reads no other value, and resolves no credential reference, environment value or key file.
export async function readV1ModelsSection(path: string | null): Promise<V1ModelsSection> {
  if (path === null) {
    return { kind: 'not-given' };
  }

  const text = await readOptionalText(path);

  if (text === undefined) {
    return {
      kind: 'unreadable',
      detail:
        'the v1 config file is not there: give the path of the config.yaml v1 started with, or leave it out',
    };
  }

  let parsed: unknown;

  try {
    parsed = Bun.YAML.parse(text);
  } catch {
    return {
      kind: 'unreadable',
      detail: "the v1 config file isn't YAML v1 could read: give the config.yaml v1 started with",
    };
  }

  if (!isRecord(parsed)) {
    return { kind: 'read', models: undefined, hasSpendStop: false };
  }

  return {
    kind: 'read',
    models: parsed['models'],
    hasSpendStop: parsed['spendStop'] !== undefined,
  };
}
