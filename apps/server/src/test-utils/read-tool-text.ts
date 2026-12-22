import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildFakeSpeechLayer } from '@heynixie/calls/test-utils';
import { githubAPIURL } from '@heynixie/definitions-repo-github/mocks';
import { network } from '@heynixie/mock-server';
import { waitForCondition } from '@heynixie/testing';
import { toSDKToolName } from '@heynixie/tools/names';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from './create-test-client';
import { startInProcessNixie } from './start-in-process-nixie';

const listedToolSchema = z.object({
  name: z.string(),
  description: z.string(),
  inputSchema: z.record(z.string(), z.json()),
});

interface ToolTextOptions {
  readonly hasStarterRules: boolean;
}

// Enable every feature that adds a tool.
export async function startToolTextNixie(options: ToolTextOptions) {
  const speech = buildFakeSpeechLayer();

  // the coding runner reads its sessions from the gateway as nixie starts; a refusal leaves the tools
  network.use(
    http.post('https://atc.example.test/rpc/*', () =>
      HttpResponse.json({ error: 'refused' }, { status: 500 }),
    ),
  );

  const nixie = await startInProcessNixie({
    features: ['code', 'computer', 'devices', 'google', 'mcp'],
    isLoopToolSearch: true,

    hasStarterRules: options.hasStarterRules,
    extraConfig: [
      'coding:',
      '  atc:',
      '    url: https://atc.example.test',
      '    principal: service:nixie',
      '    token: deployment:atc_token',
      '    targets:',
      '      - { daemon: cloud, target: cloud }',
      '    defaultTarget: cloud/cloud',
      'images:',
      '  default: easel',
      '  profiles:',
      '    easel:',
      '      provider: openai',
      '      model: image-test-1',
      '      credential: deployment:easel',
      '      prices: { 1024x1024: 40000, 1536x1024: 60000, 1024x1536: 60000 }',
      'vault: {}',
      'wallet: {}',
      'mail:',
      '  address: assistant@nixie.example.org',
      'search:',
      '  credential: deployment:search',
      '  api_url: https://search.example.test',
      'listen: { credential: "deployment:gemini-audio" }',
      'voice:',
      '  provider: grok-voice',
      '  credential: deployment:speech',
      'phone:',
      '  number: deployment:phone_number',
      '  twilio:',
      '    account_sid: deployment:twilio_account_sid',
      '    api_key_sid: deployment:twilio_key_sid',
      '    credential: deployment:twilio',
      '    api_url: https://api.twilio.test',
    ],
    extraDefinitions: [
      'export:',
      '  repository: harbour/definitions',
      `  api_url: ${githubAPIURL}`,
    ],
    extraSecrets: [
      'definitions_export_token: token-a',
      'connector_credentials:',
      '  atc_token: atcs_token-value',
      '  easel: easel-key',
      '  search: search-key',
      '  gemini-audio: audio-key',
      '  speech: speech-key',
      '  twilio: twilio-key',
      'settings:',
      '  phone_number: "+61411111111"',
      '  twilio_account_sid: AC00000000000000000000000000000000',
      '  twilio_key_sid: SK00000000000000000000000000000000',
    ],
    speech,

    // a call starts only with a price for its minutes, which the definitions' voice file sets
    beforeStart: async (files) => {
      const root = join(dirname(files.dataDir), 'definitions');

      await mkdir(join(root, 'voice'));
      await writeFile(join(root, 'nixie.yaml'), 'format: 5\n');

      await writeFile(
        join(root, 'voice', 'voice.yaml'),
        'provider: grok-voice\nmodel: grok-voice-3.0\nvoice: eve\nprice_per_minute: 0.05\n',
      );
    },
  });

  return { nixie, speech };
}

// Read the tools of a conversation and a live call, including which ones the session loads.
export async function readToolText() {
  const startedServer = await startToolTextNixie({ hasStarterRules: false });

  const nixie = startedServer.nixie;
  const speech = startedServer.speech;

  const api = await createTestClient(nixie);

  const held = Promise.withResolvers<undefined>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => held.promise });

  await api.client.conversation.send({
    clientMessageId: crypto.randomUUID(),
    spans: [],
    text: 'Hi.',
    thread: 'conversation',
  });

  // The turn's token lists its tools only while the turn runs, so the reply holds it open.
  await waitForCondition(() =>
    nixie.guest.received.some((received) => received.frame.type === 'turn'),
  );

  const turn = nixie.guest.received.findLast(
    (received) => received.owner === 'conversation' && received.frame.type === 'turn',
  );

  invariant(turn);

  const turnTools = await nixie.readTools(turn).finally(() => {
    held.resolve(undefined);
  });

  const listed = z.array(listedToolSchema).parse(turnTools);

  const started = await api.client.calls.start({ clientActionID: crypto.randomUUID() });

  await api.client.calls.connect({ callID: started.callID });

  const opened = speech.calls.find((entry) => entry.method === 'open');
  const callListed = z.array(listedToolSchema).parse(opened?.input.tools);

  const tools = [
    ...listed,
    ...callListed.filter((tool) => !listed.some((other) => other.name === tool.name)),
  ].map((tool) => ({
    name: tool.name,
    description: tool.description,
    input: tool.inputSchema,
    loaded: !turn.deferred.includes(toSDKToolName(tool.name)),
  }));

  const status = await api.client.nixie.read();

  // The test network drops its handlers when a test ends, before the hook that stops nixie runs,
  // and the coding runner keeps requesting the gateway until nixie stops.
  nixie.signalStop();

  await nixie.exited;

  return { tools, features: status.features };
}
