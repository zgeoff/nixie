import { afterAll, beforeEach } from 'bun:test';
import { stopSharedImpd, stopSharedImpdOfEarlierFile } from './stop-shared-impd';

// It imports nothing that loads @impz/testing, because every test file of the repo loads it. A run
// of one worker, as the heavy lane's, runs this afterAll only after its last file.
beforeEach(stopSharedImpdOfEarlierFile);
afterAll(stopSharedImpd);
