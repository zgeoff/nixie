import { expect, onTestFinished, test } from 'bun:test';
import { controlRoutes } from './control-routes.ts';
import { serveControl } from './serve-control.ts';
import type { ControlHandlers } from './serve-control.ts';

// Each handler notes its call, so a test sees that a refused request reached none.
function setupTest() {
  const calls: string[] = [];

  const note = <Answer>(name: string, answer: Answer) => {
    calls.push(name);

    return answer;
  };

  const handlers: ControlHandlers = {
    health: () => note('health', { isNixieRunning: true, commit: null, model: 'scripted' }),
    resetData: () => note('resetData', { model: 'scripted' }),
    logs: () => note('logs', { start: 'fern', after: 0, lines: [] }),
    query: () => note('query', { exitCode: 0, stdout: '', stderr: '' }),
    addReply: () => {
      throw new Error('the real model answers nixie');
    },
    sendUpload: () => note('sendUpload', { file: 'file-1' }),
    postMessage: () => note('postMessage', { messageID: 'message-1' }),
    advanceClock: (advance) => note('advanceClock', { minutes: advance.minutes }),
    advanceToTask: () => note('advanceToTask', { dueAt: null }),
    updateSandboxHost: (host) => note('updateSandboxHost', host),
    toolServer: () => note('toolServer', { url: '', state: 'on' }),
    deliverText: (text) => note('deliverText', text),
    textProvider: () =>
      note('textProvider', { number: '', accountID: '', keyID: '', keySecret: '', sent: [] }),
    updateDisk: (disk) => note('updateDisk', disk),
    shipBackup: () => note('shipBackup', { published: [], failed: [] }),
    backups: () => note('backups', { backups: [] }),
    restoreBackup: () => note('restoreBackup', { restored: 'data-1' }),
    updatePlanSignIn: (signIn) => note('updatePlanSignIn', signIn),
    answerRecording: (answer) => note('answerRecording', answer),
    listenerReceived: () => note('listenerReceived', { questions: [] }),
    updateCodingService: () => note('updateCodingService', { url: 'https://coding.example' }),
    updateCodingSession: () => note('updateCodingSession', { sessions: [] }),
    codingSessions: () => note('codingSessions', { sessions: [] }),
    deliverMail: () => note('deliverMail', { messageID: 'check-1@mail.example' }),
    answerSends: (answer) => note('answerSends', answer),
    mailService: () => note('mailService', { address: '', token: '', sent: [] }),
    speak: (spoken) => note('speak', { text: spoken.text }),
    updateSpeechService: (service) => note('updateSpeechService', service),
    updateModelService: (service) => note('updateModelService', service),
    speechSessions: () => note('speechSessions', { sessions: [] }),
    modelReceived: () => note('modelReceived', { requests: 0 }),
    modelInput: () => note('modelInput', { text: '', system: '' }),
    tasks: () => note('tasks', { tasks: [] }),
    actionProposals: () => note('actionProposals', { proposals: [] }),
    devices: () => note('devices', { devices: [] }),
    deliverGmail: () => note('deliverGmail', { account: 'fern@example.org' }),
    gmailSent: () => note('gmailSent', { sent: [] }),
    calendarWritten: () => note('calendarWritten', { events: [] }),
    driveFiles: () => note('driveFiles', { files: [] }),
  };

  const server = serveControl(handlers, { port: 0, routes: {} });

  onTestFinished(() => server.stop(true));

  return { calls, url: server.url };
}

test.each(Object.values(controlRoutes).map((route) => route.path))(
  'it refuses each request that a page can send to %s',
  async (path) => {
    const ctx = setupTest();

    const url = new URL(path, ctx.url);

    const answers = await Promise.all([
      // a page on another site, which can add no header without a preflight
      fetch(url, { method: 'POST', body: '{}', headers: { 'content-type': 'text/plain' } }),
      fetch(url, { method: 'OPTIONS', headers: { 'access-control-request-method': 'POST' } }),
      fetch(url),

      // a page whose own name was pointed at this address, which can add any header but leave off none
      fetch(url, {
        method: 'POST',
        body: '{}',
        headers: { 'x-nixie-verify': '1', origin: 'http://fern.example' },
      }),
      fetch(url, {
        method: 'POST',
        body: '{}',
        headers: { 'X-NIXIE-VERIFY': '1', Origin: 'null' },
      }),
      fetch(url, { headers: { 'x-nixie-verify': '1' } }),
    ]);

    expect({
      statuses: answers.map((answer) => answer.status),
      allowed: answers.map((answer) => answer.headers.get('access-control-allow-origin')),
      calls: ctx.calls,
    }).toStrictEqual({
      statuses: [403, 403, 403, 403, 403, 403],
      allowed: [null, null, null, null, null, null],
      calls: [],
    });
  },
);

test('it answers the verify CLI', async () => {
  const ctx = setupTest();

  const answer = await fetch(new URL('/control/health', ctx.url), {
    method: 'POST',
    headers: { 'x-nixie-verify': '1' },
  });

  const health: unknown = await answer.json();

  expect(health).toStrictEqual({
    isNixieRunning: true,
    commit: null,
    model: 'scripted',
  });
});

test('it answers why a call failed', async () => {
  const ctx = setupTest();

  const answer = await fetch(new URL('/control/add-reply', ctx.url), {
    method: 'POST',
    headers: { 'x-nixie-verify': '1' },
    body: '{"text":"The kettle is on."}',
  });

  expect({ status: answer.status, body: await answer.json() }).toStrictEqual({
    status: 500,
    body: { error: 'the real model answers nixie' },
  });
});
