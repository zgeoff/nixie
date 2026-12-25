import { expect, onTestFinished, test } from 'bun:test';
import { createStandInService } from './create-stand-in-service.ts';
import { serveStandInService } from './serve-stand-in-service.ts';

test('it answers a call as the stand-in does, and only one with a key', async () => {
  const standIn = createStandInService();
  const served = serveStandInService(standIn);

  onTestFinished(served.stop);

  standIn.addSession({ sessionID: 'shed' });

  const stop = async (headers: Record<string, string>) => {
    const response = await fetch(new URL('stop', served.url), {
      method: 'POST',
      headers,
      body: '{"sessionID":"shed"}',
    });

    const text = await response.text();

    return { status: response.status, text };
  };

  const refused = await stop({});
  const stopped = await stop({ authorization: 'Bearer pear-pear-pear' });

  expect({ refused, stopped }).toStrictEqual({
    refused: { status: 401, text: '' },
    stopped: { status: 200, text: '{"kind":"ok","value":null}' },
  });
});
