import type { JsonValue } from '@heynixie/kernel';
import { isRecord } from '@zgeoff/std';

// Where an answer lost or changed what the saved one held, or null when it holds all of it. A field
// that the saved answer lacks is fine.
export function findAnswerIssue(saved: JsonValue, now: unknown, path: string): string | null {
  if (Array.isArray(saved)) {
    if (!Array.isArray(now) || now.length !== saved.length) {
      return describeChange(saved, now, path);
    }

    return findFirst(
      saved.map(
        (item: JsonValue, index) => () =>
          findAnswerIssue(item, now[index], `${path}[${String(index)}]`),
      ),
    );
  }

  if (isRecord(saved)) {
    if (!isRecord(now) || Array.isArray(now)) {
      return describeChange(saved, now, path);
    }

    return findFirst(
      Object.entries(saved).map(
        ([key, field]) =>
          () =>
            findAnswerIssue(field, now[key], `${path}.${key}`),
      ),
    );
  }

  return saved === now ? null : describeChange(saved, now, path);
}

// A saved store holds invented text only, so the message can show both values.
function describeChange(saved: unknown, now: unknown, path: string): string {
  return now === undefined
    ? `${path} is missing, and was ${JSON.stringify(saved)}`
    : `${path} is ${JSON.stringify(now)}, and was ${JSON.stringify(saved)}`;
}

function findFirst(finds: readonly (() => string | null)[]): string | null {
  for (const find of finds) {
    const issue = find();

    if (issue !== null) {
      return issue;
    }
  }

  return null;
}
