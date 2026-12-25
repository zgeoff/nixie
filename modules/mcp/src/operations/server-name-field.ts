import { z } from 'zod';

// The one server that an operation is about.
export const serverNameField = z.string().describe('The name of the server, such as garden.');
