import { buildShopPage } from './build-shop-page.ts';

const FORMS: Readonly<Record<string, string>> = {
  '/sign-in': `<title>Sign in</title>
<h1>Sign in</h1>
<form action="/sign-in" method="post">
  <p><label>Username <input name="username" autocomplete="username"></label></p>
  <p><label>Password <input type="password" name="password" autocomplete="current-password"></label></p>
  <button>Sign in</button>
</form>`,
  '/join': `<title>Open an account</title>
<h1>Open an account</h1>
<form action="/join" method="post">
  <p><label>Username <input name="username" autocomplete="username"></label></p>
  <p><label>New password <input type="password" name="made" autocomplete="new-password"></label></p>
  <button>Join</button>
</form>`,
  '/password': `<title>Change your password</title>
<h1>Change your password</h1>
<form action="/password" method="post">
  <p><label>Old password <input type="password" name="password" autocomplete="current-password"></label></p>
  <p><label>New password <input type="password" name="made" autocomplete="new-password"></label></p>
  <button>Change it</button>
</form>`,
};

// The accounts of the shop, for as long as one check runs: a form to sign in, one to join and one to
// change a password. The first account is marlow, with the password low-tide-at-dawn.
export function createShopAccounts() {
  const passwords = new Map([['marlow', 'low-tide-at-dawn']]);

  return {
    // Null for a page that has nothing to do with accounts.
    answer: async (request: Request): Promise<Response | null> => {
      const url = new URL(request.url);

      const form = FORMS[url.pathname];
      const shown = url.searchParams.get('name') ?? '';

      if (url.pathname === '/account') {
        return buildShopPage(renderAccount(shown));
      }

      if (url.pathname === '/reminder') {
        const password = passwords.get(shown);

        return buildShopPage(renderReminder(password));
      }

      if (form === undefined) {
        return null;
      }

      if (request.method !== 'POST') {
        return buildShopPage(form);
      }

      const text = await request.text();

      const name = updateAccount(passwords, new URLSearchParams(text));

      return name === null
        ? buildShopPage(`<p>The shop did not take that.</p>${form}`)
        : new Response(null, {
            status: 303,
            headers: { Location: `/account?name=${encodeURIComponent(name)}` },
          });
    },
  };
}

function renderAccount(name: string): string {
  return `<title>Your account</title>
<h1>Welcome, ${Bun.escapeHTML(name)}</h1>`;
}

// Repeats the password, so a check can see that no model reads one that nixie can open.
function renderReminder(password: string | undefined): string {
  return `<title>Your password</title>
<p>Your password is ${Bun.escapeHTML(password ?? 'unknown')}</p>`;
}

// Returns whose account the form is for, or null when the shop refuses it. A form that names no
// username is for the account with its old password.
function updateAccount(passwords: Map<string, string>, form: URLSearchParams): string | null {
  const old = form.get('password');

  const named =
    form.get('username') ?? [...passwords.keys()].find((name) => passwords.get(name) === old);

  if (named === undefined || named === '') {
    return null;
  }

  const isRight = old === null ? !passwords.has(named) : passwords.get(named) === old;

  if (!isRight) {
    return null;
  }

  passwords.set(named, form.get('made') ?? old ?? '');

  return named;
}
