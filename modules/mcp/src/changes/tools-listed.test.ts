import { expect, test } from 'bun:test';
import { toToolNames } from './to-tool-names.ts';
import { toolsListed } from './tools-listed.ts';

test('it says each change of a server in one line, and leaves out what did not happen', () => {
  const words = toolsListed.formatWords?.({
    server: 'orchard',
    added: toToolNames(['graft', 'dig']),
    changed: toToolNames([]),
    gone: toToolNames(['water']),
  });

  expect(words).toBe('The tools of orchard changed. New: graft, dig. Gone: water.');
});
