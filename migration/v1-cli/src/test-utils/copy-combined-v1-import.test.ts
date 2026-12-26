import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import invariant from 'tiny-invariant';
import { copyCombinedV1Import } from './prepared/copy-combined-v1-import.ts';

function setupTest() {
  const first = mkdtempSync(join(tmpdir(), 'v1-cli-copy-'));
  const second = mkdtempSync(join(tmpdir(), 'v1-cli-copy-'));

  onTestFinished(() => {
    rmSync(first, { recursive: true, force: true });
    rmSync(second, { recursive: true, force: true });
  });

  return { first, second };
}

test("it hands each caller its own store, outcome and fixture, so one caller's change never reaches the next", async () => {
  const ctx = setupTest();

  const first = await copyCombinedV1Import(ctx.first);

  Object.assign(first.fixture, { rules: [] });
  Object.assign(first.outcome, { kind: 'refused' });

  const second = await copyCombinedV1Import(ctx.second);

  expect({
    stores: [existsSync(first.dataPath), existsSync(second.dataPath)],
    isSameStore: first.dataPath === second.dataPath,
    kind: second.outcome.kind,
    rules: second.fixture.rules.length,
  }).toStrictEqual({ stores: [true, true], isSameStore: false, kind: 'imported', rules: 7 });
});

test("it imports a test's own v1 rules in place of the combined ones, and leaves the shared import as it was", async () => {
  const ctx = setupTest();

  const own = await copyCombinedV1Import(ctx.first, {
    rules: [{ id: 'no-texts', outcome: 'deny', tools: ['notebook.write'] }],
  });

  const shared = await copyCombinedV1Import(ctx.second);

  invariant(own.outcome.kind === 'imported', () => `no import: ${JSON.stringify(own.outcome)}`);
  invariant(shared.outcome.kind === 'imported', 'the shared import failed');

  expect({
    sharedInForce: shared.outcome.manifest.counts['rules.inForce'],
    inForce: own.outcome.manifest.counts['rules.inForce'],
    ownRules: own.fixture.rules.length,
    sharedRules: shared.fixture.rules.length,
  }).toStrictEqual({ sharedInForce: 7, inForce: 1, ownRules: 1, sharedRules: 7 });
});
