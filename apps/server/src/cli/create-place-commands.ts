import invariant from 'tiny-invariant';
import type { CLIFlags, CLIIO, Command, HostTransport } from '../types';

export function createPlaceCommands(host: HostTransport): readonly (readonly [string, Command])[] {
  return [
    ['places list', (flags, io) => runPlacesList(host, flags, io)],
    ['places mark-known', (flags, io) => runPlaceMark(host, flags, io)],
    ['places unmark', (flags, io) => runPlaceUnmark(host, flags, io)],
  ];
}

async function runPlacesList(host: HostTransport, flags: CLIFlags, io: CLIIO): Promise<number> {
  const socketPath = await host.resolveSocketPath(flags.config);

  const listed = await host.sendHostRequest(socketPath, 'places list', (client) =>
    client.places.list(),
  );

  io.print(JSON.stringify(listed));

  return 0;
}

// A destination that a place holds already changes nothing, and the command prints that place.
async function runPlaceMark(host: HostTransport, flags: CLIFlags, io: CLIIO): Promise<number> {
  const destination = flags.destination;
  const name = flags.name;

  invariant(destination !== undefined, 'the CLI parser requires a destination');

  const socketPath = await host.resolveSocketPath(flags.config);

  const marked = await host.sendHostRequest(socketPath, 'places mark-known', (client) =>
    client.places.markKnown({ destination, ...(name === undefined ? {} : { name }) }),
  );

  io.print(JSON.stringify(marked.place));

  return 0;
}

async function runPlaceUnmark(host: HostTransport, flags: CLIFlags, io: CLIIO): Promise<number> {
  const placeID = flags.placeID;

  invariant(placeID !== undefined, 'the CLI parser requires a place ID');

  const socketPath = await host.resolveSocketPath(flags.config);

  const unmarked = await host.sendHostRequest(socketPath, 'places unmark', (client) =>
    client.places.unmark({ placeID }),
  );

  io.print(JSON.stringify(unmarked));

  return 0;
}
