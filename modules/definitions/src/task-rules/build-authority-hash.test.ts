import { expect, test } from 'bun:test';
import { buildAuthorityHash } from './build-authority-hash';

test.each([
  ['the name', { name: 'Tidy the Downloads folder' }],
  ['the trigger', { trigger: { schedule: { every: 'week', on: ['mon'], at: '09:00' } } }],
  ['whether it is on', { enabled: false }],
])('it keeps the hash when only %s changes', (_field, change) => {
  const form = {
    name: 'Tidy Downloads',
    brief: 'Delete old files in Downloads.',
    tools: ['files.list', 'files.delete'],
    trigger: { schedule: { every: 'week', on: ['sun'], at: '09:00' } },
    enabled: true,
  };

  const before = buildAuthorityHash({ definitionID: 'tidy-downloads', form, files: {} });

  const after = buildAuthorityHash({
    definitionID: 'tidy-downloads',
    form: { ...form, ...change },
    files: {},
  });

  expect(after).toBe(before);
});

test('it hashes a form with no step, as a parsed definition holds it', () => {
  const form = { name: 'Tidy Downloads', brief: 'Delete old files.', step: null, enabled: true };

  expect(buildAuthorityHash({ definitionID: 'tidy-downloads', form, files: {} })).toMatch(
    /^[0-9a-f]{64}$/u,
  );
});

test.each([
  ['the brief', { brief: 'Delete every file in Downloads.' }],
  ['the tools', { tools: ['files.list', 'files.delete', 'mail.send'] }],
  ['the memory', { memory: 'self_notes' }],
])('it changes the hash when %s changes', (_field, change) => {
  const form = {
    name: 'Tidy Downloads',
    brief: 'Delete old files in Downloads.',
    tools: ['files.list', 'files.delete'],
    enabled: true,
  };

  const before = buildAuthorityHash({ definitionID: 'tidy-downloads', form, files: {} });

  const after = buildAuthorityHash({
    definitionID: 'tidy-downloads',
    form: { ...form, ...change },
    files: {},
  });

  expect(after).not.toBe(before);
});

test('it changes the hash when the instructions change', () => {
  const form = { name: 'Tidy Downloads', brief: 'Delete old files in Downloads.', enabled: true };

  const before = buildAuthorityHash({
    definitionID: 'tidy-downloads',
    form,
    files: { 'tasks/tidy-downloads/instructions.md': 'Keep files from this week.' },
  });

  const after = buildAuthorityHash({
    definitionID: 'tidy-downloads',
    form,
    files: { 'tasks/tidy-downloads/instructions.md': 'Keep nothing.' },
  });

  expect(after).not.toBe(before);
});
