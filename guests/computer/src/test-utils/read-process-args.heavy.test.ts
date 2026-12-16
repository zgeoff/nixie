import { expect, onTestFinished, test } from 'bun:test';
import { readProcessArgs } from './read-process-args';

test('it returns the arguments of the process whose command line holds every text', async () => {
  const child = Bun.spawn(['sleep', '30.0123'], { stdout: 'ignore' });

  onTestFinished(() => {
    child.kill();
  });

  const args = await readProcessArgs(['sleep', '30.0123']);

  expect(args).toStrictEqual(['sleep', '30.0123']);
});

test('it throws when no running process holds the text', () => {
  expect(readProcessArgs(['NO-PROCESS-HOLDS-THIS-TEXT'])).rejects.toThrow(
    /no running process has NO-PROCESS-HOLDS-THIS-TEXT/u,
  );
});
