import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { makeWebFetch } from './make-web-fetch';

test.each(['/voice/audio.js', '/voice/create-interrupt-detector.js'])(
  'it serves %s to the browser as a worklet module',
  async (path) => {
    const webFetch = makeWebFetch({
      apiURL: 'https://api.example.test',
      clientDir: join(import.meta.dir, '../../public'),
      startFetch: () => new Response('missing', { status: 404 }),
    });

    const response = await webFetch(new Request(`https://app.example.test${path}`));

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('javascript');
    expect(response.headers.get('cache-control')).toBe('no-cache');
  },
);
