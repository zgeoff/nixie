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
    name: 'a preview with a deploy still going',
    failure: { kind: 'refused', code: 'busy', message: 'A deploy is queued or running.' },
    message: 'the preview service refused: A deploy is queued or running.',
    hint: 'Run the same command again in a few minutes.',
  },
  {
    name: 'a service that did not answer, with none of its words',
    failure: { kind: 'unavailable', message: 'Unable to connect to http://previews.example/rpc' },
    message: 'the preview service did not answer',
    hint: 'Check that STICKYBEAK_URL names the preview service',
  },
  {
    name: 'a token the service does not accept',
    failure: { kind: 'refused', code: 'UNAUTHORIZED', message: 'The token is not valid.' },
    message: 'the preview service refused: The token is not valid.',
    hint: 'Set STICKYBEAK_TOKEN to a token the preview service accepts',
  },
  {
    name: 'a preview that has ended',
    failure: { kind: 'refused', code: 'preview-ended', message: 'The preview has ended.' },
    message: 'the preview service refused: The preview has ended.',
    hint: 'bun verify use --target local',
  },
  {
    name: 'a recipe without the service that the command names',
    failure: { kind: 'refused', code: 'service-not-found', message: 'No such service.' },
    message: 'the preview service refused: No such service.',
    hint: 'Add the service to preview/compose.yaml',
  },
  {
    name: 'a command that was cut off and may still run',
    failure: { kind: 'refused', code: 'run-interrupted', message: 'The connection dropped.' },
    message: 'the preview service refused: The connection dropped.',
    hint: 'Check what it changed before you run it again.',
  },
  {
    name: 'another refusal',
    failure: { kind: 'refused', code: 'not-running', message: 'The service is not running.' },
    message: 'the preview service refused: The service is not running.',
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
