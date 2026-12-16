import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Decision, Policy, PolicyCall } from '@heynixie/core';
import type { RememberInput } from '@heynixie/memory';
import type { ModelProvider } from '@heynixie/model-loop';
import type { WriteNoteInput } from '@heynixie/notebook';
import invariant from 'tiny-invariant';
import type { NixieOperations } from '../build-nixie-features.ts';
import { installNixie } from '../install-nixie.ts';
import { buildNixiePolicy } from '../rules/build-nixie-policy.ts';
import type { NixieClient, NixieRunning } from '../start-nixie.ts';
import { startNixie } from '../start-nixie.ts';

export interface WebProofHostOptions {
  readonly provider: ModelProvider;

  // the folder the web client's build wrote
  readonly webFolder: string;

  // A note or a memory that nixie writes with this word waits for the owner.
  readonly holdWord: string;

  // 0 picks a free port
  readonly port: number;
}

// The standard distribution on SQLite in a temp folder, serving the API and the client's build, with
// a synthetic model and a policy that holds some of the assistant's writes. The browser enrols with
// an operator code. A restart keeps the store and the port, so a signed-in browser stays signed in.
export async function startWebProofHost(options: WebProofHostOptions) {
  const folder = mkdtempSync(join(tmpdir(), 'nixie-web-proof-'));
  const rootKeyPath = join(folder, 'root.key');
  const dataPath = join(folder, 'nixie.db');

  writeFileSync(rootKeyPath, crypto.getRandomValues(new Uint8Array(32)));
  chmodSync(rootKeyPath, 0o600);

  const installed = installNixie({ dataPath, rootKeyPath });

  invariant(installed.kind === 'installed', 'the synthetic install was refused');

  const open = async (port: number): Promise<NixieRunning> => {
    const started = await startNixie(
      { dataPath, rootKeyPath, serve: { webDir: options.webFolder, port } },
      {
        model: { provider: options.provider, contextWindow: 100_000 },
        policy: buildHoldPolicy(options.holdWord),
      },
    );

    invariant(
      started.kind !== 'failed',
      `the synthetic nixie did not start: ${started.kind === 'failed' ? started.error : ''}`,
    );

    return started;
  };

  let running = await open(options.port);

  invariant(running.url !== null, 'the synthetic nixie serves');

  // The session cookie is Secure, which a browser keeps on plain HTTP only for localhost.
  const url = running.url.replace('127.0.0.1', 'localhost');
  const port = Number(new URL(url).port);

  const actorClient = (role: 'owner' | 'assistant'): NixieClient => {
    const actor = running.actors().find((candidate) => candidate.role === role);

    invariant(actor !== undefined, `the install has the ${role}`);

    return running.client(actor);
  };

  return {
    url,

    // what nixie enrol-code prints, read through the same host client
    issueCode: async (): Promise<string> => {
      const issued = await running.hostClient().call('devices.issue-operator-code', {});

      invariant(issued.kind === 'done', 'the operator code was refused');

      return issued.value.code;
    },

    // the assistant's own client, to write synthetic notes, memories and reminders, and to make
    // the calls a policy holds
    assistant: () => actorClient('assistant'),
    owner: () => actorClient('owner'),
    restart: async () => {
      await running.stop();

      running = await open(port);
    },
    stop: async () => {
      await running.stop();

      rmSync(folder, { recursive: true, force: true });
    },
  };
}

function buildHoldPolicy(holdWord: string): Policy<NixieOperations> {
  const allow: Decision = { kind: 'allow' };

  return {
    ...buildNixiePolicy([{ id: 'allow-every-call', outcome: 'allow', hasCondition: false }]),
    'notebook.write': (call: PolicyCall<WriteNoteInput>): Decision =>
      call.actor.role === 'assistant' && call.input.title.includes(holdWord)
        ? { kind: 'hold', reason: 'a note with this word waits for the owner' }
        : allow,
    'notebook.forget': (call): Decision =>
      call.actor.role === 'assistant'
        ? { kind: 'hold', reason: 'nixie forgets a note only when the owner agrees' }
        : allow,
    'memory.remember': (call: PolicyCall<RememberInput>): Decision =>
      call.input.text.includes(holdWord)
        ? { kind: 'hold', reason: 'a memory with this word waits for the owner' }
        : allow,
  };
}
