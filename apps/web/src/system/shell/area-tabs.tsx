import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { css } from '../../styled-system/css';
import { SlippedName } from '../design/slipped-name/slipped-name.tsx';
import type { NavArea } from '../modules/types.ts';
import type { Section } from './build-navigation.ts';

const symbols: Record<NavArea, string> = {
  Yap: 'M20 14a4 4 0 0 1-4 4H9l-6 3 1-6V8a4 4 0 0 1 4-4h8a4 4 0 0 1 4 4z M8 10h8 M8 14h4',
  Gossip: 'M2 13h5l3-9 4 16 3-7h5',
  Brain: 'M6 4h12a2 2 0 0 1 2 2v14H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2 M8 4v16 M12 9h4 M12 13h3',
  Stuff: 'M3 7V5h7l3 3h8v11H3z M3 10h18',
  Friends: 'M5 20v-1a6 5 0 0 1 12 0v1 M11 4a3.5 3.5 0 1 0 .01 0 M17 5q6 3 0 6 M19 15q3 1 3 5',
  Tinker: 'M3 6h4m4 0h10M3 12h10m4 0h4M3 18h6m4 0h8M7 4h4v4H7zM13 10h4v4h-4zM9 16h4v4H9z',
};

const tabs = css({
  display: 'flex',
  alignItems: 'stretch',
  backgroundColor: 'canvas',
  position: { base: 'fixed', md: 'static' },
  bottom: '0',
  insetInline: '0',
  flex: '1',
  minWidth: '0',
  paddingBottom: { base: 'env(safe-area-inset-bottom)', md: '0' },
  height: { base: 'calc(3.75rem + env(safe-area-inset-bottom))', md: 'full' },
  gap: { md: '1', xl: '3' },
  paddingInlineEnd: '2',
  borderTopWidth: { base: '1px', md: '0' },
  borderColor: 'border',
  overflowX: 'auto',
});

const tab = css({
  flex: { base: '1', md: '0 0 auto' },
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  fontFamily: 'name',
  fontWeight: 'semibold',
  fontSize: 'clamp(0.625rem,3vw,0.8125rem)',
  color: 'text',
  _focusVisible: { outlineOffset: '-3px', borderRadius: 'block' },
  '& svg': { display: { base: 'block', md: 'none', lg: 'block' } },
  _hover: { color: 'link' },
});

interface AreaTabsProps {
  readonly areas: readonly Section[];
  readonly active: NavArea | undefined;
}

export function AreaTabs(props: AreaTabsProps): ReactNode {
  return (
    <nav aria-label="Main" className={tabs}>
      {props.areas.map((section) => (
        <Link
          key={section.label}
          to={section.label === 'Tinker' ? '/tinker' : section.to}
          activeOptions={{ exact: true }}
          className={tab}
          data-selected={props.active === section.label ? true : undefined}
          aria-current={props.active === section.label ? 'location' : undefined}
        >
          <SlippedName active={props.active === section.label}>
            <svg
              aria-hidden="true"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d={symbols[section.label]} />
            </svg>
            {section.label}
          </SlippedName>
        </Link>
      ))}
    </nav>
  );
}
