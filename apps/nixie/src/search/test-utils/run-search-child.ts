// The heavy test runs this as nixie's process and kills it once it prints. Each mode stops at one
// point in search's work: a note found by meaning, held while it encodes, or found then forgotten.
import { buildScriptedEncoder } from './build-scripted-encoder.ts';
import { startSearchHost } from './start-search-host.ts';

const checkGapMs = 10;
const [mode = '', dataPath = ''] = process.argv.slice(2);
const documents = mode === 'held' ? 'held' : 'encode';
const scripted = buildScriptedEncoder({ documents });

const started = await startSearchHost({ dataPath, encoder: scripted.encoder });
const note = await started.write('The boiler service is booked for the 14th');

if (mode === 'held') {
  await scripted.waitForHeldDocument();
} else {
  let found = await started.readNoteHits('heating');

  while (found.hits.length === 0 || found.mode !== 'hybrid') {
    await Bun.sleep(checkGapMs);

    found = await started.readNoteHits('heating');
  }
}

if (mode === 'forgotten') {
  await started.forget(note);
}

console.log(JSON.stringify({ mode, note }));

await new Promise(() => {});
