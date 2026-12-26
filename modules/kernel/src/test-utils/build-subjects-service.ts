import { defineFeature } from '../feature-kit/define-feature.ts';
import type { Service } from '../types.ts';

// A service that declares subject types and does nothing else, for a test whose causes name the
// subjects of a package it doesn't start, such as the agent's thread.
export function buildSubjectsService(name: string, subjects: readonly string[]): Service {
  const kit = defineFeature<Record<string, never>>()({
    name,
    subjects: Object.fromEntries(
      subjects.map((subject) => [subject, { shortIDPrefix: subject.slice(0, 3), forget: 'plain' }]),
    ),
    migrations: [],
  });

  return { key: name, owner: kit.feature({ operations: {} }), start: () => ({}) };
}
