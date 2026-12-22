import { expect, test } from 'bun:test';
import { collectExtraPaths, pickSourceRefusal } from './pick-source-refusal.ts';

test('#pickSourceRefusal accepts a container that holds every committed file unchanged', () => {
  const refusal = pickSourceRefusal({
    committed: [
      '100644 blob 1a2b3c4d\tapps/nixie/src/main.ts',
      '100644 blob 5e6f7a8b\tlibs/wire/src/open.ts',
    ].join('\0'),
    served: ['1a2b3c4d apps/nixie/src/main.ts', '5e6f7a8b libs/wire/src/open.ts'].join('\n'),
    ignored: new Set(),
  });

  expect(refusal).toBeNull();
});

test('#pickSourceRefusal refuses a container that holds an older copy of a committed file', () => {
  const refusal = pickSourceRefusal({
    committed: '100644 blob 1a2b3c4d\tapps/nixie/src/main.ts',
    served: '7f7f7f7f apps/nixie/src/main.ts',
    ignored: new Set(),
  });

  expect(refusal).toBe(
    'the running nixie container holds other sources than this tree in 1 files, such as apps/nixie/src/main.ts',
  );
});

test('#pickSourceRefusal refuses a container that lacks a committed file', () => {
  const refusal = pickSourceRefusal({
    committed: '100644 blob 1a2b3c4d\tmodules/memory/src/recall.ts',
    served: '',
    ignored: new Set(),
  });

  expect(refusal).toBe(
    'the running nixie container holds other sources than this tree in 1 files, such as modules/memory/src/recall.ts',
  );
});

test('#pickSourceRefusal refuses a container that holds a file the commit deleted', () => {
  const refusal = pickSourceRefusal({
    committed: '100644 blob 1a2b3c4d\tapps/web/src/routes/index.tsx',
    served: [
      '1a2b3c4d apps/web/src/routes/index.tsx',
      '9e9e9e9e apps/web/src/routes/garden.tsx',
    ].join('\n'),
    ignored: new Set(),
  });

  expect(refusal).toBe(
    'the running nixie container holds other sources than this tree in 1 files, such as apps/web/src/routes/garden.tsx',
  );
});

test('#pickSourceRefusal accepts a file the commit lacks when git ignores it', () => {
  const refusal = pickSourceRefusal({
    committed: '100644 blob 1a2b3c4d\tapps/web/src/routes/index.tsx',
    served: [
      '1a2b3c4d apps/web/src/routes/index.tsx',
      '9e9e9e9e apps/web/src/route-tree.gen.ts',
    ].join('\n'),
    ignored: new Set(['apps/web/src/route-tree.gen.ts']),
  });

  expect(refusal).toBeNull();
});

test('#pickSourceRefusal accepts a container that lacks a committed .env file or dist folder', () => {
  const refusal = pickSourceRefusal({
    committed: [
      '100644 blob 1a2b3c4d\tapps/web/.env.example',
      '100644 blob 5e6f7a8b\tlibs/kit/dist/index.js',
    ].join('\0'),
    served: '',
    ignored: new Set(),
  });

  expect(refusal).toBeNull();
});

test('#pickSourceRefusal accepts a container that lacks a committed e2e suite', () => {
  const refusal = pickSourceRefusal({
    committed: '100644 blob 1a2b3c4d\tapps/nixie/e2e/start-serve.test.ts',
    served: '',
    ignored: new Set(),
  });

  expect(refusal).toBeNull();
});

test('#collectExtraPaths lists the paths a container holds that the commit lacks', () => {
  const extras = collectExtraPaths(
    '100644 blob 1a2b3c4d\tapps/web/src/routes/index.tsx',
    ['1a2b3c4d apps/web/src/routes/index.tsx', '9e9e9e9e apps/web/src/routes/garden.tsx'].join(
      '\n',
    ),
  );

  expect(extras).toStrictEqual(['apps/web/src/routes/garden.tsx']);
});
