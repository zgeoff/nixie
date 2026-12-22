import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { readOxcParser } from '@zgeoff/chex/src/test-layout/read-oxc-parser.ts';
import { isRecord } from '@zgeoff/std';
import nixiePlugin from './nixie-plugin.js';

interface RuleInput {
  readonly file: string;
  readonly source: string;
  readonly options?: unknown;
}

async function setupTest() {
  const root = join(import.meta.dir, '../..');

  const parser = await readOxcParser();

  return {
    // Runs one rule over one file in this process, because oxlint's own rule tester refuses Bun.
    collectReports: (name: keyof typeof nixiePlugin.rules, input: RuleInput) => {
      const reports: { messageId: string; data: unknown }[] = [];
      const path = join(root, input.file);

      const visitor = nixiePlugin.rules[name].create({
        filename: path,
        physicalFilename: path,
        options: input.options === undefined ? [] : [input.options],
        report: (report) => {
          reports.push({ messageId: report.messageId, data: report.data });
        },
      });

      new parser.Visitor(visitor).visit(parser.parseSync(path, input.source).program);

      return reports;
    },

    // Each file that the lint config's choose-in-start ignore list names.
    readIgnoredFiles: async () => {
      const text = await Bun.file(join(root, '.oxlintrc.json')).text();

      const config: unknown = Bun.JSONC.parse(text);
      const overrides = [isRecord(config) ? config['overrides'] : []].flat();

      return overrides.flatMap((override) => {
        const rules = isRecord(override) ? override['rules'] : undefined;
        const [, options] = [isRecord(rules) ? rules['nixie/choose-in-start'] : []].flat();
        const entries = [isRecord(options) ? options['ignore'] : []].flat();

        return entries
          .flatMap((entry) => (isRecord(entry) ? [entry['files']].flat() : []))
          .map(String);
      });
    },
    probeFile: (file: string) => Bun.file(join(root, file)).exists(),
  };
}

test('it names only files that exist in the ignore list of choose-in-start', async () => {
  const ctx = await setupTest();
  const files = await ctx.readIgnoredFiles();
  const found = await Promise.all(files.map(async (file) => [file, await ctx.probeFile(file)]));

  expect({
    isFull: files.length > 0,
    missing: found.filter(([, exists]) => exists === false),
  }).toStrictEqual({ isFull: true, missing: [] });
});

test('it refuses the word v1 in the name of product code', async () => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('no-v1-names', {
    file: 'modules/alpha/src/read-v1-name.ts',
    source: "export function readV1Name() {\n  return 'alpha';\n}\n",
  });

  expect(reports).toStrictEqual([{ messageId: 'banned', data: { text: 'readV1Name' } }]);
});

test.each([
  {
    state: 'a module-level Map',
    file: 'libs/omega/src/index.ts',
    source: 'export const handlers = new Map<string, string>();\n',
    report: { messageId: 'registry', data: { name: 'handlers', type: 'Map' } },
  },
  {
    state: 'a module-level let',
    file: 'libs/omega/src/index.ts',
    source: 'let count = 0;\n\nexport function addCount() {\n  count += 1;\n\n  return count;\n}\n',
    report: { messageId: 'mutable', data: { kind: 'let', name: 'count' } },
  },
  {
    state: 'a schema file',
    file: 'libs/omega/src/omega-schema.ts',
    source: 'export const omegaSchema = ["omega_items"];\n',
    report: { messageId: 'schema', data: { file: 'omega-schema.ts' } },
  },
])('it refuses $state in a lib', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('no-lib-state', { file: row.file, source: row.source });

  expect(reports).toStrictEqual([row.report]);
});

test.each([
  {
    choice: 'an adapter',
    source:
      "import { openStore } from '@heynixie/store-sqlite';\n\nexport function openAlphaStore(path: string) {\n  return openStore(path);\n}\n",
    what: 'an adapter (`@heynixie/store-sqlite`)',
  },
  {
    choice: 'the clock',
    source:
      "import { systemClock } from '@zgeoff/std';\n\nexport function readAlphaTime() {\n  return systemClock.now();\n}\n",
    what: 'the clock (`systemClock`)',
  },
  {
    choice: 'an ID',
    source: 'export function createAlphaID() {\n  return crypto.randomUUID();\n}\n',
    what: 'the ID source (`crypto.randomUUID()`)',
  },
  {
    choice: 'the clock through a re-export',
    source: "export { systemClock } from '@zgeoff/std';\n",
    what: 'the clock (`systemClock`)',
  },
  {
    choice: 'the clock through a re-export of every name',
    source: "export * from '@zgeoff/std';\n",
    what: 'the clock (`systemClock`)',
  },
])('it refuses a distribution that chooses $choice outside start', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('choose-in-start', {
    file: 'apps/nixie/src/alpha/alpha.ts',
    source: row.source,
    options: { allow: ['apps/nixie/src/start/'] },
  });

  expect(reports).toStrictEqual([{ messageId: 'chosen', data: { what: row.what } }]);
});

test.each([
  {
    place: 'an adapter in start',
    file: 'apps/nixie/src/start/open-start-store.ts',
    source:
      "import { openStore } from '@heynixie/store-sqlite';\n\nexport function openStartStore(path: string) {\n  return openStore(path);\n}\n",
  },
  {
    place: 'an ID in an entry file',
    file: 'apps/nixie/src/run-nixie-command.ts',
    source: 'export function runNixieCommand() {\n  return crypto.randomUUID();\n}\n',
  },
  {
    place: "an adapter's type outside start",
    file: 'apps/nixie/src/alpha/alpha-store.ts',
    source:
      "import type { openStore } from '@heynixie/store-sqlite';\n\nexport type AlphaStore = ReturnType<typeof openStore>;\n",
  },
])('it accepts $place', async (row) => {
  const ctx = await setupTest();

  const reports = ctx.collectReports('choose-in-start', {
    file: row.file,
    source: row.source,
    options: { allow: ['apps/nixie/src/start/', 'apps/nixie/src/run-nixie-command.ts'] },
  });

  expect(reports).toStrictEqual([]);
});
