export interface Mailbox<Item> {
  readonly put: (item: Item) => void;

  // The oldest item that nobody took, once there is one.
  readonly take: () => Promise<Item>;
}

// Holds what several sources bring until the one reader takes it, in the order it came.
export function createMailbox<Item>(): Mailbox<Item> {
  const items: Item[] = [];
  const readers: ((item: Item) => void)[] = [];

  return {
    put: (item) => {
      const reader = readers.shift();

      if (reader === undefined) {
        items.push(item);
      } else {
        reader(item);
      }
    },
    take: () => {
      const [first] = items;

      if (first === undefined) {
        return new Promise((resolve) => {
          readers.push(resolve);
        });
      }

      items.shift();

      return Promise.resolve(first);
    },
  };
}
