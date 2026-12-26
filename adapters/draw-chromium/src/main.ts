import { runDrawGuest } from './run-draw-guest.ts';

process.exitCode = await runDrawGuest(process.argv.at(2));
