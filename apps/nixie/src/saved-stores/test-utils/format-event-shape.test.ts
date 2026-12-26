import { expect, test } from 'bun:test';
import { formatEventShape } from './format-event-shape.ts';

test('it writes the kind, then the shape of each part of the event', () => {
  const line = formatEventShape(
    {
      kind: 'garden.planted',
      clear: { bedID: 'bed-1' },
      payload: { seeds: 4, plant: 'tulips' },
      references: [
        { role: 'quotes', target: { type: 'garden.bed', id: 'bed-2' } },
        { role: 'copies', target: { type: 'garden.bed', id: 'bed-1' } },
        { role: 'copies', target: { type: 'garden.bed', id: 'bed-3' } },
      ],
      attachments: [new TextEncoder().encode('{"rows":2}'), Uint8Array.of(0xff, 0xd8)],
    },
    [],
  );

  expect(line).toStrictEqual(
    'garden.planted clear{bedID:string} payload{plant:string,seeds:number} references[copies:garden.bed|quotes:garden.bed] attachments[bytes|{rows:number}]',
  );
});
