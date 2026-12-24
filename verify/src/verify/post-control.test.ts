import { expect, test } from 'bun:test';
import { controlRoutes } from './harness/control-routes.ts';
import { postControl } from './post-control.ts';

test('it returns what the route answered', async () => {
  const listed = await postControl(
    {
      request: () =>
        Promise.resolve({
          status: 200,
          headers: {},
          body: '',
          json: { devices: [{ name: 'fern' }] },
        }),
    },
    controlRoutes.devices,
    {},
  );

  expect(listed).toStrictEqual({ devices: [{ name: 'fern' }] });
});

test('it fails with the reason that the route gives', async () => {
  const asked = postControl(
    {
      request: () =>
        Promise.resolve({
          status: 500,
          headers: {},
          body: '',
          json: { error: 'the real model answers nixie' },
        }),
    },
    controlRoutes.devices,
    {},
  );

  await expect(asked).rejects.toMatchObject({
    code: 'check-failed',
    message: 'the real model answers nixie',
  });
});

test('it keeps the address out of the error when nothing answers', async () => {
  const asked = postControl(
    {
      request: () => Promise.reject(new Error('POST https://fern.example/control/devices failed')),
    },
    controlRoutes.devices,
    {},
  );

  await expect(asked).rejects.toMatchObject({
    code: 'environment',
    message: "nixie's checks got no answer from /control/devices",
  });
});
