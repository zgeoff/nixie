import { expect, test } from 'bun:test';
import { pickMicrophoneAccess } from './pick-microphone-access.ts';

test.each([
  ['granted', 'on'],
  ['denied', 'blocked'],
  ['prompt', 'not-asked'],
  [null, 'unknown'],
] as const)('it reads a %p permission as %s', (state, expected) => {
  expect(pickMicrophoneAccess('checking', { kind: 'permission-read', state })).toBe(expected);
});

test('it is unavailable for a page with no media devices', () => {
  expect(pickMicrophoneAccess('checking', { kind: 'no-devices' })).toBe('unavailable');
});

test.each([
  ['unknown', 'asking'],
  ['refused', 'asking'],
  ['not-asked', 'asking'],
  ['blocked', 'asking'],
  ['failed', 'asking'],
  ['checking', 'checking'],
  ['asking', 'asking'],
  ['on', 'on'],
  ['unavailable', 'unavailable'],
] as const)('it takes a request that finds it %s to %s', (access, expected) => {
  expect(pickMicrophoneAccess(access, { kind: 'requested' })).toBe(expected);
});

test('it turns on once the request is granted', () => {
  expect(pickMicrophoneAccess('asking', { kind: 'granted' })).toBe('on');
});

test.each([
  ['denied', 'blocked'],
  ['prompt', 'not-asked'],
  ['granted', 'on'],
  [null, 'refused'],
] as const)('it reads a refusal with a %p permission as %s', (state, expected) => {
  expect(pickMicrophoneAccess('asking', { kind: 'refused', state })).toBe(expected);
});

test('it fails when the microphone does not start', () => {
  expect(pickMicrophoneAccess('asking', { kind: 'not-started' })).toBe('failed');
});

test.each([
  ['blocked', 'granted', 'on'],
  ['on', 'denied', 'blocked'],
  ['asking', 'denied', 'blocked'],
  ['on', 'prompt', 'not-asked'],
] as const)(
  'it goes from %s, at a change to %s in the site settings, to %s',
  (access, state, expected) => {
    expect(pickMicrophoneAccess(access, { kind: 'permission-changed', state })).toBe(expected);
  },
);

test.each([
  { kind: 'granted' },
  { kind: 'refused', state: null },
  { kind: 'not-started' },
] as const)(
  'it keeps a change in the site settings over a later answer of $kind to the request before it',
  (event) => {
    const changed = pickMicrophoneAccess('asking', { kind: 'permission-changed', state: 'denied' });

    expect(pickMicrophoneAccess(changed, event)).toBe('blocked');
  },
);
