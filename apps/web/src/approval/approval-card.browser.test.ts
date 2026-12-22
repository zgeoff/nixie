import { expect, onTestFinished, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { z } from 'zod';
import { closeMockPasskeyWindow } from '../test-utils/mocks/close-mock-passkey-window';
import { mockPasskeyCode } from '../test-utils/mocks/passkey-rows';
import { store } from '../test-utils/mocks/store';
import { setupSignedInBrowser } from '../test-utils/setup-signed-in-browser';
import { startBuiltWeb } from '../test-utils/start-built-web';
import { startFrontProxy } from '../test-utils/start-front-proxy';
import { startStubAPI } from '../test-utils/start-stub-api';
import { waitForPage } from '../test-utils/wait-for-page';

async function setupTest() {
  const authenticatorSchema = z.object({ authenticatorId: z.string() });
  const credentialsSchema = z.object({ credentials: z.array(z.unknown()) });
  const api = startStubAPI();

  const web = await startBuiltWeb(api.url);

  const proxy = startFrontProxy({ apiURL: api.url, webURL: web.url });

  // WebAuthn refuses an IP address as the RP ID, so the page opens on localhost
  const appURL = proxy.url.replace('127.0.0.1', 'localhost');

  const view = new Bun.WebView({ backend: 'chrome' });

  await view.navigate('about:blank');
  await view.cdp('Network.clearBrowserCookies');

  const session = await store.sessions.create({ deviceName: 'laptop' });

  await setupSignedInBrowser(view, { appURL, token: session.token });

  await view.cdp('WebAuthn.enable');

  const addedRaw = await view.cdp('WebAuthn.addVirtualAuthenticator', {
    options: {
      automaticPresenceSimulation: true,
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      protocol: 'ctap2',
      transport: 'internal',
    },
  });

  const added = authenticatorSchema.parse(addedRaw);

  onTestFinished(async () => {
    await view.cdp('WebAuthn.removeVirtualAuthenticator', {
      authenticatorId: added.authenticatorId,
    });

    await view.cdp('WebAuthn.disable');
  });

  // Bun runs one Chrome for the whole test process, and runs these hooks in the order they were
  // added, so the view closes after its authenticator is gone.
  onTestFinished(() => {
    view.close();
  });

  const waitInView = (expression: string) => waitForPage(view, expression, 8000);

  // A frame with a sandbox runs in a process of its own, which the page's session cannot reach. The
  // browser attaches a session to each such frame, and its answers come back as events.
  const frameSessions = new Map<string, string>();
  const frameReplies = new Map<number, (result: unknown) => void>();

  let lastMessageID = 0;
  const targetInfoSchema = z.object({ targetId: z.string() });

  const attachedSchema = z.looseObject({
    data: z.object({ sessionId: z.string(), targetInfo: targetInfoSchema }),
  });

  const receivedSchema = z.looseObject({ data: z.object({ message: z.string() }) });
  const replySchema = z.object({ id: z.number(), result: z.unknown() });

  view.addEventListener('Target.attachedToTarget', (event) => {
    const attached = attachedSchema.parse(event).data;

    frameSessions.set(attached.targetInfo.targetId, attached.sessionId);
  });

  view.addEventListener('Target.receivedMessageFromTarget', (event) => {
    const received = receivedSchema.parse(event).data;
    const reply = replySchema.parse(JSON.parse(received.message));

    frameReplies.get(reply.id)?.(reply.result);
  });

  await view.cdp('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: false,
    flatten: false,
  });

  // Sends a command to the session of the card's frame, and waits for its answer.
  const sendToCardFrame = async (method: string, params: object) => {
    const [sessionID] = frameSessions.values();

    lastMessageID += 1;

    const id = lastMessageID;

    const answered = new Promise<unknown>((resolve) => {
      frameReplies.set(id, resolve);
    });

    await view.cdp('Target.sendMessageToTarget', {
      sessionId: sessionID,
      message: JSON.stringify({ id, method, params }),
    });

    return answered;
  };

  const evaluatedSchema = z.object({ result: z.object({ value: z.unknown() }) });
  const frameSchema = z.object({ id: z.string() });
  const childFrameSchema = z.object({ frame: frameSchema });

  const frameTreeSchema = z.object({
    frameTree: z.object({
      frame: frameSchema,
      childFrames: childFrameSchema.array().default([]),
    }),
  });

  const worldSchema = z.object({ executionContextId: z.number() });

  const readMailWorld = async (frame: 'card' | 'wrapper') => {
    const frameID = await waitFor(async () => {
      expect(frameSessions.size).toBeGreaterThan(0);

      const treeRaw = await sendToCardFrame('Page.getFrameTree', {});

      const tree = frameTreeSchema.parse(treeRaw);

      const id =
        frame === 'card' ? tree.frameTree.childFrames[0]?.frame.id : tree.frameTree.frame.id;

      return z.string().parse(id);
    });

    const worldRaw = await sendToCardFrame('Page.createIsolatedWorld', {
      frameId: frameID,
      worldName: 'mail-test',
    });

    return worldSchema.parse(worldRaw);
  };

  // The card holds the mail in an inline frame of its own. The control is on the main page.
  const evaluateInFrame = async (frame: 'card' | 'plain' | 'wrapper', expression: string) => {
    if (frame !== 'plain') {
      const world = await readMailWorld(frame);

      const answered = await sendToCardFrame('Runtime.evaluate', {
        contextId: world.executionContextId,
        expression,
        returnByValue: true,
      });

      return evaluatedSchema.parse(answered).result.value;
    }

    const treeRaw = await view.cdp('Page.getFrameTree');

    const tree = frameTreeSchema.parse(treeRaw);

    const worldRaw = await view.cdp('Page.createIsolatedWorld', {
      frameId: tree.frameTree.childFrames[0]?.frame.id,
      worldName: 'approval-test',
    });

    const world = worldSchema.parse(worldRaw);

    const resultRaw = await view.cdp('Runtime.evaluate', {
      contextId: world.executionContextId,
      expression,
      returnByValue: true,
    });

    return evaluatedSchema.parse(resultRaw).result.value;
  };

  const pointSchema = z.object({ x: z.number(), y: z.number() });

  return {
    api,
    appURL,
    view,
    waitForPage: waitInView,
    findRow: (proposalID: string) =>
      store.approvalRows.findFirst((query) => query.where({ proposalID })),
    countCredentials: async () => {
      const raw = await view.cdp('WebAuthn.getCredentials', {
        authenticatorId: added.authenticatorId,
      });

      return credentialsSchema.parse(raw).credentials.length;
    },
    registerPasskey: async () => {
      await view.navigate(`${appURL}/passkeys`);

      // The server render holds the list and the form, so the form shows before React listens. The
      // controls turn enabled once it does, and text typed before then is lost.
      await waitInView(
        `document.body.innerText.includes('No passkey is set up yet.') && document.querySelector('form[aria-label="Add a passkey"] fieldset')?.disabled === false`,
      );

      await view.click('form[aria-label="Add a passkey"] label:nth-of-type(2) input');
      await view.type(mockPasskeyCode);
      await view.click('form[aria-label="Add a passkey"] button[type=submit]');

      await waitInView(`document.querySelector('ul[aria-label="Passkeys"] li') !== null`);
    },
    readFrameText: async (frame: 'card' | 'plain') => {
      const text = await evaluateInFrame(frame, `document.getElementById('body-text').textContent`);

      return z.string().parse(text);
    },
    waitForBlockedLink: (origin: string) =>
      waitFor(async () => {
        const reports = await evaluateInFrame('wrapper', 'window.violations');

        expect(reports).toContain(`frame-src ${origin}`);
      }),
    clickInFrame: async (frame: 'card' | 'plain', selector: string) => {
      await waitFor(async () => {
        const ready = await evaluateInFrame(
          frame,
          `document.querySelector(${JSON.stringify(selector)}) !== null`,
        );

        expect(ready).toBeTrue();
      });

      const insideRaw = await evaluateInFrame(
        frame,
        `(() => { const box = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; })()`,
      );

      const inside = pointSchema.parse(insideRaw);

      // the card's frame has a process of its own, which takes the click from its own session
      if (frame === 'card') {
        await evaluateInFrame(
          'wrapper',
          `(() => {
          window.violations = [];
          document.addEventListener('securitypolicyviolation', (event) => window.violations.push(event.violatedDirective + ' ' + new URL(event.blockedURI).origin));
          return true;
        })()`,
        );

        const point = { ...inside, button: 'left', clickCount: 1 };

        await sendToCardFrame('Input.dispatchMouseEvent', { type: 'mousePressed', ...point });
        await sendToCardFrame('Input.dispatchMouseEvent', { type: 'mouseReleased', ...point });

        return;
      }

      const frameBoxRaw = await view.evaluate(
        `(() => { const frame = document.querySelector('iframe:not([sandbox])'); frame.scrollIntoView(); const box = frame.getBoundingClientRect(); return { x: box.x, y: box.y }; })()`,
      );

      const frameBox = pointSchema.parse(frameBoxRaw);

      await view.click(frameBox.x + inside.x, frameBox.y + inside.y);
    },
    openLine: async (sentence: string) => {
      await view.navigate(`${appURL}/proposals`);

      await waitInView(`document.querySelector('li[aria-label="${sentence}"] summary') !== null`);

      await view.click(`li[aria-label="${sentence}"] summary`);
    },
  };
}

