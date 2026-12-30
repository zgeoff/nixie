import { expect, test } from 'bun:test';
import { UnreadableEventError } from '@heynixie/kernel';
import { parseLoopClear } from './parse-loop-clear.ts';

test.each([
  [
    'agent.input',
    {
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 900,
      zone: 'Asia/Tokyo',
      shortID: 'k3f9',
      messageType: 'reminder',
      sinceTurnMs: 60,
      sinceOwnerMs: 70,
      scopeID: 'r-1',
      shownItems: ['skills:k3f9@4'],
    },
    {
      kind: 'input',
      wake: false,
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 900,
      zone: 'Asia/Tokyo',
      shortID: 'k3f9',
      messageType: 'reminder',
      sinceTurnMs: 60,
      sinceOwnerMs: 70,
      scopeID: 'r-1',
      shownItems: ['skills:k3f9@4'],
    },
  ],
  [
    'agent.input',
    {
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 900,
      zone: 'Asia/Tokyo',
    },
    {
      kind: 'input',
      wake: false,
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 900,
      zone: 'Asia/Tokyo',
    },
  ],
  [
    'agent.input',
    {
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 1000,
      zone: 'Asia/Tokyo',
      files: [{ fileID: 'f-1', mediaType: 'audio/mp4', bytes: 90, durationMs: 41_000 }],
      pictures: [
        {
          fileID: 'f-2',
          region: { left: 0, top: 0.5, width: 0.5, height: 0.25 },
          mediaType: 'image/png',
          unshown: 'too-big',
        },
      ],
    },
    {
      kind: 'input',
      wake: false,
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 1000,
      zone: 'Asia/Tokyo',
      files: [{ fileID: 'f-1', mediaType: 'audio/mp4', bytes: 90, durationMs: 41_000 }],
      pictures: [
        {
          fileID: 'f-2',
          region: { left: 0, top: 0.5, width: 0.5, height: 0.25 },
          mediaType: 'image/png',
          unshown: 'too-big',
        },
      ],
    },
  ],
  [
    'agent.input',
    { turnID: 't-1', wake: true, key: 'idle:1', scopeID: 'r-1' },
    { kind: 'input', wake: true, turnID: 't-1', key: 'idle:1', scopeID: 'r-1' },
  ],
  [
    'agent.context',
    { turnID: 't-1', shownItems: ['skills:h7r2@1'], zone: 'Asia/Tokyo' },
    {
      kind: 'context',
      turnID: 't-1',
      shownItems: ['skills:h7r2@1'],
      zone: 'Asia/Tokyo',
    },
  ],
  ['agent.wake', { key: 'idle:1' }, { kind: 'wake', key: 'idle:1' }],
  ['agent.cursor', { messageID: 'm-1' }, { kind: 'cursor', messageID: 'm-1' }],
  [
    'agent.context',
    {
      turnID: 't-1',
      sources: [{ type: 'notes.note', id: 'n-1' }],
      shownItems: ['skills:k3f9@4'],
      zone: 'Asia/Tokyo',
    },
    {
      kind: 'context',
      zone: 'Asia/Tokyo',
      turnID: 't-1',
      shownItems: ['skills:k3f9@4'],
    },
  ],
  [
    'agent.opened',
    {
      reason: 'model',
      digest: 'd-2',
      model: 'fern',
      provider: 'orchard',
      zone: 'Asia/Tokyo',
      carried: ['shed_rake'],
    },
    {
      kind: 'opened',
      reason: 'model',
      digest: 'd-2',
      model: 'fern',
      provider: 'orchard',
      zone: 'Asia/Tokyo',
      carried: ['shed_rake'],
    },
  ],
  [
    'agent.heads-up',
    { turnID: 't-1', zone: 'Asia/Tokyo' },
    { kind: 'heads-up', turnID: 't-1', zone: 'Asia/Tokyo' },
  ],
  [
    'agent.request-started',
    {
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      contextWindow: 9000,
      choice: {
        provider: 'orchard',
        model: 'fern',
        effort: 'high',
        cacheFor: 'hour',
        upstream: 'hedge',
      },
    },
    {
      kind: 'request-started',
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      contextWindow: 9000,
      choice: {
        provider: 'orchard',
        model: 'fern',
        effort: 'high',
        cacheFor: 'hour',
        upstream: 'hedge',
      },
    },
  ],
  [
    'agent.request-started',
    {
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      cutBy: 'm-1',
      contextWindow: 9000,
      choice: { provider: 'orchard', model: 'fern', effort: 'high' },
    },
    {
      kind: 'request-started',
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      cutBy: 'm-1',
      contextWindow: 9000,
      choice: { provider: 'orchard', model: 'fern', effort: 'high' },
    },
  ],
  [
    'agent.message',
    {
      turnID: 't-1',
      requestID: 'q-1',
      stop: 'tool_uses',
      toolUses: [{ id: 'u-1', name: 'dig' }],
      reply: { type: 'threads.message', id: 'm-2' },
      contextTokens: 12,
      usage: { inputTokens: 10 },
    },
    {
      kind: 'message',
      turnID: 't-1',
      requestID: 'q-1',
      stop: 'tool_uses',
      toolUses: [{ id: 'u-1', name: 'dig' }],
      reply: { type: 'threads.message', id: 'm-2' },
      contextTokens: 12,
    },
  ],
  [
    'agent.message',
    { turnID: 't-1', requestID: 'q-1', stop: 'end', toolUses: [] },
    {
      kind: 'message',
      turnID: 't-1',
      requestID: 'q-1',
      stop: 'end',
      toolUses: [],
      reply: null,
      contextTokens: null,
    },
  ],
  [
    'agent.tool-use-input',
    { turnID: 't-1', toolUseID: 'u-1' },
    { kind: 'tool-use-input', turnID: 't-1', toolUseID: 'u-1' },
  ],
  [
    'agent.tool-use-started',
    { turnID: 't-1', toolUseID: 'u-1', name: 'dig' },
    { kind: 'tool-use-started', turnID: 't-1', toolUseID: 'u-1', name: 'dig' },
  ],
  [
    'agent.tool-use-ended',
    {
      turnID: 't-1',
      toolUseID: 'u-1',
      outcome: 'asked',
      sources: [{ type: 'notes.note', id: 'n-1' }],
      shownItems: ['skills:k3f9@4'],
      loads: ['shed_rake'],
      untraced: true,
      endsTurn: true,
      questionShortID: 'k3f9',
    },
    {
      kind: 'tool-use-ended',
      turnID: 't-1',
      toolUseID: 'u-1',
      outcome: 'asked',
      shownItems: ['skills:k3f9@4'],
      loads: ['shed_rake'],
      endsTurn: true,
      hasChanged: false,
      questionShortID: 'k3f9',
    },
  ],
  [
    'agent.tool-use-ended',
    { turnID: 't-1', toolUseID: 'u-1', outcome: 'done' },
    {
      kind: 'tool-use-ended',
      turnID: 't-1',
      toolUseID: 'u-1',
      outcome: 'done',
      shownItems: [],
      loads: [],
      endsTurn: false,
      hasChanged: false,
    },
  ],
  [
    'agent.request-ended',
    { turnID: 't-1', requestID: 'q-1', purpose: 'turn', outcome: 'failed', error: 'overloaded' },
    {
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'overloaded',
    },
  ],
  [
    'agent.request-ended',
    {
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'rate_limit',
      retryAtMs: 5000,
    },
    {
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      outcome: 'failed',
      error: 'rate_limit',
      retryAtMs: 5000,
    },
  ],
  [
    'agent.request-ended',
    {
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      outcome: 'interrupted',
      cutBy: 'forget',
    },
    {
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'turn',
      outcome: 'interrupted',
      error: null,
      cutBy: 'forget',
    },
  ],
  [
    'agent.request-ended',
    { turnID: 't-1', requestID: 'q-1', purpose: 'compaction', outcome: 'interrupted' },
    {
      kind: 'request-ended',
      turnID: 't-1',
      requestID: 'q-1',
      purpose: 'compaction',
      outcome: 'interrupted',
      error: null,
    },
  ],
  [
    'agent.turn-ended',
    { turnID: 't-1', outcome: 'finished', silent: true, omitted: true },
    { kind: 'turn-ended', turnID: 't-1', outcome: 'finished', silent: true, omitted: true },
  ],
  [
    'agent.turn-ended',
    { turnID: 't-1', outcome: 'failed', reason: 'unanswered' },
    {
      kind: 'turn-ended',
      turnID: 't-1',
      outcome: 'failed',
      reason: 'unanswered',
      silent: false,
      omitted: false,
    },
  ],
  [
    'agent.compacted',
    { turnID: 't-1', requestID: 'q-1', zone: 'Asia/Tokyo' },
    { kind: 'compacted', turnID: 't-1', requestID: 'q-1', zone: 'Asia/Tokyo' },
  ],
  [
    'agent.compacted',
    { turnID: null, requestID: null, zone: null },
    { kind: 'compacted', turnID: null, requestID: null, zone: null },
  ],
  ['agent.cleared', { reason: 'fresh' }, { kind: 'cleared', reason: 'fresh' }],
  [
    'agent.renewed',
    { reason: 'forget', afterMessageID: null, sources: [], zone: 'Asia/Tokyo' },
    { kind: 'renewed', reason: 'forget', afterMessageID: null, zone: 'Asia/Tokyo' },
  ],
  [
    'agent.limited',
    { turnID: 't-1', requestID: 'q-1' },
    { kind: 'limited', turnID: 't-1', requestID: 'q-1' },
  ],
  ['agent.interrupt', { turnID: 't-1' }, { kind: 'interrupt', turnID: 't-1' }],
  [
    'agent.interrupt',
    { turnID: 't-1', post: { type: 'workshop.post', id: 'p-1' } },
    { kind: 'interrupt', turnID: 't-1', post: { type: 'workshop.post', id: 'p-1' } },
  ],
  [
    'agent.news',
    { turnID: 't-1', version: '2.0.0', personaFingerprint: 'p-1', zone: 'Asia/Tokyo' },
    {
      kind: 'news',
      turnID: 't-1',
      version: '2.0.0',
      personaFingerprint: 'p-1',
      zone: 'Asia/Tokyo',
      outageToMs: null,
      restoredCopyID: null,
    },
  ],
  [
    'agent.news',

    // persona held a fingerprint of the whole prompt, which says nothing of the persona
    { turnID: 't-1', version: '2.0.0', persona: 'whole-prompt', zone: 'Asia/Tokyo' },
    {
      kind: 'news',
      turnID: 't-1',
      version: '2.0.0',
      personaFingerprint: null,
      zone: 'Asia/Tokyo',
      outageToMs: null,
      restoredCopyID: null,
    },
  ],
  [
    'agent.task-state',
    { turnID: 't-1', zone: 'Asia/Tokyo' },
    { kind: 'task-state', turnID: 't-1', zone: 'Asia/Tokyo' },
  ],
])('it reads %s with %o', (kind, clear, record) => {
  const parsed: unknown = parseLoopClear({ kind, clear });

  expect(parsed).toStrictEqual(record);
});

