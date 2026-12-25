import type { PlanInputs } from '../collect-screens-plan.ts';
import type { OpenedWidget } from '../types.ts';
import { buildMockOpenedRevision } from './build-mock-opened-revision.ts';

export interface MockPlanInputs {
  readonly source?: Partial<PlanInputs['source']>;
  readonly widget?: Partial<OpenedWidget>;
  readonly packages?: PlanInputs['packages'];
}

// One widget with one instance, and a v1 with no screen and no package.
export function buildMockPlanInputs(given: MockPlanInputs = {}): PlanInputs {
  return {
    source: {
      screenNames: [],
      savedLayouts: [],
      erasingProjects: 0,
      rowCounts: new Map(),
      ...given.source,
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
    packages: given.packages ?? [],
    pickPackageIDs: (spec) => ({ packageID: `id of ${spec}`, fileID: `file of ${spec}` }),
    endedAtMs: 5000,
    actorID: 'assistant',
  };
}
