import { isRecord, readOptionalText } from '@zgeoff/std';

export type V1TaskRunSection =
  | { readonly kind: 'not-given' }
  | { readonly kind: 'read'; readonly taskRun: unknown }
  | { readonly kind: 'unreadable'; readonly detail: string };

// v1's task run limits, at models.limits.taskRun in its config file. It reads no other value.
export async function readV1TaskRunSection(path: string | null): Promise<V1TaskRunSection> {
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

  const models = isRecord(parsed) ? parsed['models'] : undefined;
  const limits = isRecord(models) ? models['limits'] : undefined;

  return { kind: 'read', taskRun: isRecord(limits) ? limits['taskRun'] : undefined };
}
