import { expect, test } from 'bun:test';
import { buildScreensImport } from './build-screens-import.ts';

test('#buildScreensImport keeps a picture once for all revisions, as a copy of its original with its photo mark', () => {
  const body = {
    name: 'Tides',
    manifest: {},
    files: [],
    images: [
      {
        earlierID: 'img_heron1',
        originalID: 'file-1',
        lineage: [
          { type: 'images.image', id: 'image-1' },
          { type: 'conversation.message', id: 'message-1' },
        ],
        fileID: 'copy-1',
        isPhoto: true,
      },
    ],
  };

  const built = buildScreensImport(
    {
      widgets: [
        {
          widgetID: 'tide',
          revisions: [
            { atMs: 1000, body },
            { atMs: 2000, body },
          ],
          isRetired: false,
          instances: [],
          contents: new Map([['copy-1', new Uint8Array([7])]]),
        },
      ],
      packages: [],
      endedAtMs: 5000,
      actorID: 'assistant',
    },
    { newID: () => 'event', newShortID: (kind) => kind },
  );

  const saved = built.records.filter((record) => record.subject.id === 'copy-1');
  const versions = built.records.filter((record) => record.subject.id === 'tide');

  const widget = {
    name: 'Tides',
    manifest: { images: ['file-1'] },
    files: [],
    images: [{ earlierID: 'img_heron1', originalID: 'file-1', fileID: 'copy-1', bytes: 1 }],
  };

  expect({
    contents: built.contents.map((content) => [content.fileID, content.bytes]),
    copies: saved.flatMap((record) => record.references ?? []),
    added: versions.map((record) => record.clear?.['added']),
    versions,
  }).toMatchObject({
    contents: [['copy-1', new Uint8Array([7])]],
    copies: [
      { role: 'copies', target: { type: 'screens.widget', id: 'tide' } },
      { role: 'copies', target: { type: 'files.file', id: 'file-1' } },
      { role: 'copies', target: { type: 'images.image', id: 'image-1' } },
      { role: 'copies', target: { type: 'conversation.message', id: 'message-1' } },
    ],
    added: [[{ fileID: 'copy-1', digest: 'copy-1', bytes: 1, isPhoto: true }], []],
    versions: [
      { content: { kind: 'present', payload: { body: widget } } },
      { content: { kind: 'present', payload: { body: widget } } },
    ],
  });
});
