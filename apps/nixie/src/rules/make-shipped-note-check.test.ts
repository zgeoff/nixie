import { expect, test } from 'bun:test';
import { buildNixieStarterRules } from './build-nixie-starter-rules.ts';
import { makeShippedNoteCheck } from './make-shipped-note-check.ts';

test('it takes the note of every starter rule', () => {
  const rules = buildNixieStarterRules('solver.example');
  const isShippedNote = makeShippedNoteCheck(rules);
  const missed = rules.filter((rule) => rule.note === undefined || !isShippedNote(rule.note));

  expect(missed).toStrictEqual([]);
});

test('it leaves a note that you wrote as yours', () => {
  const rules = buildNixieStarterRules('solver.example');
  const isShippedNote = makeShippedNoteCheck(rules);

  expect(isShippedNote('My notes stay for good.')).toBeFalse();
});
