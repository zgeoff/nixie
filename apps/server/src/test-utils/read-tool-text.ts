import { onTestFinished } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildHangUpTool } from '@heynixie/calls';
import { githubAPIURL } from '@heynixie/definitions-repo-github/mocks';
import { network } from '@heynixie/mock-server';
import { waitForCondition } from '@heynixie/testing';
import { isToolDeferred } from '@heynixie/tools/groups';
import { buildToolRegistry, buildToolTextValues } from '@heynixie/tools/registry';
import { HttpResponse, http } from 'msw';
import invariant from 'tiny-invariant';
import { z } from 'zod';
import { createTestClient } from './create-test-client';
import { sendClientMessage } from './send-client-message';
import { startInProcessNixie } from './start-in-process-nixie';
import { startTestLog } from './start-test-log';

// A listed tool whose `_meta` turns its loading off is deferred; every other listed tool is loaded.
const listedToolSchema = z
  .object({
    name: z.string(),
    description: z.string(),
    inputSchema: z.record(z.string(), z.json()),
    _meta: z.object({ 'anthropic/alwaysLoad': z.boolean().optional() }).optional(),
  })
  .transform((listed) => {
    const { _meta: meta, ...tool } = listed;

    return { ...tool, loaded: meta?.['anthropic/alwaysLoad'] !== false };
  });

// Starts nixie with every feature that adds a tool, and reads the tools that a conversation turn
// lists, filled as the registry fills them, with whether the session loads each one. The call tool
// joins them, because only a call's thread lists it.
export async function readToolText() {
  const stack = new AsyncDisposableStack();

  onTestFinished(() => stack.disposeAsync());

  // the coding runner reads its sessions from the gateway as nixie starts; a refusal leaves the tools
  network.use(
    http.post('https://atc.example.test/rpc/*', () =>
      HttpResponse.json({ error: 'refused' }, { status: 500 }),
    ),
  );

  const nixie = await startInProcessNixie({
    // sets the worker role, which adds worker.run; the check never calls the model
    roleModelURLs: { worker: 'http://127.0.0.1:1' },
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
      '  provider: gpt-live',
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
  });

  const api = await createTestClient(nixie);

  const held = Promise.withResolvers<undefined>();

  nixie.guest.addReplies({ text: 'Hello.', gate: () => held.promise });

  const sent = sendClientMessage(api.client, { text: 'Hi.' }, 'Hello.');

  // The turn's token lists its tools only while the turn runs, so the reply holds it open.
  await waitForCondition(() =>
    nixie.guest.received.some((received) => received.frame.type === 'turn'),
  );

  const turn = nixie.guest.received.findLast(
    (received) => received.owner === 'conversation' && received.frame.type === 'turn',
  );

  invariant(turn);

  const turnTools = await nixie.readTools(turn);

  const listed = z.array(listedToolSchema).parse(turnTools);

  held.resolve(undefined);

  await sent;

  const dataDir = await mkdtemp(join(tmpdir(), 'nixie-tool-text-'));

  stack.defer(() => rm(dataDir, { recursive: true, force: true }));

  const log = await startTestLog(dataDir);

  stack.defer(() => log.writer.stop());

  const callRegistry = buildToolRegistry(
    [buildHangUpTool(() => {}, { log })],
    buildToolTextValues('your human'),
  );

  const hangUp = callRegistry.findTool('call.hang_up');

  invariant(hangUp, 'the registry holds call.hang_up');

  const tools = [
    ...listed.map((tool) => ({
      name: tool.name,
      description: tool.description,
      input: tool.inputSchema,
      loaded: tool.loaded,
    })),
    {
      name: hangUp.definition.name,
      description: hangUp.definition.description,
      input: hangUp.definition.input,
      loaded: !isToolDeferred(hangUp.definition.name, callRegistry),
    },
  ];

  const status = await api.client.nixie.read();

  return { tools, features: status.features };
}
