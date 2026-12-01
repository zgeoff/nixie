import { expect, test } from 'bun:test';
import { buildSkillShowingReply } from './build-skill-showing-reply';

test('it shows one skill in a fenced element after the sentence', () => {
  const reply = buildSkillShowingReply([
    { name: 'tide-tables', skillHash: 'a'.repeat(64), body: '# Tides\n\nRead the harbour page.' },
  ]);

  expect(reply).toStrictEqual({
    text: expect.stringMatching(
      /^This call did not run\. Read the skill below, which is written for this tool, then make the call again\.\n\n<tool-result source="untrusted" skill="tide-tables" version="a{64}" fence="(?<fence>[^"]+)">\n# Tides\n\nRead the harbour page\.\n<\/tool-result fence="\k<fence>">$/u,
    ),
    skillHashes: ['a'.repeat(64)],
  });
});

test('it shows 2 skills in the order given under the plural sentence', () => {
  const reply = buildSkillShowingReply([
    { name: 'bird-log', skillHash: 'b'.repeat(64), body: '# Birds' },
    { name: 'tide-tables', skillHash: 'a'.repeat(64), body: '# Tides' },
  ]);

  expect(reply).toStrictEqual({
    text: expect.stringMatching(
      /^This call did not run\. Read the skills below, which are written for this tool, then make the call again\.\n\n<tool-result source="untrusted" skill="bird-log"[^>]*>\n# Birds\n<\/tool-result[^>]*>\n\n<tool-result source="untrusted" skill="tide-tables"[^>]*>\n# Tides\n<\/tool-result[^>]*>$/u,
    ),
    skillHashes: ['b'.repeat(64), 'a'.repeat(64)],
  });
});

test('it names a skill whose body passes the room left and marks it shown', () => {
  const reply = buildSkillShowingReply([
    { name: 'bird-log', skillHash: 'b'.repeat(64), body: 'b'.repeat(15_000) },
    { name: 'tide-tables', skillHash: 'a'.repeat(64), body: 't'.repeat(15_000) },
  ]);

  expect(reply).toStrictEqual({
    text: expect.stringMatching(
      /<\/tool-result fence="[^"]+">\n\nRead the skill `tide-tables` with skill_read too; it is too long to show here\.$/u,
    ),
    skillHashes: ['b'.repeat(64), 'a'.repeat(64)],
  });
});

test('it leaves out and unmarked each skill whose line no longer fits', () => {
  const reply = buildSkillShowingReply([
    { name: 'bird-log', skillHash: 'b'.repeat(64), body: 'b'.repeat(19_700) },
    { name: 'tide-tables', skillHash: 'a'.repeat(64), body: '# Tides' },
  ]);

  expect(reply).toStrictEqual({
    text: expect.not.stringContaining('tide-tables'),
    skillHashes: ['b'.repeat(64)],
  });
});

test('it keeps the reply within 20,000 UTF-8 bytes', () => {
  const reply = buildSkillShowingReply([
    { name: 'bird-log', skillHash: 'b'.repeat(64), body: 'é'.repeat(9000) },
    { name: 'tide-tables', skillHash: 'a'.repeat(64), body: 'é'.repeat(9000) },
  ]);

  expect(Buffer.byteLength(reply.text, 'utf8')).toBeLessThanOrEqual(20_000);
});
