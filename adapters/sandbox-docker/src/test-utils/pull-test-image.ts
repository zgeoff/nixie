import { requireImage } from '../docker/require-image.ts';
import { TEST_IMAGE } from './constants.ts';

// CI runs this before the Docker tests, so a cold pull never counts against the first test's limit.
await requireImage('docker', TEST_IMAGE);
