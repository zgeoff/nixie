// Fastmail's JMAP session resource, which names the API, upload and download URLs of the account.
export const fastmailAPI = {
  label: 'Fastmail',
  sessionURL: 'https://api.fastmail.com/jmap/session',

  // the origins that the session's URLs lie on: the API and upload URLs, then the download URL
  origins: ['https://api.fastmail.com', 'https://www.fastmailusercontent.com'],
} as const;
