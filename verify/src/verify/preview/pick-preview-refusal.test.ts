import { expect, test } from 'bun:test';
import { pickPreviewRefusal } from './pick-preview-refusal';

test('it passes a preview that is ready at its URL', () => {
  const refusal = pickPreviewRefusal(
    {
      status: 'ready',
      url: 'https://pull-7.previews.example',
      failure: null,
    },
    null,
  );

  expect(refusal).toBeNull();
});

test.each([
  { status: 'waiting' as const },
  { status: 'queued' as const },
  { status: 'building' as const },
  { status: 'asleep' as const },
  { status: 'ready' as const },
])('it says to attach again for a $status preview with nothing to serve', (row) => {
  expect(pickPreviewRefusal({ status: row.status, url: null, failure: null }, null)).toStrictEqual({
    reason: `is not ready: it is ${row.status}`,
    hint: expect.stringContaining('run `bun verify attach` again'),
  });
});

test.each([
  {
    name: 'a failed deploy',
    failure: { step: 'build', message: 'the build exited 1' },
    reason: 'failed to deploy: the build exited 1',
    hint: 'Push a fix.',
  },
  {
    name: 'a failed wake',
    failure: { step: 'wake', message: 'the machine did not start' },
    reason: 'did not wake: the machine did not start',
    hint: 'in a few minutes',
  },
])('it tells $name apart, with the reason the service gave', (row) => {
  const refusal = pickPreviewRefusal({ status: 'failed', url: null, failure: row.failure }, null);

  expect(refusal).toStrictEqual({ reason: row.reason, hint: expect.stringContaining(row.hint) });
});

test('it says that an ended preview serves nothing', () => {
  const refusal = pickPreviewRefusal({ status: 'ended', url: null, failure: null }, null);

  expect(refusal).toStrictEqual({
    reason: 'has ended',
    hint: expect.stringContaining('--target local'),
  });
});

test('it says why the try before failed when opening the preview started another', () => {
  const refusal = pickPreviewRefusal(
    { status: 'queued', url: null, failure: null },
    { step: 'build', message: 'the build exited 1' },
  );

  expect(refusal).toStrictEqual({
    reason: 'is not ready: it is queued, and the try before failed: the build exited 1',
    hint: expect.stringContaining('push a fix'),
  });
});
