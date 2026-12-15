import './load-reflect-metadata';
import { toErrorFields } from '@heynixie/logger';
import invariant from 'tiny-invariant';
import type { CLIIO, Command, HostTransport } from '../types';
import { commandGroups } from './command-groups';
import { readCLIArgs } from './read-cli-args';
import type { ParsedCLIArgs } from './read-cli-args';
import { resolveSocketPath } from './resolve-socket-path';
import { sendHostRequest } from './send-host-request';

const commandNames = commandGroups.flatMap((group) => group.names);

const taskCommandNames = commandGroups
  .filter((group) => group.takesTaskID === true)
  .flatMap((group) => group.names);

export async function runCLI(argv: readonly string[], io: CLIIO): Promise<number> {
  const parsed = await readCLIArgs(argv, commandNames, taskCommandNames);

  if (parsed.kind !== 'command') {
    return printRefusal(parsed, io);
  }

  try {
    const run = await loadCommand(parsed.command);

    return await run(parsed.flags, io, parsed.args);
  } catch (error) {
    io.log('command.failed', { command: parsed.command, ...toErrorFields(error) });

    return 1;
  }
}

function printRefusal(parsed: ParsedCLIArgs, io: CLIIO): number {
  if (parsed.kind === 'invalid-flags') {
    io.print(`nixie: ${parsed.message}`);

    return 1;
  }

  io.print(`nixie has no command ${parsed.command}; it takes ${commandNames.join(', ')}`);

  return 2;
}

const host: HostTransport = { resolveSocketPath, sendHostRequest };

async function loadCommand(name: string): Promise<Command> {
  const group = commandGroups.find((candidate) => candidate.names.includes(name));

  invariant(group !== undefined, 'the CLI parser only returns a listed command');

  const commands = await group.load(host);

  const command = commands.find(([commandName]) => commandName === name);

  invariant(command !== undefined, 'a group returns each name it lists');

  return command[1];
}
