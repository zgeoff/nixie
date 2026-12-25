import type { TestPages } from './start-test-site.ts';

// A sign-in page and a checkout, with the marks that sites give their fields.
export function buildShopPages(): TestPages {
  return {
    '/sign-in':
      '<title>Sign in</title><form method="post" action="/signed-in"><input aria-label="Email" type="email" name="email"><input aria-label="Password" type="password" name="password"><button>Sign in</button></form>',
    '/signed-in': '<title>Welcome</title><h1>Welcome back</h1>',
    '/checkout': `<title>Checkout</title><p id="total">Total €41.20</p><form method="post" action="/paid">
      <input aria-label="Card number" name="number" autocomplete="cc-number">
      <select aria-label="Month" name="month" autocomplete="cc-exp-month"><option>choose</option><option value="04">April</option></select>
      <input aria-label="Code" name="code" autocomplete="cc-csc">
      <button>Pay</button></form>`,
    '/paid': '<title>Paid</title><h1>Thank you</h1>',
    '/framed': (_request, port) =>
      new Response(
        `<title>Framed</title><p>Total €41.20</p><iframe width="400" height="200" src="https://pay.example:${String(port)}/card"></iframe><form method="post" action="/paid"><button>Pay</button></form>`,
        { headers: { 'Content-Type': 'text/html; charset=utf-8' } },
      ),
    '/card':
      '<input aria-label="Card number" autocomplete="cc-number" oninput="parent.postMessage(1, \'*\')"><input aria-label="Name" autocomplete="cc-name">',
  };
}
