import { expect, test } from 'bun:test';
import { defineFeature } from '../feature-kit/define-feature.ts';
import { pickCoreSubjectsIssue } from './collect-cause-types.ts';

test.each([
  { namespace: 'agent', subjects: ['thread'], issue: null },
  { namespace: 'tasks', subjects: ['run', 'job-step'], issue: null },
  {
    namespace: 'garden',
    subjects: ['plot'],
    issue:
      'the namespace garden belongs to the kernel or a feature, which declares its own subject types',
  },
  {
    namespace: 'kernel',
    subjects: ['thread'],
    issue:
      'the namespace kernel belongs to the kernel or a feature, which declares its own subject types',
  },
  {
    namespace: 'Agent',
    subjects: ['thread'],
    issue: 'the core namespace Agent is not a lower-case name',
  },
  {
    namespace: 'agent',
    subjects: ['Thread'],
    issue: 'the core subject type agent.Thread is not a lower-case name',
  },
])('#pickCoreSubjectsIssue for $namespace with $subjects gives $issue', (row) => {
  const kit = defineFeature<Record<string, never>>()({
    name: 'garden',
    subjects: { bed: { shortIDPrefix: 'bed' } },
    migrations: [],
  });

  const garden = kit.feature({ operations: {} });

  expect(
    pickCoreSubjectsIssue([garden], [{ namespace: row.namespace, subjects: row.subjects }]),
  ).toBe(row.issue);
});

test('#pickCoreSubjectsIssue refuses a namespace two core packages declare', () => {
  const issue = pickCoreSubjectsIssue(
    [],
    [
      { namespace: 'agent', subjects: ['thread'] },
      { namespace: 'agent', subjects: ['turn'] },
    ],
  );

  expect(issue).toBe('two core packages declare the namespace agent');
});
