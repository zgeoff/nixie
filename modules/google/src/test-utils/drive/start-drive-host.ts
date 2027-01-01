import invariant from 'tiny-invariant';
import { z } from 'zod';
import type { GoogleOptions } from '../../types.ts';
import { startGoogleHost } from '../start-google-host.ts';
import type { SeededFile } from './types.ts';

const foundFile = z.object({ fileID: z.string(), name: z.string() });
const foundFiles = z.object({ files: z.array(foundFile) });

// A host with one connected account, whose Drive a test fills.
export async function startDriveHost(changed: Partial<GoogleOptions> = {}) {
  const host = await startGoogleHost(changed);

  const address = 'robin@library.example';

  await host.setClient();

  const accountID = await host.connect(
    { subject: '1001', address },
    { leftOut: ['gmail', 'calendar', 'calendar-list'] },
  );

  const drive = host.google.drive;

  // Has nixie find a file by its whole name, and returns nixie's ID of it.
  const readFileID = async (name: string) => {
    const result = await host.act('google.drive-search', { query: name });

    invariant(result.kind === 'done', `the search ended: ${JSON.stringify(result)}`);

    const found = foundFiles.parse(result.value).files.find((file) => file.name === name);

    invariant(found !== undefined, `${name} is found`);

    return found.fileID;
  };

  return {
    ...host,
    address,
    accountID,
    drive,
    readFileID,

    // Puts a file in the Drive and has nixie find it. id is Google's, and fileID is nixie's.
    showFile: async (file: SeededFile = {}) => {
      const id = drive.seed(address, file);

      const fileID = await readFileID(drive.getFile(address, id).name);

      return { id, fileID };
    },
    getFile: (id: string) => drive.getFile(address, id),
    readText: (id: string) => drive.readText(address, id),
    changeFile: (id: string, changes: Parameters<typeof drive.change>[2]) => {
      drive.change(address, id, changes);
    },

    // The writes that reached Google, in order.
    listWrites: () =>
      host.google.requests
        .filter((request) => request.address.includes('/drive/v3/') && request.method !== 'GET')
        .map(
          (request) =>
            `${request.method} ${request.address.replace('https://www.googleapis.com', '')}`,
        ),

    // The answer to the first request of a method never comes: Google never heard it, or did what it asks.
    loseAnswerTo: (method: string, when: 'after' | 'before' = 'after') => {
      const lost = { count: 0 };

      host.google.hooks.isSilent = (request, at) => {
        const isLost = request.method === method && at === when && lost.count === 0;

        lost.count += isLost ? 1 : 0;

        return isLost;
      };
    },

    // Runs once, just before Google answers the next request that fits.
    runBefore: (method: string, part: string, work: () => void) => {
      const done = { count: 0 };

      host.google.hooks.onRequest = (request) => {
        if (done.count === 0 && request.method === method && request.address.includes(part)) {
          done.count += 1;

          work();
        }

        return Promise.resolve();
      };
    },
  };
}
