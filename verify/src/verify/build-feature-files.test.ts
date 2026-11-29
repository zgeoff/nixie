import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { isGlobMatch } from '@wringer/core';
import { z } from 'zod';
import { smokeFeatures } from './build-feature-files';
import { createVerifyRegistry } from './create-verify-registry';

async function setupTest() {
  const rootDir = join(import.meta.dir, '..', '..', '..');
  const gateSchema = z.object({ match: z.string(), skills: z.array(z.string()) });
  const rulesPath = join(rootDir, '.claude', 'skill-gate.json');

  const rulesJSON: unknown = await Bun.file(rulesPath).json();

  const rules = z.object({ gates: z.array(gateSchema) }).parse(rulesJSON);
  const registry = createVerifyRegistry();

  const trackedText = await Bun.$`git ls-files`.cwd(rootDir).text();

  const ignoreGlobs = registry.ignore.map((glob) => new Bun.Glob(glob));

  const featureGlobs = registry.features.map((feature) => ({
    name: feature.name,
    globs: feature.paths.map((glob) => new Bun.Glob(glob)),
  }));

  const isIgnored = (path: string) => ignoreGlobs.some((glob) => glob.match(path));

  return {
    rules,
    trackedPaths: trackedText.trim().split('\n'),
    isIgnored,

    // The names of the features that a change to the path flags, with the ignore globs applied.
    collectFlagged: (path: string): readonly string[] =>
      isIgnored(path)
        ? []
        : featureGlobs
            .filter((feature) => feature.globs.some((glob) => glob.match(path)))
            .map((feature) => feature.name),
    collectFeatures: () => registry.features,
  };
}

test('it maps each tracked file to a feature or to the ignore list', async () => {
  const ctx = await setupTest();

  const unmapped = ctx.trackedPaths.filter(
    (path) => !ctx.isIgnored(path) && ctx.collectFlagged(path).length === 0,
  );

  expect(unmapped).toStrictEqual([]);
});

test.each([
  [
    'modules/policy/src/index.ts',
    ['sign-in-enrol', 'chat-turn', 'policy-proposal', 'rule-condition', 'rule-conflicts'],
  ],
  [
    'guests/fetch/src/main.ts',
    ['sign-in-enrol', 'chat-turn', 'policy-proposal', 'trusted-places', 'place-trust-card'],
  ],
  [
    'modules/memory/src/approved/build-approval-extras.ts',
    ['sign-in-enrol', 'chat-turn', 'policy-proposal', 'memory-approval', 'notebook-pages'],
  ],
  ['modules/sessions/src/entries/turn/index.ts', ['sign-in-enrol', 'chat-turn', 'policy-proposal']],
  ['apps/server/src/part/start-part-graph.ts', ['sign-in-enrol', 'chat-turn', 'policy-proposal']],
  ['modules/api/src/index.ts', ['sign-in-enrol', 'chat-turn', 'policy-proposal']],
  [
    'verify/src/verify/harness/run-verify-harness.ts',
    ['sign-in-enrol', 'chat-turn', 'policy-proposal'],
  ],
  [
    'modules/log/src/test-utils/start-test-log.ts',
    ['sign-in-enrol', 'chat-turn', 'policy-proposal'],
  ],
  ['verify/src/verify/run-host-cli.ts', ['sign-in-enrol']],
  ['verify/src/verify/build-feature-files.ts', ['sign-in-enrol']],
  ['modules/sessions/src/test-utils/build-count-answer.ts', []],
  ['modules/calls/src/record/call-turn-timed-codec.ts', []],
  ['guests/code/Dockerfile', []],
])('it flags a change to %s for the features %p', async (path, expected) => {
  const ctx = await setupTest();

  expect(ctx.collectFlagged(path)).toIncludeSameMembers(expected);
});

test('it flags the Google journeys and the smoke journeys alone for a change to the Google module', async () => {
  const ctx = await setupTest();

  const flagged = ctx.collectFlagged('modules/google/src/index.ts');

  expect(flagged).toIncludeSameMembers([
    ...smokeFeatures,
    'google-connections',
    'google-off',
    'gmail-tools',
    'gmail-wake',
    'calendar-tools',
    'drive-tools',
  ]);
});

test('it flags each feature for its own journey file', async () => {
  const ctx = await setupTest();

  const unflagged = ctx
    .collectFeatures()
    .filter(
      (feature) =>
        !ctx
          .collectFlagged(`.agents/skills/verify/references/feature-${feature.name}.md`)
          .includes(feature.name),
    )
    .map((feature) => feature.name);

  expect(unflagged).toStrictEqual([]);
});

test('it asks for the verify skill before an edit under each path of a feature', async () => {
  const ctx = await setupTest();

  const verifyGlobs = ctx.rules.gates
    .filter((gate) => gate.skills.includes('verify'))
    .map((gate) => new Bun.Glob(gate.match));

  const featurePaths = ctx.collectFeatures().flatMap((feature) => feature.paths);

  const unasked = [...new Set(featurePaths)].filter(
    (glob) =>
      !isGlobMatch(glob, ['.agents/skills/verify/references/*']) &&
      !verifyGlobs.some((gate) => gate.match(glob) || gate.match(`${glob}/file`)),
  );

  expect(unasked).toStrictEqual([]);
});
