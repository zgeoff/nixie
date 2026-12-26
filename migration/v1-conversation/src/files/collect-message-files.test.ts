import { expect, test } from 'bun:test';
import { collectMessageFiles } from './collect-message-files.ts';

test('it takes the pictures first and then the recordings, each at its attachment', () => {
  const files = collectMessageFiles(
    {
      fields: { text: 'Listen.', audioNames: ['dawn.mp3'] },
      payload: {
        images: [{ mediaType: 'image/jpeg' }, { mediaType: 'image/gif' }],
        audio: [{ mediaType: 'audio/mpeg', bytes: 3, durationSeconds: 2.5 }],
      },
    },
    3,
  );

  expect(files).toStrictEqual([
    { position: 0, name: 'image.jpg', mediaType: 'image/jpeg', durationMs: null },
    { position: 1, name: 'image.gif', mediaType: 'image/gif', durationMs: null },
    { position: 2, name: 'dawn.mp3', mediaType: 'audio/mpeg', durationMs: 2500 },
  ]);
});

test.each([
  { title: 'no names', fields: { text: '' } },
  { title: 'a blank name', fields: { text: '', audioNames: [' '] } },
])('it calls a recording an audio file when v1 kept $title', (row) => {
  const files = collectMessageFiles(
    { fields: row.fields, payload: { audio: [{ mediaType: 'audio/ogg' }] } },
    1,
  );

  expect(files).toStrictEqual([
    { position: 0, name: 'Audio file', mediaType: 'audio/ogg', durationMs: null },
  ]);
});

test.each([
  { title: 'no type', payload: { images: [{}] }, attachments: 1 },
  { title: 'a type v1 never took', payload: { images: [{ mediaType: 'a/b' }] }, attachments: 1 },
  { title: 'no bytes', payload: { images: [{ mediaType: 'image/png' }] }, attachments: 0 },
])('it takes no file from an entry with $title', (row) => {
  const files = collectMessageFiles(
    { fields: { text: '' }, payload: row.payload },
    row.attachments,
  );

  expect(files).toStrictEqual([]);
});
