import { expect, onTestFinished, test } from 'bun:test';
import { makeLeavingScan } from './make-leaving-scan.ts';

function setupTest(answer: () => Response) {
  const asked: unknown[] = [];

  const proxy = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: {
      '/scan': async (request) => {
        const body: unknown = await request.json();

        asked.push(body);

        return answer();
      },
    },
  });

  onTestFinished(() => proxy.stop(true));

  const request = { url: 'https://shop.example/', headers: 'GET /', body: '' };

  return { asked, request, scan: makeLeavingScan(proxy.port ?? 0) };
}

test('it lets a request go on a null rule, and asks about all of it', async () => {
  const ctx = setupTest(() => Response.json({ rule: null }));

  const refusal = await ctx.scan(ctx.request);

  expect({ refusal, asked: ctx.asked }).toStrictEqual({ refusal: null, asked: [ctx.request] });
});

test.each([
  { title: 'a rule', answer: () => Response.json({ rule: 'known-value' }), refusal: 'known-value' },
  {
    title: 'another status with a null rule',
    answer: () => Response.json({ rule: null }, { status: 500 }),
    refusal: 'the scan answered 500',
  },
  { title: 'no rule at all', answer: () => Response.json({}), refusal: 'the scan did not answer' },
  { title: 'no JSON', answer: () => new Response('ok'), refusal: 'the scan did not answer' },
])('it keeps a request in on $title', async (row) => {
  const ctx = setupTest(row.answer);

  const refusal = await ctx.scan(ctx.request);

  expect(refusal).toBe(row.refusal);
});

test('it keeps a request in when no proxy listens', async () => {
  const closed = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    routes: { '/scan': new Response('gone') },
  });

  const port = closed.port ?? 0;

  await closed.stop(true);

  const scan = makeLeavingScan(port);

  const refusal = await scan({ url: 'https://shop.example/', headers: '', body: '' });

  expect(refusal).toBe('the scan did not answer');
});
