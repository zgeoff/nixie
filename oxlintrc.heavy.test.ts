import { expect, onTestFinished, test } from 'bun:test';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { $ } from 'bun';

async function setupTest() {
  const directory = await mkdtemp(join(import.meta.dir, '.zone-probe-'));

  onTestFinished(() => rm(directory, { recursive: true, force: true }));

  return {
    probePath: join(directory, 'probe.ts'),
    lint: (path: string) =>
      $`${join(import.meta.dir, 'node_modules/.bin/oxlint')} ${path}`
        .cwd(import.meta.dir)
        .nothrow()
        .quiet(),
  };
}

test.each([{ specifier: '@earendil-works/pi-ai' }, { specifier: '@earendil-works/pi-ai/models' }])(
  'it fails lint on a file outside guests/loop that imports $specifier',
  async (row) => {
    const ctx = await setupTest();

    await writeFile(
      ctx.probePath,
      `import type { Model } from '${row.specifier}';\n\nexport type Probe = Model;\n`,
    );

    const result = await ctx.lint(ctx.probePath);

    expect({ exitCode: result.exitCode, stdout: result.stdout.toString() }).toStrictEqual({
      exitCode: 1,
      stdout: expect.stringContaining(
        `provider-package: ${row.specifier} is allowed only in provider-package`,
      ),
    });
  },
);
