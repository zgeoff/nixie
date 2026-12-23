// The kill test's nixie process. cut: write the desk's profile on the old image, start on the new
// one, and die at the armed point of the image change. resume: start on the new image, wait until one
// sandbox is left, on that image, open the desk, and print the profile and notes.
import { CUT_POINTS, RUNTIME_NAMES, startSandboxesHost } from './start-sandboxes-host.ts';

const checkMs = 20;

// About 5 s on Docker and 30 s on imp, inside each lane's limit, so an image change that never ends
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

  await startSandboxesHost(runtimeName, dataPath, nextImage, cutAt);

  // The files move with nobody opening the desk, and the armed point kills this process.
  await Bun.sleep(checkMs * checksOn[runtimeName]);

  throw new Error(`the image change never reached ${cutAt}`);
}

if (mode === 'resume') {
  const started = await startSandboxesHost(runtimeName, dataPath, image, null);

  const wanted = `studio.desk ready ${image}`;

  let notes = await started.readNotes();

  let checked = 0;

  while (notes.length !== 1 || notes[0] !== wanted) {
    checked += 1;

    if (checked > checksOn[runtimeName]) {
      throw new Error(`the image change never left one note: ${JSON.stringify(notes)}`);
    }

    await Bun.sleep(checkMs);

    notes = await started.readNotes();
  }

  const profile = await started.readProfile();

  await started.stop();

  console.log(JSON.stringify({ profile, notes }));
}
