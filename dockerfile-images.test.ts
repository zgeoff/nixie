import { expect, test } from 'bun:test';
import { join } from 'node:path';

// The two lines of the Dockerfile name one image, and an update of one must bring the other.
test("it runs the model's guest from the Bun image that nixie's own image is built on", async () => {
  const text = await Bun.file(join(import.meta.dir, 'apps', 'nixie', 'Dockerfile')).text();

  const base = /^FROM (?<image>\S+-slim@sha256:[\da-f]{64})$/mu.exec(text)?.groups?.['image'];
  const guest = /^ENV NIXIE_MODEL_IMAGE=(?<image>\S+)$/mu.exec(text)?.groups?.['image'];

  expect({ base, guest }).toStrictEqual({ base: expect.any(String), guest: base });
});
