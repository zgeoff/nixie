export const connectionInput = {
  type: 'string',
  description:
    'The ID of the Google account to use, such as g4h7k2m9qa. Leave it out when only one ' +
    'account is connected, or when an ID you pass already starts with it. When 2 or more are ' +
    'connected and you leave it out, the call fails and lists them.',
} as const;
