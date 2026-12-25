import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readV1Descriptions } from './read-v1-descriptions.ts';

function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'v1-mcp-config-'));

  onTestFinished(() => {
    rmSync(folder, { recursive: true, force: true });
  });

  return {
    writeConfig: (text: string) => {
      const path = join(folder, 'config.yaml');

      writeFileSync(path, text);

      return path;
    },
  };
}

test('it reads the description of each server that has one', async () => {
  const ctx = setupTest();

  const path = ctx.writeConfig(
    'mcp:\n  servers:\n    orchard: { description: Counts trees. }\n    meadow: { url: here }\n',
  );

  const descriptions = await readV1Descriptions(path);

  expect(descriptions).toStrictEqual(new Map([['orchard', 'Counts trees.']]));
});

test('it reads none from a file that is not YAML', async () => {
  const ctx = setupTest();
  const path = ctx.writeConfig('mcp: [');

  const descriptions = await readV1Descriptions(path);

  expect(descriptions).toBeEmpty();
});

test('it reads none without a file', async () => {
  const descriptions = await readV1Descriptions(null);

  expect(descriptions).toBeEmpty();
});
