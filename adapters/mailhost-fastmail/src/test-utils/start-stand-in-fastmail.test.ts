import { expect, onTestFinished, test } from 'bun:test';
import { startStandInFastmail } from './start-stand-in-fastmail.ts';

test('it names its places to whoever holds the token, and refuses anyone else', async () => {
  const fastmail = startStandInFastmail();

  onTestFinished(() => fastmail.stop());

  const ask = async (token: string) => {
    const reply = await fetch(`${fastmail.origin}/jmap/session`, {
      headers: { authorization: `Bearer ${token}` },
    });

    return reply.status;
  };

  const right = await ask(fastmail.token);
  const wrong = await ask('a-wrong-token');

  expect([right, wrong]).toStrictEqual([200, 401]);
});
