// The header that marks a request as the verify CLI's. A page on another site can't send it without a
// preflight, which the control program never answers.
export const controlHeaderName = 'x-nixie-verify';

// The address to connect the coding service at, which nothing on the internet answers.
export const CODING_SERVICE_ORIGIN = 'https://coding.example';

// The invented accounts that the stand-in for Google lets nixie use.
export const standInAccounts = [
  { subject: 'google-fern', address: 'fern@example.org' },
  { subject: 'google-moss', address: 'moss@example.org' },
] as const;
