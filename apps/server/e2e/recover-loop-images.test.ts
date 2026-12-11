import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { modelRequestStartedCodec, serializeInput } from '@heynixie/models';
import { startE2ENixie } from '@heynixie/server/test-utils';
import { z } from 'zod';

async function setupTest() {
  const nixie = await startE2ENixie({
    isLoopHarness: true,
    loopImages: { count: 2, bytes: 1_000_000 },
  });

  const source = { provider: 'anthropic', api: 'anthropic-messages', model: 'claude-test-1' };

  const buildAnswer = (text: string) => ({
    kind: 'answer' as const,
    answer: {
      type: 'answer' as const,
      stop: 'end' as const,
      message: { role: 'assistant' as const, content: [{ type: 'text' as const, text }], source },
      usage: {
        uncachedInputTokens: 300,
        cacheReadTokens: 0,
        cacheWrite5mTokens: 0,
        cacheWrite1hTokens: 0,
        outputTokens: 20,
      },
    },
  });

  // an image block as a frame carries it, with its bytes in base64
  const frameImageSchema = z.object({
    type: z.literal('image'),
    mediaType: z.string(),
    data: z.base64(),
  });

  const inputSchema = z.object({
    cacheKey: z.string(),
    system: z.string(),
    tools: z.array(z.json()),
    messages: z.array(z.json()),
  });

  // the input as the step stores it, with each image's bytes replaced by their digest
  const toStoredInput = (input: z.infer<typeof inputSchema>) =>
    JSON.parse(JSON.stringify(input), (_key, value: unknown) => {
      const image = frameImageSchema.safeParse(value);

      return image.success
        ? {
            type: 'image',
            mediaType: image.data.mediaType,
            sha256: createHash('sha256')
              .update(Uint8Array.fromBase64(image.data.data))
              .digest('hex'),
          }
        : value;
    });

  return {
    nixie,
    inputsSchema: z.array(inputSchema),
    toStoredInput,
    replies: { first: buildAnswer('Bed 3 holds kale.'), second: buildAnswer('Bed 4 holds leeks.') },
  };
}

// The second turn's image puts the input past the 2-image limit, so the step leaves the first turn's
// 2 images out before its request.
test.each([
  { row: 'I1, before the images record', point: 'loop.images.before' },
  { row: 'I2, the images record and its notice stored', point: 'loop.images.stored' },
] as const)(
  'it stores one images record and one notice, and sends the input its stored hash names, after a host kill at $row',
  async (row) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start();

    await first.ready;

    await first.request('addLoopReplies', { replies: [ctx.replies.first] });

    void first.request('sendMessage', {
      thread: 'conversation',
      text: 'Bed 3.',
      images: [
        { mediaType: 'image/png', data: new Uint8Array(6).fill(1).toBase64() },
        { mediaType: 'image/png', data: new Uint8Array(6).fill(2).toBase64() },
      ],
    });

    const firstEnd = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await first.request('arm', { point: row.point, times: 1 });

    void first.request('sendMessage', {
      thread: 'conversation',
      text: 'Bed 4.',
      images: [{ mediaType: 'image/png', data: new Uint8Array(6).fill(3).toBase64() }],
    });

    await first.waitForArrival(row.point);
    await first.kill();

    const second = ctx.nixie.harness.start();

    await second.ready;

    await second.request('addLoopReplies', { replies: [ctx.replies.second] });

    await ctx.nixie.advanceUntilRecord(
      10_000,
      6,
      (record) =>
        record.kind === 'model.turn_ended' &&
        record.thread === 'conversation' &&
        record.sequence > firstEnd.sequence,
    );

    const read = await second.request('readLoopInputs', null);

    const sent = ctx.inputsSchema.parse(read);

    await second.kill();

    const exit = await second.waitForExit();

    const records = exit.records.filter(
      (record) => record.thread === 'conversation' && record.sequence > firstEnd.sequence,
    );

    const [started] = records
      .filter((record) => record.kind === 'model.request_started')
      .map((record) => modelRequestStartedCodec.decode(record.payload));

    const firstSent = sent.at(0);
    const storedInput = firstSent === undefined ? null : ctx.toStoredInput(firstSent);
    const sentHash = createHash('sha256').update(serializeInput(storedInput)).digest('hex');

    expect({
      sources: records
        .filter((record) => record.kind === 'model.input_added')
        .map((record) => record.payload['source']),
      requests: sent.length,
      isStoredHash: sentHash === started?.inputHash,
    }).toStrictEqual({
      sources: ['inbox', 'images', 'notice'],
      requests: 1,
      isStoredHash: true,
    });
  },
);