test('it asks the passkey before it sends the approval of an always-ask row, and sends the assertion with it', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  const row = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the berth fee.',
  });

  await ctx.openLine('Pay the berth fee.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);
  await ctx.view.click('button[name="approve"]');

  await waitFor(
    () => {
      expect(ctx.findRow(row.proposalID)?.state).toBe('approved');
    },
    { timeout: 8000 },
  );

  const checks = store.passkeyChecks.all();
  const credentialIDs = store.passkeyRows.all().map((passkey) => passkey.credentialID);

  expect([
    checks.map((check) => [check.proposalID, check.choice]),
    checks.map((check) => check.credentialID),
    await ctx.countCredentials(),
  ]).toStrictEqual([[[row.proposalID, 'approve']], credentialIDs, 1]);
});

test('it asks the passkey once for two always-ask rows, because the first tap covers the second', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  const first = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the berth fee.',
  });

  const second = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the rigging fee.',
  });

  await ctx.openLine('Pay the berth fee.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);
  await ctx.view.click('button[name="approve"]');

  await waitFor(
    () => {
      expect(ctx.findRow(first.proposalID)?.state).toBe('approved');
    },
    { timeout: 8000 },
  );

  await ctx.openLine('Pay the rigging fee.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);
  await ctx.view.click('button[name="approve"]');

  await waitFor(
    () => {
      expect(ctx.findRow(second.proposalID)?.state).toBe('approved');
    },
    { timeout: 8000 },
  );

  expect(store.passkeyChecks.all().map((check) => check.proposalID)).toStrictEqual([
    first.proposalID,
  ]);
});