test('it ignores the source list on an old renewal', () => {
  const parsed = parseLoopClear({
    kind: 'agent.renewed',
    clear: {
      reason: 'import',
      afterMessageID: null,
      zone: 'Asia/Tokyo',
      sources: [{ type: 'threads.message', id: 'm-1', stale: true }],
      stale: true,
    },
  });

  expect(parsed).toStrictEqual({
    kind: 'renewed',
    reason: 'import',
    afterMessageID: null,
    zone: 'Asia/Tokyo',
  });
});

test.each([
  ['agent.input', { messageID: 'm-1' }, 'turnID'],
  ['agent.input', { turnID: 't-1', messageID: 'm-1', source: { id: 'm-1' } }, 'source.type'],
  [
    'agent.input',
    { turnID: 't-1', messageID: 'm-1', source: { type: 'threads.message', id: 'm-1' } },
    'sentAtMs',
  ],
  [
    'agent.input',
    {
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 900,
    },
    'zone',
  ],
  ['agent.context', { turnID: 't-1', sources: [], shownItems: [] }, 'zone'],
  [
    'agent.opened',
    { reason: 'first', digest: 'd-1', model: 'fern', provider: 'orchard', carried: [] },
    'zone',
  ],
  [
    'agent.opened',
    { reason: 'first', digest: 'd-1', model: 'fern', provider: 'orchard' },
    'carried',
  ],
  ['agent.heads-up', { turnID: 't-1' }, 'zone'],
  ['agent.compacted', { turnID: null, requestID: null }, 'zone'],
  ['agent.compacted', { turnID: 't-1', requestID: 'q-1', zone: null }, 'zone'],
  ['agent.renewed', { reason: 'forget', afterMessageID: null, sources: [] }, 'zone'],
  ['agent.news', { turnID: 't-1', version: '2.0.0' }, 'zone'],
  ['agent.task-state', { turnID: 't-1' }, 'zone'],
  [
    'agent.input',
    {
      turnID: 't-1',
      messageID: 'm-1',
      source: { type: 'threads.message', id: 'm-1' },
      sentAtMs: 900,
      zone: 'Asia/Tokyo',
      files: [{ bytes: 90 }],
    },
    'files.0.fileID',
  ],
  ['agent.input', { turnID: 't-1', wake: true }, 'key'],
  ['agent.wake', {}, 'key'],
  ['agent.cursor', {}, 'messageID'],
  ['agent.context', { turnID: 't-1', sources: [] }, 'shownItems'],
  ['agent.opened', { reason: 'bored', digest: 'd-1', model: 'fern' }, 'reason'],
  ['agent.opened', { reason: 'first', digest: 'd-1', model: 'fern' }, 'provider'],
  ['agent.heads-up', {}, 'turnID'],
  ['agent.request-started', { turnID: 't-1', requestID: 'q-1' }, 'purpose'],
  ['agent.request-started', { turnID: 't-1', requestID: 'q-1', purpose: 'turn' }, 'contextWindow'],
  [
    'agent.request-started',
    { turnID: 't-1', requestID: 'q-1', purpose: 'turn', contextWindow: 9000 },
    'choice',
  ],
  [
    'agent.message',
    { turnID: 't-1', requestID: 'q-1', stop: 'end', toolUses: [{ id: 'u-1' }] },
    'toolUses.0.name',
  ],
  ['agent.tool-use-input', { turnID: 't-1' }, 'toolUseID'],
  ['agent.tool-use-started', { turnID: 't-1', toolUseID: 'u-1' }, 'name'],
  ['agent.request-ended', { turnID: 't-1', requestID: 'q-1', purpose: 'turn' }, 'outcome'],
  ['agent.turn-ended', { turnID: 't-1' }, 'outcome'],
  ['agent.compacted', { requestID: null }, 'turnID'],
  ['agent.compacted', { turnID: null }, 'requestID'],
  ['agent.cleared', {}, 'reason'],
  ['agent.renewed', { reason: 'forget', sources: [] }, 'afterMessageID'],
  ['agent.limited', { turnID: 't-1' }, 'requestID'],
  ['agent.interrupt', {}, 'turnID'],
  ['agent.news', { turnID: 't-1', zone: 'UTC' }, 'version'],
  ['agent.task-state', null, 'content'],
])('it refuses %s with %o, and names the field', (kind, clear, field) => {
  expect(() => parseLoopClear({ kind, clear })).toThrowWithMessage(
    UnreadableEventError,
    `${kind} has no usable ${field}`,
  );
});

test("it refuses a kind that is no transcript's event", () => {
  expect(() => parseLoopClear({ kind: 'agent.slept', clear: {} })).toThrow(
    'agent.slept is not a transcript event kind',
  );
});
