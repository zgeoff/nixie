import { buildValueProblems } from './build-value-problems.ts';

// Why a page may not send this event. A page that declares no events may send any.
export function buildEventProblems(
  events: Readonly<Record<string, unknown>> | undefined,
  name: string,
  data: unknown,
): readonly string[] {
  if (events === undefined) {
    return [];
  }

  if (!Object.hasOwn(events, name)) {
    return [`The event ${name} is not declared.`];
  }

  return buildValueProblems(events[name], data ?? null, name);
}
