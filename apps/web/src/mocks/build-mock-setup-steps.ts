const consoleURL = 'https://console.cloud.google.com';

interface MockSetupStep {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly links: readonly { readonly label: string; readonly url: string }[];
  readonly input?: 'oauth_client';
}

const steps: readonly MockSetupStep[] = [
  {
    id: 'project',
    title: 'Create a Google Cloud project',
    body: 'Create one project for this nixie alone. A revocation reaches every client of a project, so one deployment’s revocation would end another deployment’s grant.',
    links: [{ label: 'Create a project', url: `${consoleURL}/projectcreate` }],
  },
  {
    id: 'apis',
    title: 'Turn on the APIs',
    body: 'Enable the Gmail, Google Calendar and Google Drive APIs.',
    links: [
      { label: 'Gmail API', url: `${consoleURL}/apis/library/gmail.googleapis.com` },
      {
        label: 'Google Calendar API',
        url: `${consoleURL}/apis/library/calendar-json.googleapis.com`,
      },
      { label: 'Google Drive API', url: `${consoleURL}/apis/library/drive.googleapis.com` },
    ],
  },
  {
    id: 'branding',
    title: 'Fill in the branding',
    body: 'Give an app name, your email, and a home page and a privacy policy URL on a domain you control. Publishing needs both URLs.',
    links: [{ label: 'Branding', url: `${consoleURL}/auth/branding` }],
  },
  {
    id: 'audience',
    title: 'Set the audience',
    body: 'Set the audience to Personal mode, or publish the app to production with no test users. In testing status, Google ends each consent after 7 days. nixie asks for full Drive access, so connect Google again after you change the audience.',
    links: [{ label: 'Audience', url: `${consoleURL}/auth/audience` }],
  },
  {
    id: 'client',
    title: 'Create a web client',
    body: 'Create a Web application client with {redirectURI} as its only redirect URI and {origin} as its JavaScript origin. Paste the client ID and the secret here.',
    links: [{ label: 'Clients', url: `${consoleURL}/auth/clients` }],
    input: 'oauth_client',
  },
  {
    id: 'consent',
    title: 'Connect an account',
    body: 'Consent on Google’s page. An account that does not own the project sees “Google hasn’t verified this app” first.',
    links: [],
  },
];

// The setup steps as the server fills them: each placeholder takes the page's origin and the
// redirect URI that origin gives.
export function buildMockSetupSteps(origin: string) {
  const redirectURI = `${origin}/connections/google/return`;
  const filled: (Omit<MockSetupStep, 'links'> & { links: MockSetupStep['links'][number][] })[] = [];

  for (const step of steps) {
    filled.push({
      ...step,
      links: [...step.links],
      body: step.body.replaceAll('{redirectURI}', redirectURI).replaceAll('{origin}', origin),
    });
  }

  return filled;
}
