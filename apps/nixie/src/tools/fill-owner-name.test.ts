import { expect, test } from 'bun:test';
import { fillOwnerName } from './fill-owner-name.ts';

test('it gives the model the owner name in place of each placeholder in a tool text', () => {
  const specs = [
    {
      name: 'garden_water',
      description:
        "Waters {{ owner.name }}'s garden. {{ owner.nameAtSentenceStart }} decides when.",
      inputSchema: {
        type: 'object',
        properties: {
          bed: { type: 'string', description: 'A bed {{ owner.name }} planted.' },
          litres: { type: 'number' },
        },
        required: ['bed'],
      },
    },
  ];

  expect(fillOwnerName(specs, 'your human')).toStrictEqual([
    {
      name: 'garden_water',
      description: "Waters your human's garden. Your human decides when.",
      inputSchema: {
        type: 'object',
        properties: {
          bed: { type: 'string', description: 'A bed your human planted.' },
          litres: { type: 'number' },
        },
        required: ['bed'],
      },
    },
  ]);
});
