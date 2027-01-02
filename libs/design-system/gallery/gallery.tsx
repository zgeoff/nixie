import type { ComponentType, ReactNode } from 'react';
import { css } from '../src/styled-system/css';

const pageStyles = css({
  fontFamily: 'words',
  lineHeight: '1.5',
  overflowWrap: 'anywhere',
});

const indexStyles = css({
  columnGap: '4',
  display: 'flex',
  flexWrap: 'wrap',
  padding: '4',
  '& a': { alignItems: 'center', display: 'inline-flex', minHeight: '44px', textStyle: 'menuItem' },
});

const nameStyles = css({ paddingInline: '4', paddingTop: '6', textStyle: 'listTitle' });

// The reset sets the border colour on the page, so each theme sets it again for what it holds.
const themeStyles = css({
  '--global-color-border': '{colors.border}',
  backgroundColor: 'canvas',
  color: 'text',
  paddingBlock: '6',
  paddingInline: { base: '4', md: '6' },
});

interface GalleryProps {
  readonly sections: readonly {
    readonly name: string;
    readonly Section: ComponentType;
  }[];
}

export function Gallery(props: GalleryProps): ReactNode {
  return (
    <div className={pageStyles}>
      <nav aria-label="Parts" className={indexStyles}>
        {props.sections.map((section) => (
          <a href={`#${section.name}`} key={section.name}>
            {section.name}
          </a>
        ))}
      </nav>
      {props.sections.map((section) => (
        <div data-part={section.name} id={section.name} key={section.name}>
          <h2 className={nameStyles}>{section.name}</h2>
          <div className={themeStyles} data-theme="light">
            <section.Section />
          </div>
          <div className={themeStyles} data-theme="dark">
            <section.Section />
          </div>
        </div>
      ))}
    </div>
  );
}
