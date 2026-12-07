import { appendFileSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { createModels } from '@earendil-works/pi-ai/models';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import { createRegistry, defineExtension, defineTool, Harness } from '@earendil-works/pi-durable';
import { obj, str } from '@earendil-works/pi-schema';
import { createRemoteStorage } from './create-remote-storage.ts';

// The guest process of the spike: it runs the harness with its store on the host, answers one
// input with a scripted model that calls one tool, and prints how the input settled. `KILL_AT`
// names the point where it tells the runner to kill a process: `tool` or `model`.
const folder = process.argv[2];

if (folder === undefined) {
  throw new Error('pass the folder that holds the store');
}

const killAt = process.env['KILL_AT'] ?? 'none';
const replay = process.env['TOOL_REPLAY'] === 'safe' ? 'safe' : undefined;
const context = BACKGROUND_CONTEXT;

// Tells the runner the guest has reached the kill point, once per scenario. It returns whether it
// told the runner.
function markKillPoint(point: string): boolean {
  if (killAt === point && !existsSync(join(folder!, 'fired'))) {
    writeFileSync(join(folder!, 'fired'), point);

    return true;
  }

  return false;
}

const note = defineTool({
  name: 'note',
  description: 'Writes a note',
  parameters: obj({ text: str() }),
  ...(replay === undefined ? {} : { replay }),
  execute: async (args) => {
    appendFileSync(join(folder, 'tool-runs'), `${args.text}\n`);

    // holds the call open long enough for the kill to land inside it
    if (markKillPoint('tool')) {
      await Bun.sleep(3000);
    }

    return { output: [{ type: 'text', text: 'noted' }] };
  },
});

const faux = fauxProvider({ tokensPerSecond: 40 });
// about 180 tokens, so the answer streams for about 4 seconds
const answer = 'The note is written. '.repeat(36).trim();
const step = async (transcript: { messages: readonly { role: string }[] }) => {
  appendFileSync(join(folder, 'model-calls'), 'x\n');

  if (transcript.messages.some((message) => message.role === 'toolResult')) {
    markKillPoint('model');

    return fauxAssistantMessage([fauxText(answer)]);
  }

  return fauxAssistantMessage([fauxToolCall('note', { text: 'remember the milk' })], {
    stopReason: 'toolUse',
  });
};
faux.setResponses(Array.from({ length: 20 }, () => step));

const models = createModels();
models.setProvider(faux.provider);

const registry = createRegistry();
registry.install(defineExtension({ name: 'notes', tools: [note] }));

const remote = await createRemoteStorage(join(folder, 'store.sock'));
const harness = await Harness.open(
  remote.storage,
  {
    models,
    registry,
    onReport: (report) => {
      console.error(`report ${report.kind}`);
    },
  },
  context,
);

void harness.closed.then(() => {
  console.error('the harness closed');
  process.exit(3);
});

const model = faux.getModel();
const root = await harness.root(context, {
  agent: { model: { provider: model.provider, modelId: model.id } },
});
harness.resume();

const submission = await root.submit(
  { type: 'input', content: 'Write a note to remember the milk.', requestId: 'turn-1' },
  context,
);
const settled = await submission.wait(context);
console.log(JSON.stringify({ status: settled.status, type: settled.type }));
process.exit(0);
