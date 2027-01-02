import type { ReactNode } from 'react';
import { useState } from 'react';
import {
  ActionMenu,
  Badge,
  Icon,
  List,
  Notice,
  Pressable,
  Row,
  RowToggle,
  TickBox,
} from '../../src/index.ts';

export default function RowSection(): ReactNode {
  const [isOpen, setOpen] = useState(true);
  const [isTicked, setTicked] = useState(true);

  return (
    <List aria-label="Garden">
      <Row
        title={<a href="#row">Greenhouse</a>}
        titleLevel={3}
        mark={<Badge tone="pink">Needs water</Badge>}
        facts="Tomatoes, peppers and basil · opened this morning"
        end={
          <ActionMenu
            label="Greenhouse actions"
            items={[{ label: 'Rename', onSelect: () => {} }]}
          />
        }
        linkArea="row"
      />
      <Row
        lead={<TickBox label="Pick the herb bed" isTicked={isTicked} onTick={setTicked} />}
        title={
          <a href="#row">
            The herb bed by the back door, which gets the sun from noon until the evening
          </a>
        }
        facts="Rosemary, thyme and a mint that will not stay in its pot"
        linkArea="row"
      />
      <Row
        lead={<Icon name="download" size="24" />}
        title="Watering can"
        facts="Hardware shop · 2 April"
        end={
          <>
            <Pressable kind="plain" size="small" label="Edit" />
            <Pressable kind="sky" size="small" label="Use again" />
          </>
        }
      />
      <Row
        title={<a href="#row">Compost bin</a>}
        mark={<Badge tone="plain">Current</Badge>}
        end="£1,234.00"
      />
      <Row
        title={
          <RowToggle isOpen={isOpen} onToggle={setOpen}>
            Shed
          </RowToggle>
        }
        facts="Opens in place"
        end="3 tools"
        linkArea="row"
      >
        {isOpen ? <Notice tone="plain">A spade, a fork and a hoe.</Notice> : null}
      </Row>
      <Row title="Tool rack" facts="What hangs on it">
        <List aria-label="Tools on the rack" density="compact">
          <Row title="Spade" />
          <Row title="Fork" />
        </List>
      </Row>
      <Row title="averylongfilenamewithnospacesinitthatcannotbreakanywhereatall.json" end="4 kB" />
    </List>
  );
}
