import { css, cva, cx } from '@heynixie/styled-system';
import type { ComponentProps, MouseEvent } from 'react';
import { match } from 'ts-pattern';
import { focusRingStyles } from '../focus-ring/focus-ring-styles.ts';
import { PictureBlock } from '../picture-block/picture-block.tsx';

export type MenuPlace =
  | 'connections'
  | 'conversation'
  | 'devices'
  | 'files'
  | 'gallery'
  | 'memory'
  | 'moments'
  | 'notebook'
  | 'permissions'
  | 'reminders'
  | 'schedule'
  | 'spending'
  | 'tasks';

interface MenuEntry {
  readonly name: string;
  readonly place: MenuPlace;
}

type GroupName = 'Brain' | 'Setup' | 'Stuff' | 'Work';

const groups: readonly {
  readonly entries: readonly MenuEntry[];
  readonly name: GroupName;
}[] = [
  {
    entries: [
      { name: 'Tasks', place: 'tasks' },
      { name: 'Reminders', place: 'reminders' },
      { name: 'Schedule', place: 'schedule' },
    ],
    name: 'Work',
  },
  {
    entries: [
      { name: 'Memory', place: 'memory' },
      { name: 'Moments', place: 'moments' },
      { name: 'Notebook', place: 'notebook' },
    ],
    name: 'Brain',
  },
  {
    entries: [
      { name: 'Gallery', place: 'gallery' },
      { name: 'Files', place: 'files' },
    ],
    name: 'Stuff',
  },
  {
    entries: [
      { name: 'Permissions', place: 'permissions' },
      { name: 'Spending', place: 'spending' },
      { name: 'Connections', place: 'connections' },
      { name: 'Devices and sign-in', place: 'devices' },
    ],
    name: 'Setup',
  },
];

const menuStyles = css({ display: 'flex', flexDirection: 'column', gap: '22', width: '[200px]' });

const headingStyles = css({
  alignItems: 'center',
  color: 'text.muted',
  display: 'flex',
  gap: '12',
  height: '28',
  textStyle: 'menuGroup',
});

export interface MenuProps extends Omit<
  ComponentProps<'nav'>,
  'children' | 'className' | 'onSelect' | 'style'
> {
  readonly onSelect: (place: MenuPlace) => void;
  readonly selected: MenuPlace;
}