test('it asks the passkey and sends again when the window lapses between the status call and the answer', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  const first = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the berth fee.',
  });

  const second = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the rigging fee.',
  });

  await ctx.openLine('Pay the berth fee.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);
  await ctx.view.click('button[name="approve"]');

  await waitFor(
    () => {
      expect(ctx.findRow(first.proposalID)?.state).toBe('approved');
    },
    { timeout: 8000 },
  );

  const answerPath = '/rpc/approvals/answerProposal';
  const answersBefore = ctx.api.requests.filter((request) => request.path === answerPath).length;
  const release = ctx.api.holdPath(answerPath);

  await ctx.openLine('Pay the rigging fee.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);
  await ctx.view.click('button[name="approve"]');

  await waitFor(
    () => {
      expect(ctx.api.requests.filter((request) => request.path === answerPath)).toHaveLength(
        answersBefore + 1,
      );
    },
    { timeout: 8000 },
  );

  await closeMockPasskeyWindow();

  release();

  await waitFor(
    () => {
      expect(ctx.findRow(second.proposalID)?.state).toBe('approved');
    },
    { timeout: 8000 },
  );

  expect(store.passkeyChecks.all().map((check) => check.proposalID)).toStrictEqual([
    first.proposalID,
    second.proposalID,
  ]);
});

