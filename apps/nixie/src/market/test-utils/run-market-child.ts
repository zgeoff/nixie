// The heavy test runs this as nixie's process. It opens the market, approves the payment with a tap
// when one asks, stops at a named moment for a kill, and prints what was kept.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Clock } from '@heynixie/kernel';
import type { Browser, PageChecks } from '@heynixie/secrets';
import { createStandInBrowser } from '@heynixie/secrets/test-utils';
import { systemClock } from '@zgeoff/std';
import { startMarket } from './start-market.ts';

const [folder = '', holdAt = ''] = process.argv.slice(2);
const cardPath = join(folder, 'card.json');
const effectsPath = join(folder, 'effects.txt');
const isNew = !existsSync(cardPath);

// Prints the moment and waits there for the kill.
function at(moment: string): Promise<void> {
  if (moment !== holdAt) {
    return Promise.resolve();
  }

  console.log(`at ${moment}`);

  return new Promise(() => {});
}

// Time runs fast, so a wait of many seconds passes in the test's limit.
const speed = 20;
const startMs = systemClock.now();

const clock: Clock = {
  now: () => Math.round(startMs + (systemClock.now() - startMs) * speed),
  sleep: (durationMs, signal) => systemClock.sleep(durationMs / speed, signal),
};

const browser = createStandInBrowser();

browser.goTo('t1', {
  origin: 'https://shop.test',
  text: 'Paid with {E4}',
  beforeTyping: () => {
    appendFileSync(effectsPath, 'paid\n');
  },
});

// The kill in the attempt comes once the shop has the card.
function openBrowser(checks: PageChecks): Browser {
  const opened = browser.openBrowser(checks);

  return {
    readPage: async (tab) => {
      const page = await opened.readPage(tab);

      return page === null
        ? null
        : {
            origin: page.origin,
            left: page.left,
            cardGone: page.cardGone,
            type: async (request) => {
              const report = await page.type(request);

              await at('in-payment');

              return report;
            },
          };
    },
  };
}

const card = { ref: isNew ? '' : readFileSync(cardPath, 'utf8') };

const market = await startMarket({
  path: join(folder, 'nixie.db'),
  clock,
  outside: {
    at,
    browser: { ...browser, openBrowser },
    readTexts: () => [],
    post: () => Promise.resolve('posted'),
    readPage: (page) => {
      appendFileSync(effectsPath, 'read\n');

      return Promise.resolve(`The page ${page}`);
    },
    model: (transcript) => {
      const heard = transcript.at(-1) ?? '';

      if (heard === 'heard: go') {
        return Promise.resolve({
          text: '',
          calls: [{ id: 'read', operation: 'yard.fetch', input: { page: 'beans' } }],
        });
      }

      if (heard.startsWith('yard.fetch')) {
        return Promise.resolve({
          text: '',
          calls: [{ id: 'pay', operation: 'till.pay', input: { card: card.ref, tab: 't1' } }],
        });
      }

      return Promise.resolve({ text: 'ok' });
    },
  },
});

// oxlint-disable-next-line eslint/no-restricted-properties -- stands in for the key a tap gives
const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), 'AES-GCM', true, [
  'encrypt',
  'decrypt',
]);

if (isNew) {
  await market.allowEverything();
  await market.openThreads();

  card.ref = await market.addLockedCard('4000001234567899', key);

  writeFileSync(cardPath, card.ref);

  await market.tell('task', 'go');
}

interface Kept {
  readonly transcript: readonly string[];
  readonly cards: readonly string[];
}

// Ends once nothing new has been kept for a while, with every payment card answered by a tap.
let before = '';
let quiet = 0;
let kept: Kept = { transcript: [], cards: [] };

while (quiet < 10) {
  const questions = await market.readQuestions();

  for (const question of questions) {
    if (question.operation === 'till.pay' && question.reason.kind === 'ruling') {
      await market.approveWithTap(question, card.ref, key);
    }
  }

  const transcript = await market.readTranscript('task');

  kept = {
    // A step may take one late answer or two, so how often the desk says ok varies.
    transcript: transcript.filter((line) => line !== 'ok' && line !== ''),
    cards: questions.map((question) => `${question.operation} ${question.reason.kind}`),
  };

  const now = JSON.stringify(kept);

  quiet = now === before ? quiet + 1 : 0;
  before = now;

  await systemClock.sleep(50, new AbortController().signal);
}

await market.host.stop();

console.log(`kept ${JSON.stringify(kept)}`);
