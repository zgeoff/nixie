import { z } from 'zod';

export const connectionInput = z
  .string()
  .describe(
    'The ID of the Google account to use, such as g4h7k2m9qa. Leave it out when you ' +
      'can use only one account, or when an ID you pass already starts with it. Use ' +
      'connection.list if available. If the choice is ambiguous, the call fails and lists the accounts.',
  );
