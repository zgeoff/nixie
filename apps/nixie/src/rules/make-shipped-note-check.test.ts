import { expect, test } from 'bun:test';
import { buildMockActors } from '../start/test-utils/build-mock-actors.ts';
import { buildNixieStarterRules } from './build-nixie-starter-rules.ts';
import { makeShippedNoteCheck } from './make-shipped-note-check.ts';

test('it takes the note of every starter rule', () => {
  const rules = buildNixieStarterRules(buildMockActors(), 'solver.example');
  const isShippedNote = makeShippedNoteCheck(rules);
  const missed = rules.filter((rule) => rule.note === undefined || !isShippedNote(rule.note));

  expect(missed).toStrictEqual([]);
});

test('it takes a starter note that a later release worded another way', () => {
  const isShippedNote = makeShippedNoteCheck([]);

  expect(
    isShippedNote(
      "Stopping a task from a command on nixie's own machine never asks, because it may run when no browser can sign in.",
    ),
  ).toBeTrue();
});

test('it takes a note that the import says is not in your words', () => {
  const isShippedNote = makeShippedNoteCheck([], (note) => note === 'From before.');

  expect(isShippedNote('From before.')).toBeTrue();
});

test('it leaves a note that you wrote as yours', () => {
  const rules = buildNixieStarterRules(buildMockActors(), 'solver.example');
  const isShippedNote = makeShippedNoteCheck(rules);

  expect(isShippedNote('My notes stay for good.')).toBeFalse();
});
