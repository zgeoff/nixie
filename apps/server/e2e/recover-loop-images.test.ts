import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import type { LogRecord } from '@heynixie/log/records';
import { inputAddedFieldsSchema, modelRequestStartedCodec, serializeInput } from '@heynixie/models';
import { startE2ENixie } from '@heynixie/server/test-utils';
import type { InputMessage } from '@heynixie/wire/loop';
import { modelInputSchema } from '@heynixie/wire/loop';
import { ignoreRejection } from '@zgeoff/std';
import { z } from 'zod';

async function setupTest() {
  const options = { isLoopGuestScripted: true, loopImages: { count: 2, bytes: 1_000_000 } };

  // the same turns with no kill, whose input the recovered one must equal
  const nixie = await startE2ENixie(options);
  const control = await startE2ENixie(options);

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
    modelInputSchema.parse(
      JSON.parse(JSON.stringify(input), (_key, value: unknown) => {
        const image = frameImageSchema.safeParse(value);
        const bytes = image.success ? Uint8Array.fromBase64(image.data.data) : null;

        return image.success && bytes !== null
          ? {
              type: 'image',
              mediaType: image.data.mediaType,
              sha256: createHash('sha256').update(bytes).digest('hex'),
              bytes: bytes.length,
            }
          : value;
      }),
    );

  const markerPattern = /<dropped-image id="[0-9a-f]{12}" n="\d+"\/>/gu;

  // each image marker in the text of the messages, in order
  const collectMarkers = (messages: readonly InputMessage[]) =>
    messages
      .flatMap((message) => message.content)
      .flatMap((block) => (block.type === 'text' ? [block.text] : []))
      .join('\n')
      .match(markerPattern) ?? [];

  // the markers that the inbox input records hold, which a host stores before each image
  const collectStoredMarkers = (records: readonly LogRecord[]) =>
    collectMarkers(
      records
        .filter(
          (record) =>
            record.kind === 'model.input_added' &&
            record.payload['source'] === 'inbox' &&
            record.erasable.status === 'readable',
        )
        .flatMap((record) =>
          record.erasable.status === 'readable'
            ? inputAddedFieldsSchema.parse(record.erasable.fields).messages
            : [],
        ),
    );

  // the markers of an input as the step stores it
  const collectSentMarkers = (input: unknown) =>
    collectMarkers(
      modelInputSchema
        .parse(input)
        .messages.flatMap((message) => (message.role === 'assistant' ? [] : [message])),
    );

  // the random IDs a run mints: the transcript's cache key, and each block ID
  const randomIDs = [
    [/"cacheKey":"[^"]+"/gu, '"cacheKey":"cache"'],
    [/\b[0-9a-f]{12}\b/gu, 'block'],
  ] as const;

  // the input as JSON, with a fixed word in place of each random ID
  const maskIDs = (input: unknown) =>
    randomIDs.reduce(
      (text, [pattern, mask]) => text.replaceAll(pattern, mask),
      JSON.stringify(input),
    );

  return {
    nixie,
    control,
    maskIDs,
    collectStoredMarkers,
    collectSentMarkers,
    inputsSchema: z.array(inputSchema),
    toStoredInput,
    replies: { first: buildAnswer('Bed 3 holds kale.'), second: buildAnswer('Bed 4 holds leeks.') },
    messages: {
      first: {
        thread: 'conversation',
        text: 'Bed 3.',
        images: [
          { mediaType: 'image/png', data: new Uint8Array(6).fill(1).toBase64() },
          { mediaType: 'image/png', data: new Uint8Array(6).fill(2).toBase64() },
        ],
      },
      second: {
        thread: 'conversation',
        text: 'Bed 4.',
        images: [{ mediaType: 'image/png', data: new Uint8Array(6).fill(3).toBase64() }],
      },
    },
  };
}

// The second turn's image puts the input past the 2-image limit, so the step leaves the first turn's
// 2 images out. Each run mints its own IDs, so the input matches the other run's with them masked,
// and its markers match the killed host's stored markers unmasked.
test.each([
  { row: 'I1, before the images record', point: 'loop.images.before' },
  { row: 'I2, the images record and its notice stored', point: 'loop.images.stored' },
] as const)(
  'it stores one images record and one notice, and sends the input its stored hash names, which equals the input of a run with no kill, after a host kill at $row',
  async (row) => {
    const ctx = await setupTest();

    const first = ctx.nixie.harness.start();

    await first.ready;

    // Both hosts must finish their startup writes before the log assigns the first message ID.
    await ctx.nixie.waitForQueueCheck();
    await first.request('addLoopReplies', { replies: [ctx.replies.first] });

    ignoreRejection(
      first.request('sendMessage', ctx.messages.first),
      'a failed send never starts the turn that the test waits for',
    );

    const firstEnd = await ctx.nixie.waitForRecord(
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    await first.request('arm', { point: row.point, times: 1 });

    ignoreRejection(
      first.request('sendMessage', ctx.messages.second),
      'the test kills nixie, which can end the request with no answer',
    );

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

    const unkilled = ctx.control.harness.start();

    await unkilled.ready;

    await ctx.control.waitForQueueCheck();
    await unkilled.request('addLoopReplies', { replies: [ctx.replies.first, ctx.replies.second] });

    ignoreRejection(
      unkilled.request('sendMessage', ctx.messages.first),
      'a failed send never starts the turn that the test waits for',
    );

    const controlFirstEnd = await ctx.control.waitForRecord(
      (record) => record.kind === 'model.turn_ended' && record.thread === 'conversation',
    );

    ignoreRejection(
      unkilled.request('sendMessage', ctx.messages.second),
      'a failed send never starts the turn that the test waits for',
    );

    // Keep the control clock at the send time until the step has built its input.
    await ctx.control.waitForRecord(
      (record) =>
        record.kind === 'model.turn_ended' &&
        record.thread === 'conversation' &&
        record.sequence > controlFirstEnd.sequence,
    );

    const controlRead = await unkilled.request('readLoopInputs', null);

    const controlSent = ctx.inputsSchema.parse(controlRead);

    await unkilled.kill();

    const records = exit.records.filter(
      (record) => record.thread === 'conversation' && record.sequence > firstEnd.sequence,
    );

    const [started] = records
      .filter((record) => record.kind === 'model.request_started')
      .map((record) => modelRequestStartedCodec.decode(record.payload));

    const firstSent = sent.at(0);
    const storedInput = firstSent === undefined ? null : ctx.toStoredInput(firstSent);
    const sentHash = createHash('sha256').update(serializeInput(storedInput)).digest('hex');

    // the inbox input records, each stored before the kill
    const storedMarkers = ctx.collectStoredMarkers(
      exit.records.filter((record) => record.thread === 'conversation'),
    );

    expect({
      sources: records
        .filter((record) => record.kind === 'model.input_added')
        .map((record) => record.payload['source']),
      requests: sent.length,
      isStoredHash: sentHash === started?.inputHash,
      stored: storedMarkers.length,
      markers: ctx.collectSentMarkers(storedInput),
      input: ctx.maskIDs(firstSent),
    }).toStrictEqual({
      sources: ['inbox', 'images', 'notice'],
      requests: 1,
      isStoredHash: true,
      stored: 3,
      markers: storedMarkers,
      input: ctx.maskIDs(controlSent.at(-1)),
    });
  },
);
