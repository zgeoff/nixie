import { expect, test } from 'bun:test';
import { join } from 'node:path';

test.each(['apps/nixie', 'guests/code', 'guests/computer', 'guests/draw', 'preview'])(
  'it builds %s with the repository Bun version',
  async (folder) => {
    const version = await Bun.file(join(import.meta.dir, '.bun-version')).text();
    const text = await Bun.file(join(import.meta.dir, folder, 'Dockerfile')).text();

    const versions = Array.from(text.matchAll(/^FROM oven\/bun:(?<tag>[^@\s]+)/gmu), (match) =>
      match.groups?.['tag']?.replace(/-slim$/u, ''),
    );

    expect([...new Set(versions)]).toStrictEqual([version.trim()]);
  },
);

test('it sets PYTHON_VERSION to the Python base version in the code image', async () => {
  const text = await Bun.file(join(import.meta.dir, 'guests', 'code', 'Dockerfile')).text();

  const base = /^FROM python:(?<version>\d+\.\d+\.\d+)-/mu.exec(text)?.groups?.['version'];
  const version = /\bPYTHON_VERSION=(?<version>\S+)/u.exec(text)?.groups?.['version'];

  expect({ base, version }).toStrictEqual({ base: expect.any(String), version: base });
});

// The two lines of the Dockerfile name one image, and an update of one must bring the other.
test("it runs the model's guest from the Bun image that nixie's own image is built on", async () => {
  const text = await Bun.file(join(import.meta.dir, 'apps', 'nixie', 'Dockerfile')).text();

  const base = /^FROM (?<image>\S+-slim@sha256:[\da-f]{64})$/mu.exec(text)?.groups?.['image'];
  const guest = /^ENV NIXIE_MODEL_IMAGE=(?<image>\S+)$/mu.exec(text)?.groups?.['image'];

  expect({ base, guest }).toStrictEqual({ base: expect.any(String), guest: base });
});
