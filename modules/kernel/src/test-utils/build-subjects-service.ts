import { defineFeature } from '../feature-kit/define-feature.ts';
import type { Service } from '../types.ts';

// A service that declares subject types and does nothing else, for a test whose causes name the
// subjects of a package that it doesn't start, such as a thread.
export function buildSubjectsService(name: string, subjects: readonly string[]): Service {
  const kit = defineFeature<Record<string, never>>()({
    name,
    subjects: Object.fromEntries(subjects.map((subject) => [subject, {}])),
    migrations: [],
  });

  return { key: name, owner: kit.feature({ operations: {} }), start: () => ({}) };
}
