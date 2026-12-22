import { expect, test } from 'bun:test';
import { field } from '@heynixie/kernel';
import { z } from 'zod';
import { createMessageType } from '../messages/create-message-type.ts';
import { OWN_TYPES } from '../messages/own-types.ts';
import type { AnyMessageType } from '../types.ts';
import { collectFileTypes } from './collect-file-types.ts';

test('it names each type that marks a file, one inside a definition too', () => {
  const album = z.object({
    cover: field.file(),
    get inside() {
      return z.array(album);
    },
  });

  const posterValue = z.object({ picture: field.file().exactOptional() });
  const labelValue = z.object({ words: z.string() });

  const types = new Map<string, AnyMessageType>([
    ['shelf.album', createMessageType({ value: z.object({ album }) })],
    ['shelf.poster', createMessageType({ value: posterValue })],
    ['shelf.label', createMessageType({ value: labelValue })],
  ]);

  expect([...collectFileTypes(types)]).toStrictEqual(['shelf.album', 'shelf.poster']);
});

test("it names only text among the service's own types", () => {
  const types = new Map<string, AnyMessageType>(Object.entries(OWN_TYPES));

  expect([...collectFileTypes(types)]).toStrictEqual(['text']);
});

test('it throws for a type whose value no JSON Schema can show, by name', () => {
  const value = z.object({
    bank: z.string().meta({ id: 'shore' }),
    beach: z.string().meta({ id: 'shore' }),
  });

  const types = new Map([['pond.edge', createMessageType({ value })]]);

  expect(() => collectFileTypes(types)).toThrow(
    'no JSON Schema can show the value of the message type pond.edge',
  );
});
