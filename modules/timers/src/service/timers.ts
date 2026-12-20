import { createTimerUse } from './create-timer-use.ts';
import { createTimersService } from './create-timers-service.ts';

// The distribution turns the service on with timers.create(), and a feature claims its times with
// timers.use().
export const timers = { create: createTimersService, use: createTimerUse };