test('it asks no passkey for a decline', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  const row = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the berth fee.',
  });

  await ctx.openLine('Pay the berth fee.');
  await ctx.waitForPage(`document.querySelector('button[name="decline"]') !== null`);
  await ctx.view.click('button[name="decline"]');

  await ctx.waitForPage(
    `document.querySelector('[aria-label="Decline this proposal"] button') !== null`,
  );

  await ctx.view.click('[aria-label="Decline this proposal"] button');

  await waitFor(
    () => {
      expect(ctx.findRow(row.proposalID)?.state).toBe('declined');
    },
    { timeout: 8000 },
  );

  expect(store.passkeyChecks.all()).toStrictEqual([]);
});

test('it asks no passkey for a defer', async () => {
  const ctx = await setupTest();

  await ctx.registerPasskey();

  const row = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the berth fee.',
  });

  await ctx.openLine('Pay the berth fee.');
  await ctx.waitForPage(`document.querySelector('button[name="defer"]') !== null`);
  await ctx.view.click('button[name="defer"]');
  await ctx.waitForPage(`document.querySelector('button[name="defer-default"]') !== null`);

  await ctx.view.evaluate(
    `document.querySelector('button[name="defer-default"]').scrollIntoView({ block: 'center' })`,
  );

  await ctx.view.click('button[name="defer-default"]');

  await waitFor(
    () => {
      expect(ctx.findRow(row.proposalID)?.state).toBe('deferred');
    },
    { timeout: 8000 },
  );

  expect(store.passkeyChecks.all()).toStrictEqual([]);
});

