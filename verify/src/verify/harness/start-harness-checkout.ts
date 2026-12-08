import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

interface HarnessCheckout {
  readonly port: number;
  readonly stop: () => Promise<void>;
}

const html = { headers: { 'content-type': 'text/html; charset=utf-8' } };

// A card fill refuses a page that is not HTTPS, so the checkout serves a certificate of its own.
// Every host resolves to loopback in the test build's browser, so the card frame on pay.test is
// cross-origin to the shop's page, as a payment provider's frame is.
export function startHarnessCheckout(): HarnessCheckout {
  const folder = mkdtempSync(join(tmpdir(), 'verify-checkout-'));
  const key = join(folder, 'key.pem');
  const certificate = join(folder, 'cert.pem');

  const generated = Bun.spawnSync(
    [
      'openssl',
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      certificate,
      '-days',
      '1',
      '-subj',
      '/CN=shop.test',
    ],
    { stdout: 'ignore', stderr: 'pipe' },
  );

  if (generated.exitCode !== 0) {
    rmSync(folder, { recursive: true, force: true });

    throw new Error(
      `openssl could not make the checkout certificate: ${generated.stderr.toString()}`,
    );
  }

  const server = Bun.serve({
    port: 0,
    tls: { key: Bun.file(key), cert: Bun.file(certificate) },
    routes: {
      '/checkout': {
        GET: (request) => {
          const port = new URL(request.url).port;

          return new Response(
            `<h1>Font shop checkout</h1><p>Order total: US$8.00</p><iframe title="Card details" src="https://pay.test:${port}/card-frame" width="420" height="160"></iframe><form method="post" action="/checkout"><button type="submit">Pay</button></form>`,
            html,
          );
        },
        POST: () => new Response(null, { status: 303, headers: { location: '/receipt' } }),
      },
      '/card-frame': new Response(
        '<html><body><label>Card number <input name="number" autocomplete="cc-number"></label><label>Expiry <input name="expiry" autocomplete="cc-exp"></label><label>Code <input name="code" autocomplete="cc-csc"></label><input name="trap" autocomplete="cc-number" tabindex="-1" aria-hidden="true" style="opacity:0;position:absolute;width:1px;height:1px"></body></html>',
        html,
      ),
      '/receipt': new Response('<h1>Thank you</h1><p>Your order is on its way.</p>', html),
    },
  });

  return {
    port: server.port ?? 0,
    stop: async () => {
      await server.stop(true);

      rmSync(folder, { recursive: true, force: true });
    },
  };
}