export function Menu(props: MenuProps) {
  const { onSelect, selected, ...navProps } = props;

  return (
    <nav aria-label="Main" {...navProps} className={menuStyles}>
      <MenuLink
        entry={{ name: 'Conversation', place: 'conversation' }}
        level="top"
        onSelect={onSelect}
        selected={selected}
      />
      {groups.map((group) => (
        <div key={group.name}>
          <div className={headingStyles}>
            <GroupPicture name={group.name} />
            <span id={`menu-${group.name}`}>{group.name}</span>
          </div>
          <ul aria-labelledby={`menu-${group.name}`}>
            {group.entries.map((entry) => (
              <li key={entry.place}>
                <MenuLink entry={entry} level="group" onSelect={onSelect} selected={selected} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

const linkStyles = cva({
  base: {
    _hoverable: {
      _hover: {
        textDecorationLine: 'underline',
        textDecorationThickness: '[1.5px]',
        textUnderlineOffset: '[4px]',
      },
    },
    alignItems: 'center',
    borderRadius: 'block',
    color: 'text',
    display: 'flex',
    height: '30',
    textDecorationLine: 'none',
    whiteSpace: 'nowrap',
  },
  variants: {
    isSelected: { false: {}, true: {} },
    level: { group: {}, top: { width: '[fit-content]' } },
  },
  compoundVariants: [
    { css: { paddingLeft: '36', textStyle: 'menuItem' }, isSelected: false, level: 'group' },
    { css: { fontWeight: '[500]', textStyle: 'menuPlace' }, isSelected: false, level: 'top' },
    { css: { paddingLeft: '22' }, isSelected: true, level: 'group' },
  ],
});

// the current place is an outline whose fill has slipped, one pixel over its row on each side
const selectedStyles = css({
  display: 'inline-block',
  flexShrink: 0,
  marginBlock: '[-1px]',
  position: 'relative',
});

const selectedFillStyles = css({
  backgroundColor: 'bg.slip',
  borderRadius: 'block',
  height: 'full',
  left: '6',
  position: 'absolute',
  top: '6',
  width: 'full',
});

const selectedNameStyles = css({
  alignItems: 'center',
  borderColor: 'border.slip',
  borderRadius: 'block',
  borderStyle: 'solid',
  borderWidth: 'thin',
  boxShadow: '[inset 0 0 0 0.75px {colors.border.slip}]',
  display: 'flex',
  height: '32',
  paddingLeft: '[13px]',
  paddingRight: '[15px]',
  position: 'relative',
  textStyle: 'menuPlace',
});

interface MenuLinkProps {
  readonly entry: MenuEntry;
  readonly level: 'group' | 'top';
  readonly onSelect: MenuProps['onSelect'];
  readonly selected: MenuPlace;
}

function MenuLink(props: MenuLinkProps) {
  const isSelected = props.entry.place === props.selected;

  const handleClick = (event: MouseEvent) => {
    event.preventDefault();
    props.onSelect(props.entry.place);
  };

  return (
    <a
      aria-current={isSelected ? 'page' : undefined}
      className={cx(focusRingStyles, linkStyles({ isSelected, level: props.level }))}
      href={`#${props.entry.place}`}
      onClick={handleClick}
    >
      {isSelected ? (
        <span className={selectedStyles}>
          <span aria-hidden="true" className={selectedFillStyles} />
          <span className={selectedNameStyles}>{props.entry.name}</span>
        </span>
      ) : (
        props.entry.name
      )}
    </a>
  );
}

const pictureStyles = css({ flexShrink: 0, height: '18', overflow: 'visible', width: '24' });

interface GroupPictureProps {
  readonly name: GroupName;
}

function GroupPicture(props: GroupPictureProps) {
  return (
    <svg aria-hidden="true" className={pictureStyles} viewBox="0 0 24 18">
      {match(props.name)
        .with('Work', () => (
          <>
            <PictureBlock border={2} height={9} radius={2.88} tone="sky" width={24} x={0} y={9} />
            <PictureBlock
              border={2}
              dark={{ height: 9, radius: 4.5, width: 9, x: 7.5 }}
              height={10}
              radius={5}
              tone="blank"
              width={10}
              x={7}
              y={0}
            />
          </>
        ))
        .with('Brain', () => (
          <>
            <PictureBlock border={2} height={9} radius={2.88} tone="blank" width={24} x={0} y={9} />
            <PictureBlock
              border={2}
              dark={{ height: 8 }}
              height={9}
              radius={2.88}
              tone="yellow"
              width={16}
              x={4}
              y={1}
            />
          </>
        ))
        .with('Stuff', () => (
          <>
            <PictureBlock
              border={2}
              dark={{ width: 13 }}
              height={16}
              radius={4.8}
              tone="blank"
              width={15}
              x={0}
              y={2}
            />
            <PictureBlock
              border={2}
              dark={{ height: 9, width: 9, x: 15, y: 9 }}
              height={10}
              radius={3.2}
              tone="sky"
              width={11}
              x={13}
              y={8}
            />
          </>
        ))
        .with('Setup', () => (
          <>
            <PictureBlock height={3} radius={2} tone="bare" width={14} x={10} y={7.5} />
            <PictureBlock height={6} radius={1} tone="bare" width={3} x={19} y={9} />
            <PictureBlock border={2} height={14} radius={7} tone="blank" width={14} x={0} y={2} />
          </>
        ))
        .exhaustive()}
    </svg>
  );
}