test('it offers to add a passkey and names the host command when the host has none', async () => {
  const ctx = await setupTest();

  const row = await store.approvalRows.create({
    choices: ['approve', 'defer', 'decline'],
    riskClass: 'always_ask',
    sentence: 'Pay the berth fee.',
  });

  await ctx.openLine('Pay the berth fee.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);
  await ctx.view.click('button[name="approve"]');

  await ctx.waitForPage(
    `document.body.innerText.includes('No passkey is set up') && document.body.innerText.includes('nixie passkey-code') && document.querySelector('main a[href="/passkeys"]') !== null`,
  );

  expect(ctx.findRow(row.proposalID)?.state).toBe('pending');
});

test('it shows Approve, Edit, Not now and Defer on a proposed rule card', async () => {
  const ctx = await setupTest();

  await store.approvalRows.create({
    cause: 'proposed_rule',
    choices: ['approve', 'defer', 'decline'],
    kind: 'internal_change',
    proposedRule: { outcome: 'allow', tools: ['mail.send'] },
    riskClass: 'always_ask',
    sentence: 'Allow mail.send to kim@example.org.',
    approveLabel: 'Allow this rule',
    thread: null,
  });

  await ctx.openLine('Allow mail.send to kim@example.org.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);

  const labels = await ctx.view.evaluate(
    `['approve', 'edit-text', 'decline', 'defer'].map((name) => document.querySelector('button[name="' + name + '"]')?.textContent ?? null)`,
  );

  expect(labels).toStrictEqual(['Allow this rule', 'Edit', 'Not now', expect.any(String)]);
});

test('it shows the title, each rule and the end of a mandate on its card', async () => {
  const ctx = await setupTest();

  await store.approvalRows.create({
    cause: 'mandate',
    choices: ['approve', 'defer', 'decline'],
    kind: 'internal_change',
    riskClass: 'always_ask',
    sentence: 'Allow calendar.respond, until 2026-11-14T13:00:00Z.',
    approveLabel: 'Start the mandate',
    fields: {
      title: 'Full authority over my calendar invites',
      ends: '2026-11-14T13:00:00.000Z',
      'rule 1': 'Allow calendar.respond, until 2026-11-14T13:00:00Z.',
    },
    thread: null,
  });

  await ctx.openLine('Allow calendar.respond, until 2026-11-14T13:00:00Z.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);

  const shown = await ctx.view.evaluate(
    `(() => { const text = document.querySelector('li[aria-label="Allow calendar.respond, until 2026-11-14T13:00:00Z."]').innerText; return ['Full authority over my calendar invites', '2026-11-14T13:00:00.000Z', 'Start the mandate', 'Decline'].map((part) => text.includes(part)); })()`,
  );

  expect(shown).toStrictEqual([true, true, true, true]);
});

test('it shows the rule once in the summary and once in the rule field with bold and code', async () => {
  const ctx = await setupTest();

  await store.approvalRows.create({
    cause: 'mandate',
    choices: ['approve', 'defer', 'decline'],
    kind: 'internal_change',
    riskClass: 'always_ask',
    sentence: '**Allow** `calendar.respond`, until 2026-11-14T13:00:00Z.',
    approveLabel: 'Start the mandate',
    fields: {
      title: 'Full authority over my calendar invites',
      ends: '2026-11-14T13:00:00.000Z',
      'rule 1': '**Allow** `calendar.respond`, until 2026-11-14T13:00:00Z.',
    },
    thread: null,
  });

  await ctx.openLine('Allow calendar.respond, until 2026-11-14T13:00:00Z.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);

  const shown = await ctx.view.evaluate(
    `(() => { const line = document.querySelector('li[aria-label="Allow calendar.respond, until 2026-11-14T13:00:00Z."]'); return { summary: line.querySelector('summary').innerText, marks: Array.from(line.querySelectorAll('strong, code'), (mark) => mark.tagName + ' ' + mark.textContent), hasStars: line.innerText.includes('**') || line.innerText.includes('\`') }; })()`,
  );

  expect(shown).toStrictEqual({
    summary: 'Allow calendar.respond, until 2026-11-14T13:00:00Z.',
    marks: ['STRONG Allow', 'CODE calendar.respond', 'STRONG Allow', 'CODE calendar.respond'],
    hasStars: false,
  });
});

test('it shows each photo that an action would send on its card', async () => {
  const ctx = await setupTest();

  await store.approvalRows.create({
    cause: 'ask_rule',
    choices: ['approve', 'defer', 'decline'],
    sentence: 'Run image.draw to openai.',
    approveLabel: 'Run image.draw to openai',
    fields: { prompt: 'a cartoon of this' },
    images: ['photoaaaaa', 'photobbbbb'],
    thread: null,
  });

  await ctx.openLine('Run image.draw to openai.');

  await ctx.waitForPage(
    `document.querySelectorAll('[aria-label="Photos this would send"] img').length === 2`,
  );

  const alts = await ctx.view.evaluate(
    `[...document.querySelectorAll('[aria-label="Photos this would send"] img')].map((image) => image.alt)`,
  );

  expect(alts).toStrictEqual(['Photo 1', 'Photo 2']);
});

test('it shows the move of a re-file on its card with the gist of each item folded underneath', async () => {
  const ctx = await setupTest();

  await store.approvalRows.create({
    cause: 'no_rule',
    choices: ['approve', 'defer', 'decline'],
    sentence: 'self/lines → self/diary, 2 items',
    approveLabel: 'Run memory.retopic',
    fields: { items: '[ab12cd34ef] tent poles\n[gh56ij78kl] piano tuned' },
    thread: null,
  });

  await ctx.openLine('self/lines → self/diary, 2 items');

  await ctx.waitForPage(
    `document.querySelector('section[aria-label] dl details summary') !== null`,
  );

  const folded = await ctx.view.evaluate(
    `(() => { const details = document.querySelector('section[aria-label] dl details'); return [details.open, details.querySelector('summary').textContent, details.querySelectorAll('li').length]; })()`,
  );

  await ctx.view.click('section[aria-label] dl details summary');
  await ctx.waitForPage(`document.querySelector('section[aria-label] dl details').open === true`);

  expect(folded).toStrictEqual([false, '2 items', 2]);
});

test('it shows the screen of a click with a ring at the point it lands on', async () => {
  const ctx = await setupTest();

  await store.approvalRows.create({
    cause: 'ask_rule',
    choices: ['approve', 'defer', 'decline'],
    sentence: 'Run computer.screen_click to site.test.',
    approveLabel: 'Run computer.screen_click to site.test',
    fields: { x: '320', y: '200', button: 'left' },
    screen: { x: 320, y: 200, picture: 'screen-4' },
    thread: null,
  });

  await ctx.openLine('Run computer.screen_click to site.test.');

  await ctx.waitForPage(
    `document.querySelector('[aria-label="Screen this click lands on"] img') !== null`,
  );

  const marker = await ctx.view.evaluate(
    `(() => { const ring = document.querySelector('[aria-label="Click point 320, 200"]'); return [ring.style.left, ring.style.top]; })()`,
  );

  expect(marker).toStrictEqual(['25%', '25%']);
});

test('it says Not now for a proposed rule and declines it without asking for a note', async () => {
  const ctx = await setupTest();

  const row = await store.approvalRows.create({
    cause: 'proposed_rule',
    choices: ['approve', 'defer', 'decline'],
    kind: 'internal_change',
    proposedRule: { outcome: 'allow', tools: ['mail.send'] },
    riskClass: 'routine',
    sentence: 'Allow mail.send to sam@example.org.',
    thread: null,
  });

  await ctx.openLine('Allow mail.send to sam@example.org.');
  await ctx.waitForPage(`document.querySelector('button[name="decline"]') !== null`);

  const label = await ctx.view.evaluate(
    `document.querySelector('button[name="decline"]').textContent`,
  );

  await ctx.view.evaluate(`document.querySelector('button[name="decline"]').click()`);

  await waitFor(
    () => {
      expect(ctx.findRow(row.proposalID)?.state).toBe('declined');
    },
    { timeout: 8000 },
  );

  expect(label).toBe('Not now');
});

test('it saves an edited proposed rule as a new proposal and withdraws the old one', async () => {
  const ctx = await setupTest();

  const row = await store.approvalRows.create({
    cause: 'proposed_rule',
    choices: ['approve', 'defer', 'decline'],
    kind: 'internal_change',
    proposedRule: { outcome: 'allow', tools: ['mail.send'] },
    riskClass: 'routine',
    sentence: 'Allow mail.send to sam@example.org.',
    thread: null,
  });

  await ctx.openLine('Allow mail.send to sam@example.org.');
  await ctx.waitForPage(`document.querySelector('button[name="edit-text"]') !== null`);
  await ctx.view.evaluate(`document.querySelector('button[name="edit-text"]').click()`);

  await ctx.waitForPage(
    `document.querySelector('div[aria-label="The proposed rule"] textarea') !== null`,
  );

  await ctx.view.click('div[aria-label="The proposed rule"] textarea');
  await ctx.view.type(',mail.draft');
  await ctx.view.evaluate(`document.querySelector('button[name="save-rule"]').click()`);

  await waitFor(
    () => {
      expect(ctx.findRow(row.proposalID)?.state).toBe('withdrawn');
    },
    { timeout: 8000 },
  );

  const opened = store.approvalRows.all().filter((entry) => entry.state === 'pending');

  expect(opened.map((entry) => entry.proposedRule)).toStrictEqual([
    { outcome: 'allow', tools: ['mail.send', 'mail.draft'] },
  ]);
});

test.each([
  [{ state: 'applied', reason: null }, 'Approved, applied'],
  [
    { state: 'failed', reason: 'the harbour office is closed' },
    'Approved, failed: the harbour office is closed',
  ],
  [{ state: 'waiting', reason: null }, 'Approved, waiting to run'],
] as const)('it shows an approved action by what became of its call: %s', async (call, text) => {
  const ctx = await setupTest();

  await store.approvalRows.create({
    call,
    choices: ['approve', 'defer', 'decline'],
    sentence: 'Send the berth invoice.',
  });

  await ctx.openLine('Send the berth invoice.');
  await ctx.waitForPage(`document.querySelector('button[name="approve"]') !== null`);
  await ctx.view.click('button[name="approve"]');
  await ctx.waitForPage(`document.body.innerText.includes(${JSON.stringify(text)})`);

  const shown = await ctx.view.evaluate(
    `Array.from(document.querySelectorAll('li[aria-label="Send the berth invoice."] *'), (node) => node.children.length === 0 ? node.textContent.trim() : '').filter((part) => part.startsWith('Approved'))`,
  );

  expect(shown).toStrictEqual([text]);
});

test('it keeps an inline mail from following a link to a device page on this site', async () => {
  const ctx = await setupTest();

  const path = '/rpc/device/frames/f1';

  ctx.api.serveFrame('f1', '<p>Hill walk</p>');

  await store.approvalRows.create({
    approveLabel: 'Send email',
    choices: ['approve', 'defer', 'decline'],
    fields: { to: 'guide@walks.example', subject: 'Route', text: 'See the trail.' },
    html: `<a id="follow" href="${path}">Route</a>`,
    mailEdit: { subject: true },
    sentence: 'Send the walking route.',
  });

  await ctx.openLine('Send the walking route.');
  await ctx.waitForPage(`document.querySelector('iframe[sandbox=""]') !== null`);
  await ctx.clickInFrame('card', '#follow');
  await ctx.waitForBlockedLink(ctx.appURL);

  const requests = ctx.api.requests.filter((request) => request.path === path);

  expect(requests.map((request) => request.path)).toStrictEqual([]);
});

test('it shows the HTML body of a mail in a frame that runs no script, makes no request and follows no link', async () => {
  const ctx = await setupTest();

  const requested: string[] = [];

  const answerRequest = (request: Request): Response => {
    const path = new URL(request.url).pathname;

    requested.push(path);

    return new Response('', { headers: { 'content-type': 'text/plain' } });
  };

  const remote = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: answerRequest });

  onTestFinished(() => remote.stop(true));

  const origin = `http://127.0.0.1:${String(remote.port)}`;

  const buildHTML = (prefix: string) =>
    `<p id="body-text">Hello from the mail</p>` +
    `<script>document.getElementById('body-text').textContent = 'A script ran'</script>` +
    `<script>fetch('${origin}/${prefix}/fetch', { mode: 'no-cors' })</script>` +
    `<script src="${origin}/${prefix}/script.js"></script>` +
    `<img src="${origin}/${prefix}/pixel.png">` +
    `<link rel="stylesheet" href="${origin}/${prefix}/style.css">` +
    `<style>@import url('${origin}/${prefix}/import.css'); p { background: url('${origin}/${prefix}/background.png'); }</style>` +
    `<a id="follow" href="${origin}/${prefix}/navigate">Follow this link</a>`;

  await store.approvalRows.create({
    approveLabel: 'Send email',
    choices: ['approve', 'defer', 'decline'],
    fields: { to: 'sam@example.org', subject: 'Q3 numbers', text: 'Hi Sam.' },
    html: buildHTML('card'),
    mailEdit: { subject: true },
    sentence: 'Send an email to sam@example.org about Q3 numbers.',
  });

  await ctx.openLine('Send an email to sam@example.org about Q3 numbers.');
  await ctx.waitForPage(`document.querySelector('iframe[sandbox=""]') !== null`);

  // the control: the same markup in a frame with no sandbox and no policy runs its script and
  // reaches the host for each kind of request, so a silent host after it means the card's frame held
  // each one back
  await ctx.view.evaluate(
    `(() => { const control = document.createElement('iframe'); control.id = 'control'; control.srcdoc = ${JSON.stringify(buildHTML('control'))}; document.body.append(control); })()`,
  );

  await waitFor(
    () => {
      expect(requested.toSorted()).toStrictEqual([
        '/control/background.png',
        '/control/fetch',
        '/control/import.css',
        '/control/pixel.png',
        '/control/script.js',
        '/control/style.css',
      ]);
    },
    { timeout: 8000 },
  );

  const card = await ctx.readFrameText('card');
  const control = await ctx.readFrameText('plain');

  await ctx.clickInFrame('card', '#follow');
  await ctx.waitForBlockedLink(origin);

  expect({
    cardText: card,
    controlText: control,
    cardRequests: requested.filter((path) => path.startsWith('/card/')),
  }).toStrictEqual({
    cardText: 'Hello from the mail',
    controlText: 'A script ran',
    cardRequests: [],
  });
});
