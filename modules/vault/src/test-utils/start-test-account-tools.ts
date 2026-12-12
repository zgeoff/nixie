import { join } from 'node:path';
import type { ActionAttempt } from '@heynixie/connectors/connector';
import type { JSONObject } from '@heynixie/log/records';
import { readRecords } from '@heynixie/log/records';
import { buildActionHash } from '@heynixie/policy/action';
import type { Prepared, ToolRun } from '@heynixie/tools/definition';
import type { ComputerReply } from '@heynixie/wire/computer';
import { createFakeClock } from '@zgeoff/testing/clock';
import invariant from 'tiny-invariant';
import { buildAccountTools } from '../tool/build-account-tools';
import { startTestComputer } from './start-test-computer';
import { startTestVault } from './start-test-vault';

// The account tools over a test vault and a stand-in guest that shows the sign-up page of a library.
// A test prepares and runs a call as the action queue does, and reads what the vault and the log
// hold afterwards.
export async function startTestAccountTools() {
  const clock = createFakeClock({ startMs: Date.now() });

  const api = await startTestVault(undefined, { writerClock: clock });

  const signedIn: ComputerReply = {
    kind: 'filled',
    ok: true,
    origin: 'https://library.example.org',
    page: {
      url: 'https://library.example.org/welcome',
      status: 200,
      title: 'Welcome',
      text: 'Welcome, new member',
      links: [],
    },
    filled: ['username', 'new_password'],
    isNavigated: true,
    hasPasswordField: false,
    hasCardField: false,
    pageTotal: null,
    bankCheck: 'none' as const,
    report: null,
  };

  const guest = await startTestComputer(
    { writer: api.writer },
    {
      origin: 'https://library.example.org',
      url: 'https://library.example.org/join',
      fillReply: signedIn,
    },
  );

  const accounts = buildAccountTools({
    service: api.vault,
    computer: guest.options,
    ownerName: 'Sam',
    isMailOn: false,
  });

  const run: ToolRun = {
    runID: 'run-1',
    thread: 'conversation',
    tools: accounts.tools.map((tool) => tool.name),
    model: { model: 'm', profile: 'p' },
  };

  const findTool = (name: string) => {
    const found = accounts.tools.find((tool) => tool.name === name);

    invariant(found, `the tool ${name} exists`);

    return found;
  };

  const prepare = (name: string, input: JSONObject) => {
    const prepared = findTool(name).prepare?.(input, { run });

    invariant(prepared, `the tool ${name} has a prepare step`);

    return prepared;
  };

  const resolveInput = async (name: string, input: JSONObject) => {
    const resolved = await findTool(name).resolveInput?.(input, { run });

    invariant(resolved?.status === 'ok', `the tool ${name} resolves its input`);

    return resolved.input;
  };

  const prepareReady = async (name: string, input: JSONObject): Promise<Prepared> => {
    const prepared = await prepare(name, input);

    invariant('destinations' in prepared, `the call to ${name} was prepared`);

    return prepared;
  };

  // A call on a locked entry reads its key only under a queued action, so such a test names the
  // action it queued
  const runApproved = (
    name: string,
    input: JSONObject,
    prepared: Prepared,
    actionID = 'action-1',
  ) => {
    const attempt: ActionAttempt = {
      actionID,
      tool: name,
      arguments: input,
      snapshotHash: 'sha256:test',
      attempt: 1,
      idempotencyKey: 'key-1',
      destinations: [...prepared.destinations],
      actionHash: buildActionHash({
        tool: name,
        input,
        destinations: [...prepared.destinations],
        deadlineAt: null,
        expectURL: prepared.expectURL,
        expectWindow: prepared.expectWindow,
      }),
      deadlineAt: null,
    };

    return accounts.connector.run(attempt);
  };

  // prepares the call again and runs it, as each call of the model is prepared on its own
  const runCall = async (name: string, input: JSONObject, actionID?: string) => {
    const prepared = await prepareReady(name, input);

    return runApproved(name, input, prepared, actionID);
  };

  const readSecret = async (account: string) => {
    const facts = await api.vault.readEntryFacts(account);

    invariant(facts, 'the entry exists');

    const filled = await api.vault.fillEntry(
      { account, expectedVersion: facts.version },
      (secret) => secret,
    );

    invariant(filled.kind === 'filled', 'the secret was read');

    return filled.result;
  };

  const readFill = () => {
    const fill = guest.state.requests.findLast((request) => request.op === 'fill');

    invariant(fill?.op === 'fill', 'the guest got a fill');

    return fill;
  };

  const readEveryRecord = async () => {
    const written = await readRecords(api.context.log, { afterSequence: 0, limit: 1000 });

    return JSON.stringify(written);
  };

  const signUpInput = {
    tab: guest.tab,
    label: 'library card',
    username: 'nix@example.net',
    submit: 'E9',
  };

  return {
    api,
    clock,
    guest,
    accounts,
    signedIn,
    signUpInput,
    prepare,
    resolveInput,
    prepareReady,
    runApproved,
    runCall,
    readSecret,
    readFill,
    readEveryRecord,
  };
}

// The folder that holds the page dumps of the test vault
export function getTestDumpFolder(api: Awaited<ReturnType<typeof startTestVault>>): string {
  return join(api.context.log.writer.dataDir, 'debug', 'fill');
}
