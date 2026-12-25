import { expect, test } from 'bun:test';
import { pickServiceRefusal } from './pick-service-refusal';

test.each([
  {
    name: 'a machine host with no room to wake the preview',
    failure: { kind: 'refused', code: 'machine-no-room', message: 'No room.' },
    message: 'the preview service refused: No room.',
    hint: 'The preview itself is fine.',
  },
  {
    name: 'a service that did not answer, with none of its words',
    failure: { kind: 'unavailable', message: 'Unable to connect to http://previews.example/rpc' },
    message: 'the preview service did not answer',
    hint: 'Check that STICKYBEAK_URL names the preview service',
  },
  {
    name: 'another refusal',
    failure: { kind: 'refused', code: 'preview-ended', message: 'The preview has ended.' },
    message: 'the preview service refused: The preview has ended.',
    hint: 'attach --restart',
  },
  {
    name: 'a fault of the command, with no address',
    failure: { kind: 'bug', message: 'Unauthorized at http://previews.example/rpc' },
    message: "the preview service's command failed: Unauthorized at <address>",
    hint: 'STICKYBEAK_TOKEN',
  },
])('it says what went wrong for $name', (row) => {
  expect(pickServiceRefusal(row.failure, 'http://previews.example')).toStrictEqual({
    message: row.message,
    hint: expect.stringContaining(row.hint),
  });
});
