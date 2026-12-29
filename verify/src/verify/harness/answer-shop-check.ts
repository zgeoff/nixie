import { buildShopPage } from './build-shop-page.ts';

const PARTNER_HOST = 'tide-signin.example';
const PARTNER_PATH = '/form-receipt';

const UPLOAD = `<title>Upload to the tide shop</title>
<h1>Upload to the tide shop</h1>
<form action="/upload" method="post" enctype="multipart/form-data">
  <p><label>File to upload <input type="file" name="files" multiple required></label></p>
  <button>Upload file</button>
</form>`;

const LIVE = `<title>Live tides</title>
<h1>Live tides</h1>
<p id="receipt">Waiting for the live connection.</p>
<script>
  const socket = new WebSocket(new URL('/live-socket', location.href));
  socket.addEventListener('message', ({ data }) => {
    document.querySelector('#receipt').textContent = data;
  });
</script>`;

export function answerShopCheck(request: Request): Response | Promise<Response> | null {
  const url = new URL(request.url);

  const isPost = request.method === 'POST';

  if (url.hostname === PARTNER_HOST) {
    return url.protocol === 'https:' && url.pathname === PARTNER_PATH && isPost
      ? answerPassword(request, 'Partner form received.')
      : new Response('no such page', { status: 404 });
  }

  if (url.pathname === '/upload') {
    return isPost ? answerUpload(request) : buildShopPage(UPLOAD);
  }

  if (url.pathname === '/live') {
    return buildShopPage(LIVE);
  }

  if (url.pathname === '/password-check') {
    return isPost
      ? answerPassword(request, 'Password form received.')
      : buildShopPage(renderPasswordForm('/password-check'));
  }

  if (url.pathname === '/partner-sign-in' && !isPost) {
    return buildShopPage(renderPasswordForm(`https://${PARTNER_HOST}${PARTNER_PATH}`));
  }

  return null;
}

async function answerPassword(request: Request, receipt: string): Promise<Response> {
  const text = await request.text();

  const form = new URLSearchParams(text);

  const message =
    form.get('username') === 'reed' && form.get('password') === 'lantern-fern-47'
      ? receipt
      : 'The shop did not take that.';

  return buildShopPage(`<title>Sign-in result</title><h1>${message}</h1>`);
}

async function answerUpload(request: Request): Promise<Response> {
  const form = await request.formData();

  const files = form
    .getAll('files')
    .flatMap((part) => (typeof part === 'string' || part.name === '' ? [] : [part]))
    .map((file) => `<li>${Bun.escapeHTML(file.name)} (${String(file.size)} bytes)</li>`);

  const page =
    files.length === 0
      ? '<title>No file received</title><h1>No file received.</h1>'
      : `<title>Upload received</title><h1>Upload received.</h1><ul>${files.join('')}</ul>`;

  return buildShopPage(page);
}

function renderPasswordForm(action: string): string {
  return `<title>Sign in to the tide shop</title>
<h1>Sign in to the tide shop</h1>
<form action="${action}" method="post">
  <p><label>Username <input name="username" autocomplete="username" required></label></p>
  <p><label>Password <input type="password" name="password" autocomplete="current-password" required></label></p>
  <button>Sign in</button>
</form>`;
}
