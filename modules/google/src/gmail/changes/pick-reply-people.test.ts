import { expect, test } from 'bun:test';
import { pickReplyPeople } from './pick-reply-people.ts';

function setupTest() {
  return {
    own: 'robin@library.example',
    mail: {
      fromAddress: 'sam@example.org',
      replyTo: [],
      to: ['Robin@Library.example', 'desk@library.example'],
      cc: ['shelf@library.example', 'SAM@example.org'],
    },
  };
}

test.each([
  ['the sender', {}, false, { to: ['sam@example.org'], cc: [] }],
  [
    'everyone but the account itself, each once',
    {},
    true,
    { to: ['sam@example.org'], cc: ['desk@library.example', 'shelf@library.example'] },
  ],
  [
    'the Reply-To',
    { replyTo: ['Orders@example.org'] },
    false,
    { to: ['orders@example.org'], cc: [] },
  ],
  [
    'the first of several Reply-To addresses',
    { replyTo: ['orders@example.org', 'archive@example.org'] },
    false,
    { to: ['orders@example.org'], cc: [] },
  ],
  [
    'everyone but an address of one machine alone',
    { to: ['robin@library.example', 'root@localhost'], cc: ['shelf@library.example'] },
    true,
    { to: ['sam@example.org'], cc: ['shelf@library.example'] },
  ],
  [
    'the sender when the Reply-To is an address of one machine alone',
    { replyTo: ['root@localhost'] },
    false,
    { to: ['sam@example.org'], cc: [] },
  ],
  [
    'the people of a mail of its own',
    { fromAddress: 'ROBIN@library.example' },
    false,
    { to: ['desk@library.example'], cc: [] },
  ],
  [
    'those who had a copy of a mail of its own too',
    { fromAddress: 'robin@library.example' },
    true,
    { to: ['desk@library.example'], cc: ['shelf@library.example', 'sam@example.org'] },
  ],
])('it answers %s', (_name, changed, isReplyAll, people) => {
  const ctx = setupTest();

  expect(pickReplyPeople({ ...ctx.mail, ...changed }, ctx.own, isReplyAll)).toStrictEqual({
    kind: 'people',
    ...people,
  });
});

test.each([
  [
    'nobody but the account',
    { fromAddress: 'ROBIN@library.example', to: [] },
    false,
    'nobody-left',
  ],
  [
    'a sender that nixie can not write to',
    { fromAddress: 'zoë@example.org' },
    false,
    'bad-address',
  ],
  ['one such among the others', { cc: ['zoë@example.org'] }, true, 'bad-address'],
])('it answers no mail with %s', (_name, changed, isReplyAll, kind) => {
  const ctx = setupTest();
  const people = pickReplyPeople({ ...ctx.mail, ...changed }, ctx.own, isReplyAll);

  expect(people).toMatchObject({ kind });
});
