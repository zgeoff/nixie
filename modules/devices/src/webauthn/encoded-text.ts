import { z } from 'zod';

// Bytes in base64url, as a browser encodes each part of its answer. A real one is far shorter.
export const encodedText = z.string().max(100_000);
