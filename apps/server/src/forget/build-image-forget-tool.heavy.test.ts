import { expect, test } from 'bun:test';
import { startTestAPI } from '@heynixie/api/test-utils';
import { readImageEntry } from '@heynixie/connectors/image';
import {
  buildStubImageProvider,
  readImageID,
  seedCodeRunImage,
  seedOwnerPhoto,
  startTestImages,
} from '@heynixie/connectors/test-utils';
import { buildPolicyCall, readStarterDecisionPoint } from '@heynixie/policy/test-utils';
import { buildImageForgetTool } from './build-image-forget-tool';

async function setupTest() {
  const api = await startTestAPI(undefined, { features: ['images'] });

  const context = api.context;

  const images = await startTestImages({
    log: context.log,
    providers: { main: buildStubImageProvider(), second: buildStubImageProvider() },
  });

  const forget = buildImageForgetTool(context);

  const attempt = (image: string) => ({
    actionID: 'act1',
    arguments: { image },
    attempt: 1,
    tool: forget.tool.name,
    snapshotHash: 'sha256:example',
    actionHash: 'sha256:action',
    deadlineAt: null,
    destinations: [],
    idempotencyKey: 'image-1',
  });

  return { images, forget, attempt, log: context.log };
}

test('it allows the companion to forget a drawing and confirms the same result after a retry', async () => {
  const ctx = await setupTest();
  const drawn = await ctx.images.read('image.draw', { prompt: 'a lime sail on a lake' });

  const image = readImageID(drawn);
  const attempt = ctx.attempt(image);
  const decide = readStarterDecisionPoint(() => ctx.forget.tool.declaration);

  const verdict = await decide(
    buildPolicyCall({ tool: attempt.tool, toolList: [attempt.tool], args: attempt.arguments }),
  );

  expect(verdict.decision).toMatchObject({
    outcome: 'allow',
    rule: { id: 'allow-personal-erasure' },
  });

  const before = await ctx.forget.connector.check?.(attempt);
  const first = await ctx.forget.connector.run(attempt);
  const after = await ctx.forget.connector.check?.(attempt);
  const repeat = await ctx.forget.connector.run(attempt);
  const erased = await readImageEntry(ctx.log, image);

  expect(before).toStrictEqual({ kind: 'not_found' });
  expect(first).toStrictEqual({ kind: 'success', result: { forgotten: image } });
  expect(after).toStrictEqual({ kind: 'found', result: { forgotten: image } });
  expect(repeat).toStrictEqual(first);
  expect(erased.kind).toBe('forgotten');
});

test.each(['photo', 'file'])('it refuses an imported %s at execution', async (source) => {
  const ctx = await setupTest();
  const photo = await seedOwnerPhoto(ctx.log, { thread: 'conversation', width: 64, height: 48 });

  const file = await seedCodeRunImage(ctx.log, {
    thread: 'conversation',
    width: 64,
    height: 48,
    format: 'png',
  });

  const input =
    source === 'photo' ? { photo: { eventID: String(photo), number: 1 } } : { file: file.file };

  const imported = await ctx.images.read('image.import', input);

  const image = readImageID(imported);

  const result = await ctx.forget.connector.run(ctx.attempt(image));
  const kept = await readImageEntry(ctx.log, image);

  expect(result.kind).toBe('refused');
  expect(kept.kind).toBe('ok');
});
