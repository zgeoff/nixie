import { expect, test } from 'bun:test';
import { runRead } from '../../system/act/run-read.ts';
import { buildStubNixie } from '../../system/test-utils/build-stub-nixie.ts';
import { nameMomentSubject } from './name-moment-subject.ts';
import { buildMockMomentRead } from './test-utils/build-mock-moment-read.ts';

test('it names a moment by its title', async () => {
  const stub = buildStubNixie({ 'moments.read': buildMockMomentRead() });

  const name = await nameMomentSubject({ type: 'moments.moment', id: 'moment-1' }, (read, input) =>
    runRead(stub.nixie, read, input),
  );

  expect(name).toBe('the moment “How the garden gets watered”');
});

test('it names no moment that nixie has no record of', async () => {
  const stub = buildStubNixie(
    {},
    {
      'moments.read': { kind: 'refused', actionID: 'action-1', refusal: { kind: 'not-found' } },
    },
  );

  const name = await nameMomentSubject({ type: 'moments.moment', id: 'moment-1' }, (read, input) =>
    runRead(stub.nixie, read, input),
  );

  expect(name).toBeNull();
});
