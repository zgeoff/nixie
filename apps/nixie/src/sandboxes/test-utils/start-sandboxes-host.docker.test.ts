import { expect, onTestFinished, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TEST_IMAGE } from '@heynixie/sandbox-docker/test-utils';
import { z } from 'zod';

async function setupTest() {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-sandboxes-'));
  const dataPath = join(folder, 'nixie.db');
  const childPath = join(import.meta.dir, 'run-sandboxes-child.ts');

  // The image the desk changes to: the same bytes under a name of its own, so a container shows
  // which of the two it was made from.
  const nextImage = 'nixie-sandboxes-test:next';

  await Bun.spawn(['docker', 'tag', TEST_IMAGE, nextImage]).exited;

  // Every sandbox either process asked Docker for.
  const made = new Set<string>();

  onTestFinished(async () => {
    const names = [...made].map((id) => `nixie-sandboxes-${id}`);

    await Bun.spawn(['docker', 'rm', '--force', ...names], { stdout: 'ignore', stderr: 'ignore' })
      .exited;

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
      const ended = await runChild(['cut', 'docker', dataPath, TEST_IMAGE, nextImage, point]);

      return ended.signal;
    },

    // Starts again on the new image, and opens the desk once one sandbox on it is left.
    resume: async () => {
      const ended = await runChild(['resume', 'docker', dataPath, nextImage]);

      const last = ended.lines.at(-1) ?? '{}';

      return endSchema.parse(JSON.parse(last));
    },

    // The image of each container either process made that Docker still holds.
    listContainers: async () => {
      const listed = Bun.spawn(
        [
          'docker',
          'ps',
          '--all',
          '--filter',
          'label=nixie.sandboxes.id',
          '--format',
          '{{.Label "nixie.sandboxes.id"}} {{.Image}}',
        ],
        { stdout: 'pipe' },
      );

      const text = await new Response(listed.stdout).text();

      return text
        .split('\n')
        .map((line) => line.split(' '))
        .filter(([id = '']) => made.has(id))
        .map(([, image]) => image);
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
  'it leaves one sandbox on the new image, with its files, when nixie is killed at $point of an image change',
  async (row) => {
    const ctx = await setupTest();
    const signal = await ctx.cutAt(row.point);
    const end = await ctx.resume();
    const containers = await ctx.listContainers();

    expect({ signal, end, containers }).toStrictEqual({
      signal: 'SIGKILL',
      end: { profile: 'signed in', notes: [`studio.desk ready ${ctx.nextImage}`] },
      containers: [ctx.nextImage],
    });
  },
);
