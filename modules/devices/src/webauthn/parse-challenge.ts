import { z } from 'zod';

const answered = z.object({ response: z.object({ clientDataJSON: z.string() }) });
const clientData = z.object({ challenge: z.string().min(1) });

// The challenge that a browser's response answers, or null for a response that names none. It needs
// nothing else of the response, so one with a missing part still uses its challenge up.
export function parseChallenge(evidence: unknown): string | null {
  try {
    const encoded = answered.parse(evidence).response.clientDataJSON;

    const text = new TextDecoder().decode(
      Uint8Array.fromBase64(encoded, { alphabet: 'base64url' }),
    );

    return clientData.parse(JSON.parse(text)).challenge;
  } catch {
    return null;
  }
}
