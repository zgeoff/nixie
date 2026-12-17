import { expect, onTestFinished, test } from 'bun:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { copyCombinedV1Import } from './copy-combined-v1-import.ts';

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
