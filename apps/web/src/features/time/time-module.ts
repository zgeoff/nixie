import type { WebModule } from '../../system/modules/types.ts';

// The clock nixie goes by. It has no page: a card offers its times in this zone.
export const timeModule: WebModule<'time'> = {
  name: 'time',
  timerTriggers: ['time.at', 'time.repeats'],
  readZone: async (read) => {
    const time = await read('time.now', {});

    return time.timeZone;
  },
};
