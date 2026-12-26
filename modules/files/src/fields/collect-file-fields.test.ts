import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { collectFileFields } from './collect-file-fields.ts';

test('it holds a file under two fields at once to the types both take, and shows it when either does', () => {
  const shown = z.object({ cover: field.file({ types: ['image/*'], isShown: true }) });
  const typed = z.object({ cover: field.file({ types: ['image/png', 'text/plain'] }) });
  const schema = z.toJSONSchema(z.intersection(shown, typed));

  expect(collectFileFields(schema, { cover: 'a' })).toStrictEqual([
    {
      path: ['cover'],
      fileID: 'a',
      mediaTypes: ['image/png'],
      maxBytes: null,
      isShown: true,
      isSure: true,
      isName: false,
    },
  ]);
});

test('it reads the types a field takes and whether the model sees it', () => {
  const schema = z.toJSONSchema(
    z.object({ shown: field.file({ types: ['image/*'], isShown: true }), plain: field.file() }),
  );

  expect(collectFileFields(schema, { shown: 'a', plain: 'b' })).toStrictEqual([
    {
      path: ['shown'],
      fileID: 'a',
      mediaTypes: ['image/*'],
      maxBytes: null,
      isShown: true,
      isSure: true,
      isName: false,
    },
    {
      path: ['plain'],
      fileID: 'b',
      mediaTypes: null,
      maxBytes: null,
      isShown: false,
      isSure: true,
      isName: false,
    },
  ]);
});

test('it leaves out every value that a field marks as something else', () => {
  const schema = z.toJSONSchema(z.object({ cover: field.file(), note: field.outsideText() }));

  expect(collectFileFields(schema, { cover: 'a', note: 'b' })).toStrictEqual([
    {
      path: ['cover'],
      fileID: 'a',
      mediaTypes: null,
      maxBytes: null,
      isShown: false,
      isSure: true,
      isName: false,
    },
  ]);
});
