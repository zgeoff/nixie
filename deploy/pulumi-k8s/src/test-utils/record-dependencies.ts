import { spyOn } from 'bun:test';
import { runtime } from '@pulumi/pulumi';
import invariant from 'tiny-invariant';

export interface RecordedDependencies {
  readonly of: (type: string, name: string) => string[];
  readonly all: () => string[][];
}

// records the URNs each registration sends the engine as its dependencies; call it after
// runtime.setMocks
export function recordDependencies(): RecordedDependencies {
  const monitor = runtime.getMonitor();

  invariant(monitor !== undefined, 'setMocks installs a monitor');

  const register = spyOn(monitor, 'registerResource');

  return {
    of: (type, name) =>
      register.mock.calls
        .map(([request]) => request)
        .filter((request) => request.getType() === type && request.getName() === name)
        .flatMap((request) => request.getDependenciesList()),
    all: () => register.mock.calls.map(([request]) => request.getDependenciesList()),
  };
}
