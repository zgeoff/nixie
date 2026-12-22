import { systemClock } from '@zgeoff/std';
import { startNixieHost } from '../../start/start-nixie-host.ts';
import { systemIDs } from '../../start/system-ids.ts';
import { SCRIPTED_PROFILE } from './scripted-profile.ts';

// The heavy test runs this as nixie's process, and kills it while the model still thinks.
const [dataPath = '', rootKeyPath = ''] = process.argv.slice(2);

const started = await startNixieHost(
  { dataPath, rootKeyPath, zone: 'UTC' },
  {
    clock: systemClock,
    ids: systemIDs,
    onCommitHookError: () => {},
    model: {
      bootstrap: { profile: SCRIPTED_PROFILE, contextWindow: 200_000 },
      makeProvider: () => ({
        async *stream(request) {
          console.log(`asked ${String(request.messages.length)} ${String(request.tools.length)}`);
          yield { kind: 'text-delta', text: 'Let me' };

          await new Promise(() => {});
        },
      }),
    },
  },
);

if (started.kind !== 'started') {
  throw new Error(JSON.stringify(started));
}

await started.nixie.you.act('memory.remember', {
  text: 'The shed key is under the pot.',
  subject: 'shared',
  isPinned: true,
});

await started.nixie.you.act('conversation.post', { text: 'Where is the shed key?' });

await new Promise(() => {});
