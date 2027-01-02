import { css } from '@heynixie/design-system/css';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';
import { useWebModules } from '../modules/use-web-modules.ts';
import type { Section } from './build-navigation.ts';

const links = css({
  display: 'flex',
  flexDirection: 'column',
  gap: '1',
  minHeight: '0',
  height: 'full',
  overflowY: 'auto',
  scrollbarWidth: 'thin',
});

const link = css({
  display: 'flex',
  alignItems: 'center',
  borderRadius: 'xl',
  paddingBlock: '2',
  paddingInline: '3',
  minHeight: '11',
  color: 'text',
  _focusVisible: { outlineOffset: '-3px' },
  _currentPage: { backgroundColor: 'slip', fontWeight: 'semibold', fontFamily: 'name' },
  _hover: { backgroundColor: 'surface' },
});

const groupLabel = css({
  fontFamily: 'name',
  fontWeight: 'semibold',
  color: 'textMuted',
  fontSize: 'sm',
  marginTop: '4',
  paddingInline: '3',
});

const mobileLinks = css({
  display: { base: 'flex', md: 'none' },
  flexWrap: 'wrap',
  '@media (max-width: 29.99rem)': {
    '&:has(> a:nth-child(6))': {
      display: 'grid',
      gridTemplateColumns: 'repeat(3,minmax(0,1fr))',
      '& a': { justifyContent: 'center' },
    },
  },
  flexShrink: '0',
  paddingInline: '2',
  fontSize: 'sm',
  '& a': { paddingInline: 'clamp(5px, 2vw, 12px)', overflowWrap: 'anywhere' },
});

const heading = css({
  fontFamily: 'name',
  fontSize: 'xl',
  fontWeight: 'semibold',
  paddingInline: '3',
  marginBottom: '2',
});

interface SectionProps {
  readonly section: Section;
}

export function SectionLinks(props: SectionProps): ReactNode {
  const section = props.section;
  const modules = useWebModules();

  const provider = modules.find(
    (module) => module.area === section.label && module.Sidebar !== undefined,
  );

  const Sidebar = provider?.Sidebar;

  const entries = section.entries.filter(
    (entry) =>
      !Sidebar ||
      (entry.to !== '/' && provider?.nav?.some((item) => item.to === entry.to) !== true),
  );

  const groups = Object.entries(Object.groupBy(entries, (entry) => entry.group ?? ''));

  return (
    <nav className={links} aria-label={section.label}>
      {Sidebar ? <Sidebar /> : <div className={heading}>{section.label}</div>}
      {groups.map(([group, items]) => (
        <div key={group}>
          {group ? <div className={groupLabel}>{group}</div> : null}
          {items?.map((entry) => (
            <Link
              key={entry.to}
              to={entry.to}
              className={link}
              activeOptions={{ exact: entry.exact === true }}
            >
              {entry.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}

export function PhoneLinks(props: SectionProps): ReactNode {
  const section = props.section;

  if (section.label === 'Yap') {
    return null;
  }

  return (
    <nav className={mobileLinks} aria-label={section.label}>
      {section.label === 'Tinker' ? (
        <Link className={link} to="/tinker">
          ← Tinker
        </Link>
      ) : (
        section.entries.map((entry) => (
          <Link
            className={link}
            key={entry.to}
            to={entry.to}
            activeOptions={{ exact: entry.exact === true }}
          >
            {entry.label}
          </Link>
        ))
      )}
    </nav>
  );
}
