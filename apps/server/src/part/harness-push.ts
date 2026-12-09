import type { PushNotice, PushSender } from '@heynixie/channels';

export interface HarnessPush {
  readonly sender: PushSender;

  // each push that the sender took, oldest first
  readonly sent: { readonly endpoint: string; readonly notice: PushNotice }[];
}

// The push service of a test build that a harness drives, which takes every push and sends none.
// One nixie runs in a process, so the harness operations read the same pushes the server sent.
export const harnessPush: HarnessPush | null = NIXIE_TEST_BUILD ? buildHarnessPush() : null;

function buildHarnessPush(): HarnessPush {
  const sent: HarnessPush['sent'] = [];

  return {
    sender: {
      send: (target, notice) => {
        sent.push({ endpoint: target.endpoint, notice });

        return Promise.resolve({ status: 'sent' });
      },
    },
    sent,
  };
}
