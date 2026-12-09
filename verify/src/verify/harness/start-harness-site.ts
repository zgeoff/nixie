import { vaultSignIn } from './run-vault-sign-in';
import { vaultSignUp } from './run-vault-sign-up';

// The pages that the assistant's browser opens, on a loopback server of a free port
export function startHarnessSite(): ReturnType<typeof Bun.serve> {
  const loads = { count: 0 };
  const taken = { password: '' };

  return Bun.serve({
    port: 0,
    routes: {
      '/': () => {
        loads.count += 1;

        return new Response(
          `<h1>Hello from the page</h1><p>Plain page for the browser. Load ${String(loads.count)}</p>`,
          { headers: { 'content-type': 'text/html' } },
        );
      },
      '/login': {
        GET: () =>
          new Response(
            '<h1>Library sign-in</h1><form method="post" action="/login"><label>Email address <input name="email" type="email"></label><label>Password <input name="password" type="password"></label><button type="submit">Sign in</button></form>',
            { headers: { 'content-type': 'text/html' } },
          ),
        POST: async (request) => {
          const body = await request.text();

          const form = new URLSearchParams(body);

          const isRight =
            form.get('email') === vaultSignIn.username &&
            form.get('password') === vaultSignIn.password;

          return isRight
            ? new Response(null, { status: 303, headers: { location: '/account' } })
            : new Response('<h1>Sign-in failed</h1>', {
                status: 401,
                headers: { 'content-type': 'text/html' },
              });
        },
      },
      '/account': () =>
        new Response(
          `<h1>Your account</h1><p>Signed in. Your password is ${vaultSignIn.password}.</p>`,
          { headers: { 'content-type': 'text/html' } },
        ),
      '/join': {
        GET: () =>
          new Response(
            '<h1>Garden forum sign-up</h1><form method="post" action="/join"><label>Email address <input name="email" type="email"></label><label>Password <input name="password" type="password" autocomplete="new-password"></label><label>Repeat the password <input name="again" type="password" autocomplete="new-password"></label><button type="submit">Join</button></form>',
            { headers: { 'content-type': 'text/html' } },
          ),
        POST: async (request) => {
          const body = await request.text();

          const form = new URLSearchParams(body);

          const password = form.get('password') ?? '';

          const isRight =
            form.get('email') === vaultSignUp.username &&
            password !== '' &&
            password === form.get('again');

          if (!isRight) {
            return new Response('<h1>Sign-up failed</h1>', {
              status: 400,
              headers: { 'content-type': 'text/html' },
            });
          }

          taken.password = password;

          return new Response(null, { status: 303, headers: { location: '/welcome' } });
        },
      },
      '/welcome': () =>
        new Response(
          `<h1>Welcome to the garden forum</h1><p>Your account is ready. Your password is ${taken.password}.</p>`,
          { headers: { 'content-type': 'text/html' } },
        ),
      '/next': new Response('<h1>The next page</h1><p>Second page for the browser.</p>', {
        headers: { 'content-type': 'text/html' },
      }),
    },
  });
}
