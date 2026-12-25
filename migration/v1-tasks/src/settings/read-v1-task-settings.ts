import { isRecord, readOptionalText } from '@zgeoff/std';

export type V1TaskSettings =
  | { readonly kind: 'not-given' }
  | {
      readonly kind: 'read';

      // models.limits.taskRun, the limits v1 held a task run to.
      readonly taskRun: unknown;

      // tasks.messaging.hopLimit, how many times in a row v1's threads could wake each other.
      readonly hopLimit: unknown;
    }
  | { readonly kind: 'unreadable'; readonly detail: string };

// The settings for tasks in v1's config file. It reads no other value.
export async function readV1TaskSettings(path: string | null): Promise<V1TaskSettings> {
  if (path === null) {
    return { kind: 'not-given' };
  }

  const text = await readOptionalText(path);

  if (text === undefined) {
    return { kind: 'unreadable', detail: 'the v1 config file is not there' };
  }

  let parsed: unknown;

  try {
    parsed = Bun.YAML.parse(text);
  } catch {
    return { kind: 'unreadable', detail: "the v1 config file isn't YAML v1 could read" };
  }

  return {
    kind: 'read',
    taskRun: pickValue(parsed, ['models', 'limits', 'taskRun']),
    hopLimit: pickValue(parsed, ['tasks', 'messaging', 'hopLimit']),
  };
}

function pickValue(config: unknown, path: readonly string[]): unknown {
  return path.reduce<unknown>((value, key) => (isRecord(value) ? value[key] : undefined), config);
}
