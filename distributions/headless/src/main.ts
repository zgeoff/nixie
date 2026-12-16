import { fakeClock } from '@heynixie/fixtures';
import { buildHeadlessCallers } from './build-headless-callers.ts';
import { startHeadless } from './start-headless.ts';

const clock = fakeClock('2030-04-08T08:00:00Z');
const server = startHeadless(clock);

const app = await server.ready;

const headless = buildHeadlessCallers(app, clock);

clock.advance(60 * 60 * 1000);

const tick = await headless.tick();
const query = await headless.caller.run((api) => api.mail.sent({}));
const report = await server.stop();

console.log(JSON.stringify({ tick, query, activity: headless.owner.activity(), report }, null, 2));
