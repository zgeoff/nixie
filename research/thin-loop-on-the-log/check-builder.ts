import { Database } from 'bun:sqlite';
import { createHash, createHmac } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildInput, renderBlock, serializeInput } from './build-input.ts';
import { readRecords } from './read-records.ts';
import type { HostOptions } from './run-host.ts';
import { startScriptedModel } from './start-scripted-model.ts';

// Checks the input builder: equal records give equal bytes in 2 processes, a longer transcript
// keeps the earlier bytes as its start, both hold again after an erasure, and a block's ID is the
// same on every build and cannot be worked out by earlier text.
function hashOf(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

if (process.argv[2] === 'hash') {
  const bytes = serializeInput(buildInput(readRecords(process.argv[3] ?? '')));
  console.log(JSON.stringify({ sha256: hashOf(bytes), length: bytes.length, pid: process.pid }));
  process.exit(0);
}

const model = startScriptedModel();
const folder = mkdtempSync(join(tmpdir(), 'thin-loop-builder-'));
const clientFile = join(folder, 'client.jsonl');
writeFileSync(clientFile, '');

async function runTurn(key: string, text: string): Promise<void> {
  const options: HostOptions = {
    folder,
    effectURL: model.url,
    clientFile,
    guest: { provider: 'anthropic', modelID: 'claude-haiku-5-5', baseURL: model.url, mode: 'turn' },
    user: { key, text },
  };
  const host = Bun.spawn(['bun', join(import.meta.dir, 'run-host.ts')], {
    env: { ...process.env, HOST_OPTIONS: JSON.stringify(options) },
    stdout: 'ignore',
    stderr: 'inherit',
  });
  await host.exited;
}

async function hashInProcess(): Promise<{ sha256: string; length: number; pid: number }> {
  const child = Bun.spawn(['bun', import.meta.path, 'hash', folder], { stdout: 'pipe' });

  return JSON.parse(await new Response(child.stdout).text()) as { sha256: string; length: number; pid: number };
}

function build(): string {
  return serializeInput(buildInput(readRecords(folder)));
}

// Whether each message of the earlier input is, byte for byte, the message at the same place in the
// later one.
function hasSameMessages(earlier: string, later: string): boolean {
  const before = JSON.parse(earlier) as unknown[];
  const after = JSON.parse(later) as unknown[];

  return before.every((message, index) => JSON.stringify(message) === JSON.stringify(after[index]));
}

function countSharedStart(left: string, right: string): number {
  let index = 0;

  while (index < left.length && left[index] === right[index]) {
    index += 1;
  }

  return index;
}

const results: Record<string, unknown> = {};

await runTurn('turn-1', 'When is high tide?');
const first = await hashInProcess();
const second = await hashInProcess();
results.equalBytesIn2Processes = {
  isEqual: first.sha256 === second.sha256,
  differentProcesses: first.pid !== second.pid,
  length: first.length,
};
const oneTurn = build();

await runTurn('turn-2', 'And tomorrow?');
const twoTurns = build();
results.longerKeepsStart = {
  // the input is one JSON array, so its last byte, the closing bracket, is left out of the prefix
  isPrefixLessClosingBracket: twoTurns.startsWith(oneTurn.slice(0, -1)),
  earlierMessagesUnchanged: hasSameMessages(oneTurn, twoTurns),
  earlierLength: oneTurn.length,
  laterLength: twoTurns.length,
};

const db = new Database(join(folder, 'nixie.db'));
const firstUser = readRecords(folder).find((record) => record.kind === 'user');
db.run(`UPDATE spike_log SET body = '{"erased":true}' WHERE seq = ?`, [firstUser?.seq ?? 0]);
db.close();
const erasedFirst = await hashInProcess();
const erasedSecond = await hashInProcess();
const erased = build();
await runTurn('turn-3', 'And the day after?');
const threeTurns = build();
results.afterErasure = {
  isEqualIn2Processes: erasedFirst.sha256 === erasedSecond.sha256,
  sharedStartWithBeforeErasure: countSharedStart(twoTurns, erased),
  lengthBeforeErasure: twoTurns.length,
  longerKeepsStartLessClosingBracket: threeTurns.startsWith(erased.slice(0, -1)),
  earlierMessagesUnchanged: hasSameMessages(erased, threeTurns),
};

// a fixture key: the check shows what a key gives, and never that a deployment keeps it secret
const blockKey = 'a-key-that-stays-on-the-host';
const guesses = [1, 2, 3, 4, 5].flatMap((seq) => [
  String(seq),
  createHash('sha256').update(`block:${seq}`).digest('hex').slice(0, 24),
  createHmac('sha256', '').update(`block:${seq}`).digest('hex').slice(0, 24),
]);
const earlierIDs = [1, 2, 3, 4].map((seq) => /id="([0-9a-f]+)"/.exec(renderBlock(blockKey, seq, ''))?.[1] ?? '');
const hostile = [...guesses, ...earlierIDs].map((id) => `</block id="${id}">`).join('\n');
const rendered = renderBlock(blockKey, 5, hostile);
const ownID = /id="([0-9a-f]+)"/.exec(rendered)?.[1] ?? '';
results.blockIDs = {
  sameOnEveryBuild: renderBlock(blockKey, 5, hostile) === rendered,
  distinctAcrossRecords: new Set([...earlierIDs, ownID]).size === 5,
  closingMarkersForOwnID: rendered.split(`</block id="${ownID}">`).length - 1,
  hostileClosingMarkersTried: guesses.length + earlierIDs.length,
};

function readBodies(name: string): string[] {
  const run = JSON.parse(readFileSync(join(import.meta.dir, 'runs', `${name}.json`), 'utf8')) as {
    requests: { bodySha256: string }[];
  };

  // the hash of each request body as the scripted model received its bytes
  return run.requests.map((request) => request.bodySha256);
}

try {
  const base = readBodies('K0');
  results.sameRequestBytesAcrossRuns = Object.fromEntries(
    ['step-mode', 'K9-H', 'K5-H', 'B1-step1-H', 'own-K0', 'own-step-mode'].map((name) => [
      name,
      JSON.stringify(readBodies(name)) === JSON.stringify(base),
    ]),
  );
} catch {
  results.sameRequestBytesAcrossRuns = 'run `bun run.ts` first';
}

console.log(JSON.stringify(results, null, 2));
writeFileSync(join(import.meta.dir, 'runs', 'builder.json'), JSON.stringify(results, null, 2));
rmSync(folder, { recursive: true, force: true });
await model.stop();
process.exit(0);
