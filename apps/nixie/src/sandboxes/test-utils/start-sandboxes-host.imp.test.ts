import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildImpPort } from '@heynixie/sandbox-imp';
import { z } from 'zod';

// These tests need a real impd and the variables that docs/runbooks/imp-isolation-tests.md names,
// with two names for images that hold sh, so an imp shows which of the two it was made from.
function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-sandboxes-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-sandboxes-child.ts');
  const image = process.env['NIXIE_IMP_TEST_IMAGE'] ?? '';
  const nextImage = process.env['NIXIE_IMP_TEST_NEXT_IMAGE'] ?? '';

  const port = buildImpPort({
    url: process.env['NIXIE_IMP_TEST_URL'] ?? '',
    token: process.env['NIXIE_IMP_TEST_TOKEN'] ?? '',
  });

  // Every sandbox either process asked impd for.
  const made = new Set<string>();

  // Each imp of a sandbox that either process made, which the runtime labels with the sandbox ID.
  const listMade = async () => {
    const imps = await port.listImps();

    return imps.filter((imp) => made.has(imp.labels['nixie-sandbox'] ?? ''));
  };

  onTestFinished(async () => {
    const left = await listMade();

    await Promise.all(left.map((imp) => port.removeImp(imp.name)));

    rmSync(folder, { recursive: true, force: true });
  });

  const runChild = async (args: readonly string[]) => {
    const child = Bun.spawn(['bun', childPath, ...args], { stdout: 'pipe', stderr: 'inherit' });

    onTestFinished(() => {
      child.kill('SIGKILL');
    });

    const printed = await new Response(child.stdout).text();

    await child.exited;

    const lines = printed.split('\n').filter((line) => line.startsWith('{'));

    for (const line of lines) {
      const asked = z.object({ made: z.string() }).safeParse(JSON.parse(line));

      if (asked.success) {
        made.add(asked.data.made);
      }
    }

    return { signal: child.signalCode, lines };
  };

  const endSchema = z.object({ profile: z.string(), notes: z.array(z.string()) });

  return {
    nextImage,

    // Writes the profile on the old image, then dies at the point as the desk moves to the new one.
    cutAt: async (point: string) => {
      const ended = await runChild(['cut', 'imp', dataPath, image, nextImage, point]);

      return ended.signal;
    },

    // Starts again on the new image, and opens the desk once one sandbox on it is left.
    resume: async () => {
      const ended = await runChild(['resume', 'imp', dataPath, nextImage]);

      const last = ended.lines.at(-1) ?? '{}';

      return endSchema.parse(JSON.parse(last));
    },

    // The image of each imp either process made that impd still holds.
    listImages: async () => {
      const left = await listMade();

      return left.map((imp) => imp.image);
    },
  };
}

test.each([
  { point: 'open' },
  { point: 'create' },
  { point: 'created' },
  { point: 'carried' },
  { point: 'destroy' },
  { point: 'destroyed' },
])(
  'it leaves one imp on the new image, with its files, when nixie is killed at $point of an image change',
  async (row) => {
    const ctx = setupTest();

    const signal = await ctx.cutAt(row.point);
    const end = await ctx.resume();
    const images = await ctx.listImages();

    expect({ signal, end, images }).toStrictEqual({
      signal: 'SIGKILL',
      end: { profile: 'signed in', notes: [`studio.desk ready ${ctx.nextImage}`] },
      images: [ctx.nextImage],
    });
  },
);
