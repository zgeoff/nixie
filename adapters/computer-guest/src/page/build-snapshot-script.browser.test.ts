import { expect, test } from 'bun:test';
import { CONTROL_CLOSE, CONTROL_OPEN } from '@heynixie/computer-wire';
import { startTestBrowser } from '../test-utils/start-test-browser.ts';

test('it reads the words, controls and fields inside open shadow roots, where the page shows them', async () => {
  const ctx = await startTestBrowser({
    pages: {
      '/library': `<title>Library</title><h1>Library</h1>
        <site-menu><template shadowrootmode="open"><style>nav { color: teal }</style>
          <nav>Menu <slot></slot></nav><p>Closed on Sunday</p></template><a href="/books">Books</a></site-menu>
        <sign-in><template shadowrootmode="open"><form method="post" action="/signed-in">
          <input aria-label="Email" type="email"><input aria-label="Password" type="password">
          <push-button><template shadowrootmode="open"><button>Go: <slot>on</slot></button></template>Sign in</push-button>
        </form></template><p>Loading</p></sign-in>
        <site-trap aria-hidden="true"><template shadowrootmode="open"><input aria-label="Trap" autocomplete="cc-number"></template></site-trap>
        <form name="host"></form>`,
    },
  });

  const page = await ctx.open('/library');

  expect({
    text: page.text.replaceAll(/\s+/gu, ' ').trim(),
    controls: page.controls.map((control) => [control.role, control.name, control.form]),
    fields: page.fields.map((field) => [field.control, field.role, field.form]),
  }).toStrictEqual({
    text: `Library Menu Books${CONTROL_OPEN}E1${CONTROL_CLOSE} Closed on Sunday ${CONTROL_OPEN}E2${CONTROL_CLOSE}${CONTROL_OPEN}E3${CONTROL_CLOSE} Go: Sign in${CONTROL_OPEN}E4${CONTROL_CLOSE} ${CONTROL_OPEN}E5${CONTROL_CLOSE}`,
    controls: [
      ['link', 'Books', -1],
      ['textbox', 'Email', 0],
      ['textbox', 'Password', 0],
      ['button', 'Go: Sign in', -1],
      ['textbox', 'Trap', -1],
    ],
    fields: [
      ['E2', 'username', 0],
      ['E3', 'password', 0],
      ['E5', null, -1],
    ],
  });
});
