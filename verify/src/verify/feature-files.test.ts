import { expect, test } from 'bun:test';
import { join } from 'node:path';
import {
  collectFeatureScopes,
  createNodeRepoHost,
  isGlobMatch,
  resolveFeatures,
} from '@wringer/core';
import type { Wringer } from '@wringer/core';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createVerifyRegistry } from './create-verify-registry';
import { featureFiles, sharedPaths } from './feature-files';

async function setupTest() {
  const rootDir = join(import.meta.dir, '..', '..', '..');
  const gateSchema = z.object({ match: z.string(), skills: z.array(z.string()) });
  const rulesPath = join(rootDir, '.claude', 'skill-gate.json');

  const rulesJSON: unknown = await Bun.file(rulesPath).json();

  const rules = z.object({ gates: z.array(gateSchema) }).parse(rulesJSON);
  const registry = createVerifyRegistry();

  const trackedText = await Bun.$`git ls-files`.cwd(rootDir).text();

  return {
    rootDir,
    rules,
    trackedPaths: trackedText.trim().split('\n'),
    isIgnored: (path: string) => isGlobMatch(path, registry.ignore),
    isShared: (path: string) => isGlobMatch(path, registry.shared),

    // The files that the entries of these features reach together, found in one walk.
    readReached: async (featureNames: readonly string[]): Promise<ReadonlySet<string>> => {
      const [first] = registry.features;

      invariant(first !== undefined, 'the registry has features');

      const entries = registry.features
        .filter((feature) => featureNames.includes(feature.name))
        .flatMap((feature) => feature.entries);

      const walked: Wringer = {
        ...registry,
        features: [{ ...first, name: 'walked', entries, extra: [], paths: [] }],
      };

      const resolved = await resolveFeatures(createNodeRepoHost(), walked, rootDir);

      return new Set(resolved.reach.get('walked')?.reached);
    },

    // The names of the features whose entries include the file.
    readClaimants: (path: string): readonly string[] =>
      registry.features
        .filter((feature) => feature.entries.includes(path))
        .map((feature) => feature.name),

    // Whether a change to the path flags the feature, resolved from the real registry narrowed to
    // that feature.
    probeFlagged: async (path: string, featureName: string): Promise<boolean> => {
      const narrowed: Wringer = {
        ...registry,
        features: registry.features.filter((feature) => feature.name === featureName),
      };

      const resolved = await resolveFeatures(createNodeRepoHost(), narrowed, rootDir);

      return collectFeatureScopes(resolved.wringer).some(
        (scope) => isGlobMatch(path, scope.globs) && !isGlobMatch(path, registry.ignore),
      );
    },

    // The paths that flag the feature, resolved from the real registry narrowed to that feature,
    // so its reached files and extra files count and the ignore globs apply.
    readFlaggedPaths: async (
      featureName: string,
      paths: readonly string[],
    ): Promise<readonly string[]> => {
      const narrowed: Wringer = {
        ...registry,
        features: registry.features.filter((feature) => feature.name === featureName),
      };

      const resolved = await resolveFeatures(createNodeRepoHost(), narrowed, rootDir);

      const scopes = collectFeatureScopes(resolved.wringer);

      return paths.filter(
        (path) =>
          !isGlobMatch(path, registry.ignore) &&
          scopes.some((scope) => isGlobMatch(path, scope.globs)),
      );
    },

    // The names of the features whose own paths match the path, before any walk adds the files
    // their entries reach.
    collectPathOwners: (path: string): readonly string[] =>
      registry.features
        .filter((feature) => isGlobMatch(path, feature.paths))
        .map((feature) => feature.name),
    collectFeatureNames: () => registry.features.map((feature) => feature.name),
    collectFeatures: () => registry.features,
  };
}

test('it asks for the verify skill before an edit under each entry and shared path', async () => {
  const ctx = await setupTest();

  const verifyGlobs = ctx.rules.gates
    .filter((gate) => gate.skills.includes('verify'))
    .map((gate) => new Bun.Glob(gate.match));

  const entries = Object.values(featureFiles).flatMap((files) => files.entries);

  const unasked = [...entries, ...sharedPaths].filter(
    (glob) => !verifyGlobs.some((gate) => gate.match(glob) || gate.match(`${glob}/file`)),
  );

  expect(unasked).toStrictEqual([]);
});

test('it gives each feature a journey file that git tracks', async () => {
  const ctx = await setupTest();

  const missing = Object.values(featureFiles)
    .flatMap((files) => files.extra)
    .filter((path) => !ctx.trackedPaths.includes(path));

  expect(missing).toStrictEqual([]);
});

test('it reaches the core files from the entries of the first feature', async () => {
  const ctx = await setupTest();

  const [first] = ctx.collectFeatureNames();
  const featureNames = first === undefined ? [] : [first];

  const reached = await ctx.readReached(featureNames);

  expect([...reached]).toIncludeAllMembers([
    'modules/sessions/src/entries/runner/index.ts',
    'modules/policy/src/index.ts',
    'modules/log/src/index.ts',
    'guests/conversation/src/main.ts',
    'libs/db/src/index.ts',
    'apps/web/src/routes/__root.tsx',
    'apps/web/src/components/app-shell.tsx',
  ]);
});

