// Fastmail's JMAP session resource, which names the API, upload and download URLs of the account.
export const fastmailAPI = {
  label: 'Fastmail',
  sessionURL: 'https://api.fastmail.com/jmap/session',

  // The origins that the session's URLs lie on: the session, then the download URL. A session names
  // the download URL on a regional host, such as ams-www.fastmailusercontent.com, so a deployment
  // whose account lives in another region needs its download origin added here.
  origins: [
    'https://api.fastmail.com',
    'https://www.fastmailusercontent.com',
    'https://ams-www.fastmailusercontent.com',
  ],

  // A session names the API and upload URLs on a regional host of the account's, such as
  // ams.api.fastmail.com, which Fastmail does not list, so the token follows any host under this.
  hostSuffixes: ['.api.fastmail.com'],
} as const;
