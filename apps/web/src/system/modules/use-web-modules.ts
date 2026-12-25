import { use } from 'react';
import invariant from 'tiny-invariant';
import type { WebModule } from './types.ts';
import { WebModulesContext } from './web-modules-context.ts';

export function useWebModules(): readonly WebModule<string>[] {
  const modules = use(WebModulesContext);

  invariant(modules, 'render inside the signed-in app, which provides the modules');

  return modules;
}
