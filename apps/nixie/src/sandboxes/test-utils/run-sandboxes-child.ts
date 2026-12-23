// The kill test's nixie process. cut: write the desk's profile on the old image, start on the new
// one, and die at the armed point of the image change. resume: start on the new image, wait until one
// sandbox is left, on that image, open the desk, and print the profile and notes.
import { waitFor } from '@zgeoff/testing';
import { CUT_POINTS, RUNTIME_NAMES, startSandboxesHost } from './start-sandboxes-host.ts';

// Inside each lane's limit, so an image change that never ends fails with its notes.
const changeLimitMs = { docker: 5000, imp: 30_000 } as const;

const [mode = '', runtimeArg = '', dataPath = '', image = '', nextImage = '', point = ''] =
  process.argv.slice(2);

const runtimeName = RUNTIME_NAMES.find((candidate) => candidate === runtimeArg);

if (runtimeName === undefined) {
  throw new Error(`no runtime is named ${runtimeArg}`);
}

if (mode === 'cut') {
  const cutAt = CUT_POINTS.find((candidate) => candidate === point);

  if (cutAt === undefined) {
    throw new Error(`no cut point is named ${point}`);
  }

  const before = await startSandboxesHost(runtimeName, dataPath, image, null);

  await before.writeProfile('signed in');
  await before.stop();

  await startSandboxesHost(runtimeName, dataPath, nextImage, cutAt);

  // The files move with nobody opening the desk, and the armed point kills this process.
  await waitFor(() => Promise.reject(new Error('nixie still runs')), {
    timeoutMs: changeLimitMs[runtimeName],
    label: `the image change to reach ${cutAt}`,
  });
}

if (mode === 'resume') {
  const started = await startSandboxesHost(runtimeName, dataPath, image, null);

  const wanted = `studio.desk ready ${image}`;

  const notes = await waitFor(
    async () => {
      const found = await started.readNotes();

      if (found.length !== 1 || found[0] !== wanted) {
        throw new Error(JSON.stringify(found));
      }

      return found;
    },
    { timeoutMs: changeLimitMs[runtimeName], label: 'the image change to leave one note' },
  );

  const profile = await started.readProfile();

  await started.stop();

  console.log(JSON.stringify({ profile, notes }));
}
