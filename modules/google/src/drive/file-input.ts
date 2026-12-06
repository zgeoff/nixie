import { z } from 'zod';

export const fileInput = z
  .string()
  .describe(
    'The ID of the file, as drive.search shows it, such as g4h7k2m9qa.1aB2cD3eF4gH5iJ6kL7mN8.',
  );
