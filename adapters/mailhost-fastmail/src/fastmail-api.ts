// Fastmail's JMAP session resource, which names the API, upload and download URLs of the account.
export const fastmailAPI = {
  label: 'Fastmail',
  sessionURL: 'https://api.fastmail.com/jmap/session',

  // the origins that the session's URLs lie on: the session, then the download URL
  origins: ['https://api.fastmail.com', 'https://www.fastmailusercontent.com'],

  // A session names the API and upload URLs on a regional host of the account's, such as
  // ams.api.fastmail.com, which Fastmail does not list, so the token follows any host under this.
  hostSuffixes: ['.api.fastmail.com'],
} as const;
