import type { PlanInputs } from '../collect-screens-plan.ts';
import type { OpenedWidget, V1Layout } from '../types.ts';
import { buildMockOpenedRevision } from './build-mock-opened-revision.ts';

export interface MockPlanInputs {
  readonly widget?: Partial<OpenedWidget>;
  readonly layout?: Partial<V1Layout>;

  // what the record of the shown region says
  readonly shown?: Readonly<Record<string, unknown>>;
  readonly packages?: readonly string[];
}

// One widget with one instance, and one screen whose region main shows it.
export function buildMockPlanInputs(given: MockPlanInputs = {}): PlanInputs {
  return {
    source: {
      deviceNames: new Map([['hall', 'Hallway tablet']]),
      layouts: [
        {
          deviceID: 'hall',
          saved: null,
          atMs: 3000,
          sequence: 8,
          regions: [{ region: 'main', sequence: 9 }],
          ...given.layout,
        },
      ],
      records: new Map([
        [
          8,
          {
            payload: {
              layout: {
                columns: ['1fr'],
                rows: ['1fr'],
                regions: [{ name: 'main', column: 1, row: 1, columnSpan: 1, rowSpan: 1 }],
              },
            },
          },
        ],
        [9, { payload: given.shown ?? { instance: 'jetty', until: null } }],
      ]),
      packages: given.packages ?? [],
      erasingProjects: 0,
      rowCounts: new Map(),
    },
    widgets: [
      {
        widgetID: 'tide',
        publishedRevision: null,
        isRetired: false,
        revisions: [buildMockOpenedRevision()],
        instances: [
          { instanceID: 'jetty', isRetired: false, state: { name: 'Jetty', inputs: {} } },
        ],
        contents: new Map([['blob-1', new Uint8Array([1])]]),
        ...given.widget,
      },
    ],
    endedAtMs: 5000,
    actorID: 'assistant',
  };
}
