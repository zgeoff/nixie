import { onTestFinished } from 'bun:test';

export interface StubResizeObserver {
  // tells every observer of the target that its size changed
  readonly resize: (target: Element) => void;
}

interface StubObserver extends ResizeObserver {
  readonly targets: Set<Element>;
  readonly emit: () => void;
}

// happy-dom's ResizeObserver never calls back, because happy-dom lays nothing out.
export function registerStubResizeObserver(): StubResizeObserver {
  const original = globalThis.ResizeObserver;

  const observers = new Set<StubObserver>();

  Reflect.set(globalThis, 'ResizeObserver', createStubObserver.bind(null, observers));

  onTestFinished(() => {
    globalThis.ResizeObserver = original;
  });

  return {
    resize: (target) => {
      for (const observer of observers) {
        if (observer.targets.has(target)) {
          observer.emit();
        }
      }
    },
  };
}

function createStubObserver(
  observers: Set<StubObserver>,
  onResize: ResizeObserverCallback,
): StubObserver {
  const targets = new Set<Element>();

  const observer: StubObserver = {
    targets,
    observe: (target) => {
      targets.add(target);
    },
    unobserve: (target) => {
      targets.delete(target);
    },
    disconnect: () => {
      targets.clear();
    },
    emit: () => {
      onResize([], observer);
    },
  };

  observers.add(observer);

  return observer;
}
