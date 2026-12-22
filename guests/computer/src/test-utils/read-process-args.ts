import { readFile, readdir } from 'node:fs/promises';

// Returns the arguments of the first running process whose command line holds every given text.
// Chromium rewrites its process title to one string of space-separated arguments, so a command
// line with no separator between arguments is split on spaces.
export async function readProcessArgs(texts: readonly string[]): Promise<string[]> {
  const entries = await readdir('/proc');

  const pids = entries.filter((name) => /^\d+$/u.test(name));

  const lines = await Promise.all(
    pids.map((pid) => readFile(`/proc/${pid}/cmdline`, 'utf8').catch(() => '')),
  );

  const line = lines.find((text) => texts.every((part) => text.includes(part)));

  if (line === undefined) {
    throw new Error(`no running process has ${texts.join(' and ')} in its command line`);
  }

  const args = line.split('\0').filter((arg) => arg !== '');

  return args.length > 1 ? args : line.split(/[ \0]/u).filter((arg) => arg !== '');
}
