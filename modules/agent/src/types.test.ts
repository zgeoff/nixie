import { expectTypeOf, test } from 'bun:test';
import { declined, defineFeature } from '@heynixie/kernel';
import type { SubjectRef } from '@heynixie/kernel';
import type {
  Deliver,
  DeliveryItem,
  Received,
  RequestEnded,
  RequestVerdict,
  ResolveNoticeThread,
  Thread,
  ThreadInbox,
} from './types.ts';

function setupTest() {
  const kit = defineFeature<{ readonly garden_inbox: { message_id: string } }>()({
    name: 'garden',
    subjects: { message: { shortIDPrefix: 'msg' } },
    migrations: [],
  });

  return { kit };
}

test('it accepts a receiver port that waits through declined as a Deliver', () => {
  const ctx = setupTest();

  const deliver = ctx.kit.port((_tx, item: DeliveryItem) => {
    const received: Received = { kind: 'accepted', receipt: item.key };

    const answer =
      item.key === 'busy' ? declined<Received>({ kind: 'wait', reason: 'closed' }) : received;

    return Promise.resolve(answer);
  });

  expectTypeOf(deliver).toExtend<Deliver>();
});

test('it accepts a read port as the notice thread resolver', () => {
  const ctx = setupTest();
  const threadID: string | null = 'thread-1';
  const resolve = ctx.kit.readPort(() => Promise.resolve(threadID));

  expectTypeOf(resolve).toExtend<ResolveNoticeThread>();
});

test('it refuses a port that writes no Received as a Deliver', () => {
  const ctx = setupTest();
  const deliver = ctx.kit.port((_tx, item: DeliveryItem) => Promise.resolve(item.key));

  expectTypeOf(deliver).not.toExtend<Deliver>();
});

test('it accepts a port that delivers into a named thread as a thread inbox', () => {
  const ctx = setupTest();

  const deliver = ctx.kit.port((_tx, threadID: string, item: DeliveryItem) => {
    const received: Received = { kind: 'accepted', receipt: `${threadID}/${item.key}` };

    return Promise.resolve(received);
  });

  expectTypeOf(deliver).toExtend<ThreadInbox['deliver']>();
});

test('it lets a delivered item carry a file', () => {
  expectTypeOf<DeliveryItem>().toHaveProperty('file');
});

test('it types a thread receipt as a subject type, so a reply reference needs no cast', () => {
  expectTypeOf<Thread['receiptType']>().toExtend<SubjectRef['type']>();
});

test("it accepts a port that meters each request's end and answers with a verdict as a thread's request end", () => {
  const ctx = setupTest();

  const requestEnded = ctx.kit.port((_tx, end: RequestEnded) => {
    const verdict: RequestVerdict = end.isAnswered ? 'limit' : 'go-on';

    return Promise.resolve(verdict);
  });

  expectTypeOf(requestEnded).toExtend<NonNullable<Thread['requestEnded']>>();
});

test("it refuses a port that answers with no verdict as a thread's request end", () => {
  const ctx = setupTest();
  const requestEnded = ctx.kit.port(() => Promise.resolve());

  expectTypeOf(requestEnded).not.toExtend<NonNullable<Thread['requestEnded']>>();
});
