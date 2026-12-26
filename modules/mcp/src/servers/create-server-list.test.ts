import { expect, test } from 'bun:test';
import type { JsonObject } from '@heynixie/kernel';
import { createServerList } from './create-server-list.ts';

interface ServerEvent {
  readonly seq: number;
  readonly kind: string;
  readonly data: JsonObject;
}

function setupTest() {
  const list = createServerList(new Set());

  return {
    ...list,

    // An event about the server orchard-1, as an in-memory projection sees it.
    apply: (event: ServerEvent) => {
      list.projection.apply({
        eventID: `event-${String(event.seq)}`,
        seq: event.seq,
        atMs: event.seq,
        actorID: 'owner',
        kind: event.kind,
        subject: { type: 'mcp.server', id: 'orchard-1' },
        shortID: null,
        references: [],
        clear: {},
        origin: 'native',
        payload: { kind: 'present' },
        attachments: [],
        data: event.data,
      });
    },
  };
}

test('it holds what a call last asked until the call ended', () => {
  const ctx = setupTest();

  ctx.apply({
    seq: 1,
    kind: 'mcp.call-asked',
    data: { actionID: 'prune-1', ask: { kind: 'answered' } },
  });

  const asked = ctx.findAsk('prune-1');

  ctx.apply({ seq: 2, kind: 'mcp.call-asked', data: { actionID: 'prune-1', ask: null } });

  expect({ asked, ended: ctx.findAsk('prune-1') }).toStrictEqual({
    asked: { kind: 'answered' },
    ended: null,
  });
});

test('it lets go of what a call asked once its server is gone', () => {
  const ctx = setupTest();

  ctx.apply({
    seq: 1,
    kind: 'mcp.call-asked',
    data: { actionID: 'prune-1', ask: { kind: 'answered' } },
  });

  ctx.apply({ seq: 2, kind: 'mcp.disconnected', data: {} });

  expect(ctx.findAsk('prune-1')).toBeNull();
});
