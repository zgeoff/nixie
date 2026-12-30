import { expect, test } from 'bun:test';
import { mkdir, symlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createTempDir } from '@zgeoff/testing/fs';
import { $ } from 'bun';
import { packNpmPackage } from './pack-npm-package.ts';

function setupTest() {
  const root = join(import.meta.dir, '../..');

  return {
    outputPath: createTempDir('nixie-pack').path,
    expectPackagedDocuments: async (
      extracted: string,
      folder: string,
      links: readonly string[],
    ): Promise<void> => {
      const readme = await Bun.file(join(extracted, 'README.md')).text();
      const license = await Bun.file(join(extracted, 'LICENSE')).bytes();

      const packedLinks = Array.from(
        readme.matchAll(/href=["'](?<html>[^"']+)["']|\]\((?<markdown>[^)]+)\)/gu),
        (link) => link.groups?.['html'] ?? link.groups?.['markdown'],
      );

      expect({
        readme,
        license,
        relativeLinks: packedLinks.filter((link) => !link?.match(/^(?:[a-z][a-z0-9+.-]*:|#)/iu)),
        missingLinks: links.filter((link) => !packedLinks.includes(link)),
      }).toStrictEqual({
        readme: await Bun.file(join(root, folder, 'README.md')).text(),
        license: await Bun.file(join(root, 'LICENSE')).bytes(),
        relativeLinks: [],
        missingLinks: [],
      });
    },
  };
}

test('it loads the Kubernetes component from the tarball with both Pulumi peers', async () => {
  const ctx = setupTest();

  const tarball = await packNpmPackage({
    folder: 'deploy/pulumi-k8s',
    version: '1.2.3',
    outputPath: ctx.outputPath,
  });

  const listed = await $`tar -tzf ${tarball}`.text();
  const types = await $`tar -xzOf ${tarball} package/dist/index.d.ts`.text();

  expect(tarball).toBe(join(ctx.outputPath, 'heynixie-pulumi-k8s-1.2.3.tgz'));
  expect(listed.split('\n').filter((file) => /(?<!\.d)\.ts$|test/u.test(file))).toStrictEqual([]);
  expect(types).toInclude("from './create-nixie.js'");

  const consumer = createTempDir('nixie-pulumi').path;
  const modules = join(consumer, 'node_modules');
  const component = join(modules, '@heynixie/pulumi-k8s');
  const dependencies = join(import.meta.dir, '../../deploy/pulumi-k8s/node_modules');

  await mkdir(component, { recursive: true });
  await $`tar -xzf ${tarball} --strip-components=1 -C ${component}`;

  await ctx.expectPackagedDocuments(component, 'deploy/pulumi-k8s', [
    'https://www.npmjs.com/package/@heynixie/pulumi-k8s',
    'https://github.com/zgeoff/nixie/blob/main/LICENSE',
    'https://github.com/zgeoff/nixie/blob/main/docs/README.md',
    'https://github.com/zgeoff/nixie/blob/main/docs/guides/kubernetes.md',
    'https://github.com/zgeoff/nixie/blob/main/docs/guides/kubernetes.md#install',
    'https://github.com/zgeoff/nixie/blob/main/docs/guides/kubernetes.md#back-up',
    'https://github.com/zgeoff/nixie/blob/main/deploy/pulumi-k8s/src/types.ts',
    'https://github.com/zgeoff/nixie/releases',
  ]);

  await symlink(join(dependencies, '@pulumi'), join(modules, '@pulumi'));
  await symlink(join(dependencies, 'tiny-invariant'), join(modules, 'tiny-invariant'));

  await Bun.write(
    join(consumer, 'program.mts'),
    `
    import { createNixie, type NixieArgs } from '@heynixie/pulumi-k8s';
    import type { core } from '@pulumi/kubernetes';
    import type { ComponentResourceOptions } from '@pulumi/pulumi';

    export function createService(args: NixieArgs, options: ComponentResourceOptions): core.v1.Service {
      return createNixie('example', args, options).service;
    }

  `,
  );

  const smokeTest = `
    import { createNixie } from '@heynixie/pulumi-k8s';
    if (typeof createNixie !== 'function') throw new Error('Missing createNixie export');
  `;

  const [result, loaded] = await Promise.all([
    $`tsc --noEmit --strict --module nodenext --skipLibCheck false program.mts`
      .cwd(consumer)
      .quiet()
      .nothrow(),
    $`node --input-type=module --eval ${smokeTest}`.cwd(consumer).quiet().nothrow(),
  ]);

  expect({ exitCode: result.exitCode, output: result.text() }).toStrictEqual({
    exitCode: 0,
    output: '',
  });

  expect({ exitCode: loaded.exitCode, errors: loaded.stderr.toString() }).toStrictEqual({
    exitCode: 0,
    errors: '',
  });
});

test('it packs the contract of the API, which needs nothing of the repository', async () => {
  const ctx = setupTest();

  const tarball = await packNpmPackage({
    folder: 'libs/contract',
    version: '1.2.3',
    outputPath: ctx.outputPath,
  });

  const manifest: unknown = await $`tar -xzOf ${tarball} package/package.json`.json();

  expect(manifest).toMatchObject({
    name: '@heynixie/contract',
    version: '1.2.3',
    dependencies: { '@orpc/client': expect.any(String), zod: expect.any(String) },
  });

  const consumer = createTempDir('nixie-client').path;
  const modules = join(consumer, 'node_modules');
  const contract = join(modules, '@heynixie/contract');

  await mkdir(contract, { recursive: true });
  await $`tar -xzf ${tarball} --strip-components=1 -C ${contract}`;

  await ctx.expectPackagedDocuments(contract, 'libs/contract', [
    'https://www.npmjs.com/package/@heynixie/contract',
    'https://github.com/zgeoff/nixie/blob/main/LICENSE',
    'https://github.com/zgeoff/nixie/blob/main/docs/README.md',
    'https://github.com/zgeoff/nixie/blob/main/docs/architecture/server/features.md',
  ]);

  const dependencies = join(import.meta.dir, '../../libs/contract/node_modules');

  await symlink(join(dependencies, '@orpc'), join(modules, '@orpc'));
  await symlink(join(dependencies, 'zod'), join(modules, 'zod'));

  await Bun.write(
    join(consumer, 'client.mts'),
    `
    import { buildNixieClient } from '@heynixie/contract';
    const nixie = buildNixieClient({ baseURL: 'https://api.example.org', fetch, headers: {} });
    const listed = await nixie.act('conversation.list', {});
    if (listed.kind === 'done') {
      const threads: readonly { threadID: string }[] = listed.value.items;
    }
    // @ts-expect-error Unknown operation
    await nixie.act('conversation.missing', {});
    // @ts-expect-error Invalid cursor
    await nixie.act('conversation.list', { cursor: 42 });
    // @ts-expect-error Invalid result field
    if (listed.kind === 'done') listed.value.missing;
  `,
  );

  const smokeTest = `
    import assert from 'node:assert/strict';
    import { buildNixieClient } from '@heynixie/contract';

    const answer = { kind: 'done', value: { items: [], next: null } };
    async function answerRequest(url, init) {
      const request = new Request(url, init);
      assert.equal(request.url, 'https://api.example.org/rpc/operations/act');
      assert.deepEqual((await request.json()).json, { operation: 'conversation.list', input: {} });
      return Response.json({ json: answer });
    }

    const nixie = buildNixieClient({ baseURL: 'https://api.example.org', fetch: answerRequest });
    assert.deepEqual(await nixie.act('conversation.list', {}), answer);
  `;

  const [result, loaded] = await Promise.all([
    $`tsc --noEmit --strict --module nodenext client.mts`.cwd(consumer).quiet().nothrow(),
    $`node --input-type=module --eval ${smokeTest}`.cwd(consumer).quiet().nothrow(),
  ]);

  expect({ exitCode: loaded.exitCode, errors: loaded.stderr.toString() }).toStrictEqual({
    exitCode: 0,
    errors: '',
  });

  expect({ exitCode: result.exitCode, output: result.text() }).toStrictEqual({
    exitCode: 0,
    output: '',
  });
});