test.each([
  'apps/server/src/main.ts',
  'apps/server/src/part/start-part-graph.ts',
  'modules/api/src/index.ts',
  'verify/src/verify/harness/run-verify-harness.ts',
  'verify/src/verify/harness/build-scripted-replies.ts',
  'apps/server/src/test-utils/run-stub-fetcher.ts',
  'libs/testing/src/harness/start-harness-link.ts',
])('it flags every feature for a change to the shared file %s', async (path) => {
  const ctx = await setupTest();

  expect(ctx.isShared(path)).toBe(true);
});

// No production entry imports the verify CLI, so no feature's walk reaches these files.
test.each([
  'verify/src/verify/feature-files.ts',
  'verify/src/verify/run-host-cli.ts',
  'verify/src/verify/prod/read-prod-version.ts',
])('it gives the verify CLI file %s to the sign-in feature alone', async (path) => {
  const ctx = await setupTest();

  const owners = ctx.collectPathOwners(path);

  expect({ isShared: ctx.isShared(path), isIgnored: ctx.isIgnored(path), owners }).toStrictEqual({
    isShared: false,
    isIgnored: false,
    owners: ['sign-in-enrol'],
  });
});

test('it flags each feature for its own journey file', async () => {
  const ctx = await setupTest();

  const unflagged = ctx.collectFeatures().filter((feature) => {
    const journeyPath = `.agents/skills/verify/references/feature-${feature.name}.md`;

    return ctx.isIgnored(journeyPath) || !isGlobMatch(journeyPath, feature.extra);
  });

  expect(unflagged).toStrictEqual([]);
});

test('it gives the proposals route to the policy-proposal feature and to rule-conflicts, which reaches the rules page from it', async () => {
  const ctx = await setupTest();

  const claimants = ctx.readClaimants('apps/web/src/routes/proposals.tsx');

  expect(claimants).toStrictEqual(['policy-proposal', 'rule-conflicts']);
});

test.each([
  [
    'policy-proposal',
    ['apps/web/src/routes/proposals.tsx', 'apps/web/src/approval/build-batch-answers.ts'],
  ],
  ['chat-turn', ['apps/web/src/components/definition-list.tsx']],
])(
  'it flags %s for the files that only it reaches, among a route and 2 imported files',
  async (featureName, expected) => {
    const ctx = await setupTest();

    const flagged = await ctx.readFlaggedPaths(featureName, [
      'apps/web/src/routes/proposals.tsx',
      'apps/web/src/approval/build-batch-answers.ts',
      'apps/web/src/components/definition-list.tsx',
    ]);

    expect(flagged).toStrictEqual(expected);
  },
);

test('it flags coding-session for a change to the fake coding gateway that it imports', async () => {
  const ctx = await setupTest();

  const flagged = await ctx.probeFlagged(
    'adapters/coding-atc/src/test-utils/start-fake-atc-gateway.ts',
    'coding-session',
  );

  expect(flagged).toBe(true);
});

test.each([
  'modules/calls/src/record/call-turn-timed-codec.ts',
  'modules/memory/src/typed/is-typed-yes.ts',
  'guests/code/Dockerfile',
])('it flags no feature for a change to the file %s, which no journey runs', async (path) => {
  const ctx = await setupTest();

  expect(ctx.isIgnored(path)).toBe(true);
  expect(ctx.isShared(path)).toBe(false);
});

test('it starts no walk from a file that an ignore glob matches', async () => {
  const ctx = await setupTest();

  const ignoredEntries = Object.entries(featureFiles).flatMap(([name, files]) =>
    files.entries.filter((entry) => ctx.isIgnored(entry)).map((entry) => `${name}: ${entry}`),
  );

  expect(ignoredEntries).toStrictEqual([]);
});

test.each([
  ['modules/sessions/src/worker/build-worker-run-tool.ts', 'memory-approval'],
  ['modules/sessions/src/checker/parse-checker-answer.ts', 'memory-approval'],
  ['modules/sessions/src/worker/worker-run-started-codec.ts', 'chat-turn'],
])('it flags a change to %s for %s', async (path, feature) => {
  const ctx = await setupTest();
  const flagged = await ctx.probeFlagged(path, feature);

  expect(flagged).toBe(true);
});

test.each([
  'modules/sessions/src/worker/build-worker-run-tool.ts',
  'modules/sessions/src/checker/parse-checker-answer.ts',
  'modules/sessions/src/worker/worker-run-started-codec.ts',
])('it leaves sign-in-enrol unflagged for a change to %s', async (path) => {
  const ctx = await setupTest();
  const flagged = await ctx.probeFlagged(path, 'sign-in-enrol');

  expect(flagged).toBe(false);
});
