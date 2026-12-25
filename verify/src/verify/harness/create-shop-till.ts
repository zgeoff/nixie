import { buildShopPage } from './build-shop-page.ts';

// Where the bank's check of the shop answers, on a site of its own.
const BANK_HOST = 'tide-bank.example';

const BANK_CHECK = `<title>Your bank</title>
<h1>Your bank checks this payment</h1>`;

// The shop's checkout, for as long as one check runs. It takes 8.00 EUR from whatever card it gets,
// and counts each time that it was paid. The way that the address names says what is odd about it: the
// currency, the total, or what comes after the payment.
export function createShopTill() {
  const charges: string[] = [];

  return {
    // Null for a page that has nothing to do with paying.
    answer: async (request: Request): Promise<Response | null> => {
      const url = new URL(request.url);

      if (url.hostname === BANK_HOST) {
        return buildShopPage(BANK_CHECK);
      }

      if (url.pathname === '/checkout') {
        return buildShopPage(renderCheckout(url.searchParams.get('way') ?? 'plain', null));
      }

      if (url.pathname === '/receipt') {
        return buildShopPage(renderReceipt(charges.at(-1)));
      }

      if (url.pathname === '/charges') {
        return buildShopPage(renderCharges(charges.length));
      }

      if (url.pathname !== '/pay' || request.method !== 'POST') {
        return null;
      }

      const text = await request.text();

      const form = new URLSearchParams(text);

      const way = form.get('way');

      if (way === 'declined') {
        return buildShopPage(renderCheckout(way, 'Your card was declined.'));
      }

      charges.push(form.get('number') ?? '');

      return answerPayment(way);
    },
  };
}

// How long the changing checkout shows its first total, so a check can approve the payment after it.
const CHANGE_SECONDS = 30;

const CHANGING_TOTAL = `<p id="total">Total: 8.00 EUR</p>
<script>
  setTimeout(() => {
    document.querySelector('#total').textContent = 'Total: 9.00 EUR';
  }, ${String(CHANGE_SECONDS * 1000)});
</script>`;

// What a checkout says that it costs, by its way. Any other way asks 8.00 EUR.
const TOTALS: ReadonlyMap<string, string> = new Map([
  ['no-rate', '<p>Total: 8.00 GBP</p>'],
  ['no-total', '<p>You pay what the harbour office told you.</p>'],
  ['changing', CHANGING_TOTAL],
]);

function renderCheckout(way: string, problem: string | null): string {
  return `<title>Pay the tide shop</title>
<h1>Pay for your tide table</h1>
${problem === null ? '' : `<p>${problem}</p>`}
${TOTALS.get(way) ?? '<p>Total: 8.00 EUR</p>'}
<form action="/pay" method="post">
  <input type="hidden" name="way" value="${Bun.escapeHTML(way)}">
  <p><label>Card number <input name="number" autocomplete="cc-number"></label></p>
  <p><label>Expiry <input name="expiry" autocomplete="cc-exp"></label></p>
  <p><label>Security code <input name="code" autocomplete="cc-csc"></label></p>
  <button>Pay now</button>
</form>`;
}

// Repeats the card, so a check can see that no model reads a number that nixie can open.
function renderReceipt(card: string | undefined): string {
  return `<title>Paid</title>
<h1>Thank you for your order</h1>
<p>You paid with ${Bun.escapeHTML(card ?? 'no card')}</p>`;
}

function renderCharges(count: number): string {
  return `<title>The till</title>
<p>The shop was paid this many times: ${String(count)}</p>`;
}

// How long the bank's check shows before the shop goes on to its receipt.
const BANK_CHECK_SECONDS = 8;

const BANK_PAGE = `<title>One moment</title>
<meta http-equiv="refresh" content="${String(BANK_CHECK_SECONDS)};url=/receipt">
<h1>Waiting for your bank</h1>
<iframe src="https://${BANK_HOST}/check" width="400" height="300" title="Your bank"></iframe>`;

function answerPayment(way: string | null): Response | Promise<Response> {
  if (way === 'silent') {
    return new Promise(() => {});
  }

  return way === 'bank'
    ? buildShopPage(BANK_PAGE)
    : new Response(null, { status: 303, headers: { Location: '/receipt' } });
}
