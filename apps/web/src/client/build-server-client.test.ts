import { expect, test } from 'bun:test';
import { webOrigin } from '../test-utils/mocks/web-origin';
import { sendTestRequest } from '../test-utils/send-test-request';
import { buildServerClient } from './build-server-client';

test('it sends each call through the fetch it is given, with the session it reads', async () => {
  const sent: { url: string; authorization: string | null }[] = [];

  const client = buildServerClient(
    webOrigin,
    (url, init) => {
      sent.push({ url, authorization: new Headers(init.headers).get('authorization') });

      return sendTestRequest(url, init);
    },
    () => 's3ss10n-t0ken',
  );

  await client.sessions.list().catch(() => null);

  expect(sent).toStrictEqual([
    { url: `${webOrigin}/rpc/sessions/list`, authorization: 'Bearer s3ss10n-t0ken' },
  ]);
});
