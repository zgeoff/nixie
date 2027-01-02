import type { ReactNode } from 'react';
import { PressLink } from '../links/press-link.ts';
import { useWebModules } from './use-web-modules.ts';

// Goes to the page that connects accounts. It draws nothing in a build that has no such page.
export function AccountsLink(): ReactNode {
  const page = useWebModules().find((module) => module.AccountControls !== undefined)?.settings;

  return page === undefined ? null : (
    <PressLink kind="plain" label={page.label} size="medium" to={page.to} />
  );
}
