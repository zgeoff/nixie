import { expect, test } from 'bun:test';
import { startStubPreviewService } from './start-stub-preview-service';

test('it answers a procedure with its reply and records the call', async () => {
  const stub = startStubPreviewService({ get: { output: { previewID: 'pv_k3f9x2' } } });

  const response = await fetch(`${stub.url}/rpc/previews/get`, {
    method: 'POST',
    headers: { authorization: 'Bearer invented-token' },
    body: JSON.stringify({ json: { previewID: 'pv_k3f9x2' } }),
  });

  const body = await response.json();

  expect({ body, calls: stub.calls }).toStrictEqual({
    body: { json: { previewID: 'pv_k3f9x2' }, meta: [] },
    calls: [
      { procedure: 'get', token: 'Bearer invented-token', input: { previewID: 'pv_k3f9x2' } },
    ],
  });
});

test('it answers 404 to a procedure it has no reply for', async () => {
  const stub = startStubPreviewService({});

  const response = await fetch(`${stub.url}/rpc/previews/end`, {
    method: 'POST',
    body: JSON.stringify({ json: {} }),
  });

  expect(response.status).toBe(404);
});
