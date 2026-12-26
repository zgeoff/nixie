import { buildControl } from '@heynixie/computer/test-utils';
import type { FakeDesktop, FakePage } from '@heynixie/computer/test-utils';
import invariant from 'tiny-invariant';

type FieldRole = NonNullable<FakePage['fields']>[number]['role'];

interface AccountSite {
  // The password of each account, by its username.
  readonly passwords: Map<string, string>;
}

const ORIGIN = 'https://library.example';

// It shows the same forms, and takes nothing.
const SECOND_ORIGIN = 'https://login.library.example';

// A sign-up form that takes no account, and stays where it is.
const STAYING = '/join-full';

// What each form of the site takes, from E1 on. The control after its last field submits it.
const FORMS: Readonly<Record<string, readonly FieldRole[]>> = {
  '/sign-in': ['username', 'password'],
  '/join': ['username', 'new-password'],
  [STAYING]: ['username', 'new-password'],
  '/change': ['password', 'new-password', 'new-password'],
};

const ACCOUNT = `${ORIGIN}/account`;

// Puts a site at https://library.example into the desktop's web. It signs in to an account, makes one
// and changes a password, and its page after that repeats the password in plain text. A form with a
// wrong password stays where it is.
export function createAccountSite(desktop: FakeDesktop): AccountSite {
  const passwords = new Map<string, string>();

  for (const origin of [ORIGIN, SECOND_ORIGIN]) {
    for (const [path, roles] of Object.entries(FORMS)) {
      desktop.web.set(`${origin}${path}`, buildForm(origin, path, roles));
    }
  }

  desktop.reply = async (ask) => {
    if (ask.kind === 'read-landing') {
      const address = desktop.readPage(ask.tab).address;
      const hasMoved = address === ACCOUNT;

      return {
        kind: 'landing',
        origin: ORIGIN,
        address,
        hasMoved,
        hasPasswordField: !hasMoved,
        hasCardField: false,
        bankCheck: 'none',
      };
    }

    if (ask.kind !== 'type-secrets') {
      return null;
    }

    const answer = await desktop.question({
      kind: 'open-fill',
      ask: 1,
      origin: ORIGIN,
      controls: ask.fields.map((control) => ({ control, origin: ORIGIN, depth: 0 })),
    });

    if (answer.kind !== 'open-fill' || answer.values === null) {
      return {
        kind: 'typed-secrets',
        hasFilled: false,
        stoppedAt: { kind: 'changed' },
        text: null,
      };
    }

    const tab = desktop.tabs.get(ask.tab);

    invariant(tab, 'the fill names an open tab');

    const path = new URL(tab.address).pathname;

    const roles = FORMS[path] ?? [];

    const typed = new Map([...ask.values, ...answer.values].map((one) => [one.control, one.value]));

    const readTyped = (role: FieldRole): readonly string[] =>
      roles.flatMap((one, index) =>
        one === role ? [typed.get(`E${String(index + 1)}`) ?? ''] : [],
      );

    const [current] = readTyped('password');
    const made = readTyped('new-password');
    const accounts = [...passwords.keys()];

    // A form with no username is of the account with that password.
    const [username = accounts.find((one) => passwords.get(one) === current) ?? ''] =
      readTyped('username');

    // A form with no current password makes the account.
    const isRight = current === undefined || passwords.get(username) === current;

    if (path !== STAYING && isRight && new Set(made).size <= 1) {
      const password = made[0] ?? current ?? '';

      passwords.set(username, password);
      desktop.web.set(ACCOUNT, { text: `Your account\n\nYour password is ${password}.` });

      tab.address = ACCOUNT;
      tab.page += 1;
    }

    const text = desktop.readPage(ask.tab).text;

    return { kind: 'typed-secrets', hasFilled: true, stoppedAt: null, text };
  };

  return { passwords };
}

function buildForm(origin: string, path: string, roles: readonly FieldRole[]): FakePage {
  const frame = `${origin}${path}`;

  return {
    controls: [
      ...roles.map((role, index) =>
        buildControl({
          control: `E${String(index + 1)}`,
          role: 'textbox',
          name: role ?? '',
          frame,
          takesPassword: role !== 'username',
        }),
      ),
      buildControl({ control: `E${String(roles.length + 1)}`, name: 'Send', frame }),
    ],
    fields: roles.map((role, index) => ({
      control: `E${String(index + 1)}`,
      role,
      origin,
      depth: 0,
      postsTo: origin,
      form: -1,
      skipped: null,
    })),
  };
}
