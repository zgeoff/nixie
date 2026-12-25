import type { Clock } from '@heynixie/kernel';
import { createGeminiListener } from '@heynixie/listener-gemini';
import { createRecordings } from '@heynixie/recordings';
import type { PaidPort } from '@heynixie/spending';

// Questions about a recording, which Gemini listens to once you paste a key for it.
export function buildNixieRecordings(clock: Clock, paid: PaidPort) {
  return createRecordings({
    listener: createGeminiListener({ clock }),
    paid: {
      // Spending answers whether there is room, and a question goes either way.
      charge: async (wired, charge) => {
        if (charge.dollars !== null) {
          await paid.charge(wired, { key: charge.key, dollars: charge.dollars });
        }
      },
      settle: paid.settle,
    },
  });
}
