// The kill test's nixie process. cut: write the desk's profile on the old image, start on the new
// one, and die at the armed point of the image change. resume: start on the new image, open the
// desk, wait until the clean-up leaves one note, and print the profile and notes.
import { CUT_POINTS, RUNTIME_NAMES, startSandboxesHost } from './start-sandboxes-host.ts';

const checkMs = 20;

// About 5 s on Docker and 30 s on imp, inside each lane's limit, so a clean-up that never ends
// fails with its notes.
const checksOn = { docker: 250, imp: 1500 } as const;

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

  const after = await startSandboxesHost(runtimeName, dataPath, nextImage, cutAt);

  await after.readProfile();

  throw new Error(`the image change never reached ${cutAt}`);
}

if (mode === 'resume') {
  const started = await startSandboxesHost(runtimeName, dataPath, image, null);
  const profile = await started.readProfile();
  let notes = await started.readNotes();

  let checked = 0;

  while (notes.length !== 1) {
    checked += 1;

    if (checked > checksOn[runtimeName]) {
      throw new Error(`the clean-up never left one note: ${JSON.stringify(notes)}`);
    }

    await Bun.sleep(checkMs);

    notes = await started.readNotes();
  }

  await started.stop();

  console.log(JSON.stringify({ profile, notes }));
}
