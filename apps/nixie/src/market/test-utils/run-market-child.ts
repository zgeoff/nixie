// The heavy test runs this as nixie's process. It opens the market, approves the payment with a tap
// when one asks, stops at a named moment for a kill, and prints what was kept.
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Clock } from '@heynixie/kernel';
import type { Browser, FillPage, SecretKeys } from '@heynixie/secrets';
import { createStandInBrowser } from '@heynixie/secrets/test-utils';
import { systemClock } from '@zgeoff/std';
import { createFolderStorage } from '../../files/test-utils/create-folder-storage.ts';
import { startMarket } from './start-market.ts';

const [folder = '', holdAt = ''] = process.argv.slice(2);
const cardPath = join(folder, 'card.json');
const effectsPath = join(folder, 'effects.txt');
const bytesPath = join(folder, 'bytes');
const isNew = !existsSync(cardPath);

// Prints the moment and waits there for the kill.
function at(moment: string): Promise<void> {
  if (moment !== holdAt) {
    return Promise.resolve();
  }

  console.log(`at ${moment}`);

  return new Promise(() => {});
}

// Time runs fast, so a wait of many seconds passes in the test's limit. Both processes count from the
// first one's start, so a kill never sets the clock back.
const speed = 20;
const clockPath = join(folder, 'clock.txt');

if (!existsSync(clockPath)) {
  writeFileSync(clockPath, String(systemClock.now()));
}

const startMs = Number(readFileSync(clockPath, 'utf8'));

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
function takeKeys(keys: Pick<SecretKeys, 'fillPage' | 'pageChecks'>): FillPage {
  const pages = browser.openBrowser(keys.pageChecks);

  const watched: Browser = {
    readPage: async (tab) => {
      const page = await pages.readPage(tab);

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

  return (request) => keys.fillPage(request, watched);
}

const card = { ref: isNew ? '' : readFileSync(cardPath, 'utf8') };

const market = await startMarket({
  path: join(folder, 'nixie.db'),
  clock,
  outside: {
    at,
    storage: createFolderStorage(bytesPath),
    browser: { ...browser, takeKeys },
    readTexts: () => [],
    network: {
      fetch: () => Promise.reject(new Error('nobody posts here')),
      connect: () => Promise.reject(new Error('nobody opens a socket here')),
    },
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

      if (heard === 'heard: ring') {
        return Promise.resolve({
          text: '',
          calls: [
            {
              id: 'bell',
              operation: 'bells.set',
              input: { threadID: 'home', words: 'now', inSeconds: 20 },
            },
          ],
        });
      }

      if (heard === 'heard: now') {
        return Promise.resolve({
          text: '',
          calls: [{ id: 'paint', operation: 'shed.paint', input: { subject: 'leaf' } }],
        });
      }

      // A kill cut the painting, and nixie never repeats by itself what may have reached outside.
      if (heard.includes('nixie stopped after this began')) {
        return Promise.resolve({
          text: '',
          calls: [{ id: 'again', operation: 'shed.paint', input: { subject: 'leaf' } }],
        });
      }

      if (heard.startsWith('yard.fetch')) {
        return Promise.resolve({
          text: '',
          calls: [
            { id: 'pay', operation: 'purse.pay', input: { card: card.ref, tab: 't1', total: 4 } },
          ],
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
  await market.tell('home', 'ring');
}

interface Kept {
  readonly transcript: readonly string[];

  // The other thread set a bell, and painted a picture when it rang.
  readonly bells: number;
  readonly pictures: number;
  readonly storedFiles: number;
  readonly cards: readonly string[];
}

// Ends once nothing new has been kept for a while, with every payment card answered by a tap.
let before = '';
let quiet = 0;
let kept: Kept = { transcript: [], cards: [], bells: 0, pictures: 0, storedFiles: 0 };

while (quiet < 10 || kept.pictures === 0) {
  const questions = await market.readQuestions();

  for (const question of questions) {
    if (question.operation === 'purse.pay' && question.reason.kind === 'ruling') {
      await market.approveWithTap(question, card.ref, key);
    }
  }

  const transcript = await market.readTranscript('task');
  const home = await market.readTranscript('home');

  kept = {
    // A step may take one late answer or two, so how often the desk says ok varies.
    transcript: transcript.filter((line) => line !== 'ok' && line !== ''),
    bells: home.filter((line) => line === 'heard: now').length,
    pictures: home.filter((line) => line.startsWith('shed.paint: {"kind":"done"')).length,
    storedFiles: existsSync(bytesPath) ? readdirSync(bytesPath).length : 0,
    cards: questions.map((question) => `${question.operation} ${question.reason.kind}`),
  };

  const now = JSON.stringify(kept);

  quiet = now === before ? quiet + 1 : 0;
  before = now;

  await systemClock.sleep(50, new AbortController().signal);
}

await market.host.stop();

console.log(`kept ${JSON.stringify(kept)}`);
