import { expect, test } from 'bun:test';
import { listWidgetProblems } from './list-widget-problems.ts';

test('it takes a file that a package holds, and names one that the package lacks', () => {
  const problems = listWidgetProblems(
    { manifest: { packages: ['ink@1.2.3'] }, files: [], images: [] },
    {
      needs: {
        problems: [],
        packageFiles: ['brush.js', 'none.js'].map((name) => ({
          from: 'index.html',
          path: `packages/ink@1.2.3/${name}`,
          opened: `packages/ink@1.2.3/${name}`,
        })),
      },
      goneIDs: new Set(),
      packages: new Map([['ink@1.2.3', { paths: new Set(['brush.js']) }]]),
    },
  );

  expect(problems).toStrictEqual(['index.html: the widget has no file packages/ink@1.2.3/none.js']);
});

test('it names what is gone and lacking of a revision', () => {
  const problems = listWidgetProblems(
    {
      manifest: { packages: ['ink@1.2.3'] },
      files: [
        {
          path: 'pond.png',
          fileID: 'file-1',
          mediaType: 'image/png',
          bytes: 1,
          digest: 'one',
          originalID: null,
        },
      ],
      images: [{ originalID: 'file-2', fileID: 'file-3', bytes: 1 }],
    },
    {
      needs: { problems: [], packageFiles: [] },
      goneIDs: new Set(['file-1', 'file-3']),
      packages: new Map(),
    },
  );

  expect(problems).toStrictEqual([
    "nixie doesn't have the package ink@1.2.3. Add it first.",
    'The file pond.png is gone. Write it again, or remove it.',
    'A picture of the widget is gone. Take it out of images.',
  ]);
});
