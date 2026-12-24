import { expect, test } from 'bun:test';
import { renderRefusal } from './render-refusal.ts';

test.each([
  {
    name: 'the sentence that the operation gives',
    view: { refusal: { kind: 'dry' }, shown: { kind: 'dry' }, sentence: 'The well is dry.' },
    text: 'The well is dry.',
  },
  {
    name: 'the message of the refusal in place of that sentence',
    view: {
      refusal: { code: 'DRY', message: 'The well is dry. Call well_fill first.' },
      shown: { code: 'DRY', message: 'The well is dry. Call well_fill first.' },
      sentence: 'The well is dry.',
    },
    text: 'The well is dry. Call well_fill first.',
  },
  {
    name: 'an ID as the model writes it, on a line of its own',
    view: {
      refusal: { kind: 'taken', bedID: 'b-1', sentence: 'Another bed has that name.' },
      shown: { kind: 'taken', bedID: 'bed_7k2m', sentence: 'Another bed has that name.' },
      sentence: undefined,
    },
    text: 'Another bed has that name.\nbedID: bed_7k2m',
  },
  {
    name: 'a time in the zone, on a line of its own',
    view: {
      refusal: { kind: 'past', nowMs: 5 },
      shown: { kind: 'past', now: '2027-06-01T09:00+02:00' },
      sentence: 'That time has passed.',
    },
    text: 'That time has passed.\nnow: 2027-06-01T09:00+02:00',
  },
  {
    name: 'no ID that the call sent',
    view: {
      refusal: { kind: 'dug', bedID: 'b-1' },
      shown: { kind: 'dug', bedID: 'bed_7k2m' },
      sentence: 'The bed is dug already.',
      sentInput: { bedID: 'bed_7k2m' },
    },
    text: 'The bed is dug already.',
  },
  {
    name: 'nothing for a refusal with no sentence',
    view: { refusal: { litres: 2 }, shown: { litres: 2 }, sentence: undefined },
    text: null,
  },
])('it gives $name', (row) => {
  expect(renderRefusal({ sentInput: undefined, ...row.view })).toBe(row.text);
});
