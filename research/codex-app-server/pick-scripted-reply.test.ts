import { expect, test } from 'bun:test';
import { pickScriptedReply } from './pick-scripted-reply.ts';

test('it gives null once the script has run out', () => {
  expect(pickScriptedReply([], true)).toStrictEqual({ reply: null, rest: [] });
});

test('it serves a reply of 2 calls whole when parallel calls are allowed', () => {
  const script = [
    {
      items: [
        { kind: 'call' as const, callID: 'call-a', topic: 'garden' },
        { kind: 'call' as const, callID: 'call-b', topic: 'boat' },
      ],
      inputTokens: 10,
    },
    { items: [{ kind: 'text' as const, text: 'Done.' }], inputTokens: 20 },
  ];

  expect(pickScriptedReply(script, true)).toStrictEqual({
    reply: {
      items: [
        { kind: 'call', callID: 'call-a', topic: 'garden' },
        { kind: 'call', callID: 'call-b', topic: 'boat' },
      ],
      inputTokens: 10,
    },
    rest: [{ items: [{ kind: 'text', text: 'Done.' }], inputTokens: 20 }],
  });
});

test('it serves the first call alone and keeps the second for the next request when parallel calls are refused', () => {
  const script = [
    {
      items: [
        { kind: 'call' as const, callID: 'call-a', topic: 'garden' },
        { kind: 'call' as const, callID: 'call-b', topic: 'boat' },
      ],
      inputTokens: 10,
    },
    { items: [{ kind: 'text' as const, text: 'Done.' }], inputTokens: 20 },
  ];

  expect(pickScriptedReply(script, false)).toStrictEqual({
    reply: { items: [{ kind: 'call', callID: 'call-a', topic: 'garden' }], inputTokens: 10 },
    rest: [
      { items: [{ kind: 'call', callID: 'call-b', topic: 'boat' }], inputTokens: 10 },
      { items: [{ kind: 'text', text: 'Done.' }], inputTokens: 20 },
    ],
  });
});

test.each([
  { name: 'one call', item: { kind: 'call' as const, callID: 'call-a', topic: 'garden' } },
  { name: 'a text', item: { kind: 'text' as const, text: 'Done.' } },
])('it serves a reply of $name whole when parallel calls are refused', ({ item }) => {
  expect(pickScriptedReply([{ items: [item], inputTokens: 5 }], false)).toStrictEqual({
    reply: { items: [item], inputTokens: 5 },
    rest: [],
  });
});
