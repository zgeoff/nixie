import { expect, test } from 'bun:test';
import { pickV1DefinitionsFiles } from './pick-v1-definitions-files.ts';

test.each([
  ['a root file of the layout', 'persona.md', true],
  ['a root file outside the layout', 'README.md', false],
  ['any file under skills', 'skills/compost/notes.txt', true],
  ['a prompt in markdown', 'prompts/session.md', true],
  ['a prompt of another extension', 'prompts/session.txt', false],
  ['a task script', 'tasks/water.ts', true],
  ['a task in JSON', 'tasks/water.json', false],
  ['an mcp setting', 'mcp/servers.yaml', true],
  ['a folder outside the layout', 'notes/beds.md', false],
  ['a file under a dot folder', 'skills/.git/config', false],
  ['a dot file at the root', '.persona.md', false],
] as const)('#pickV1DefinitionsFiles judges %s', (_case, path, isPicked) => {
  const expected = isPicked ? [path] : [];

  expect(pickV1DefinitionsFiles([path], { isVoiceOn: false })).toStrictEqual(expected);
});

test('#pickV1DefinitionsFiles keeps the voice folder only with voice on', () => {
  expect({
    on: pickV1DefinitionsFiles(['voice/voice.yaml'], { isVoiceOn: true }),
    off: pickV1DefinitionsFiles(['voice/voice.yaml'], { isVoiceOn: false }),
  }).toStrictEqual({ on: ['voice/voice.yaml'], off: [] });
});
