import { onTestFinished } from 'bun:test';

export interface StubIntersectionObserver {
  // tells every observer of the target that it moved into view or out of it, with the share of the
  // target that shows; the share is 1 in view and 0 out of view unless the test gives one
  readonly setIntersecting: (
    target: Element,
    isIntersecting: boolean,
    intersectionRatio?: number,
  ) => void;
}

interface StubObserver extends IntersectionObserver {
  readonly targets: Set<Element>;
  readonly emit: (target: Element, isIntersecting: boolean, intersectionRatio: number) => void;
}

// happy-dom's IntersectionObserver never calls back, because happy-dom lays nothing out.
export function registerStubIntersectionObserver(): StubIntersectionObserver {
  const original = globalThis.IntersectionObserver;

  const observers = new Set<StubObserver>();

  Reflect.set(globalThis, 'IntersectionObserver', createStubObserver.bind(null, observers));

  onTestFinished(() => {
    globalThis.IntersectionObserver = original;
  });

  return {
    setIntersecting: (target, isIntersecting, intersectionRatio = isIntersecting ? 1 : 0) => {
      for (const observer of observers) {
        if (observer.targets.has(target)) {
          observer.emit(target, isIntersecting, intersectionRatio);
        }
      }
    },
  };
}

function createStubObserver(
  observers: Set<StubObserver>,
  onIntersect: IntersectionObserverCallback,
): StubObserver {
  const targets = new Set<Element>();

  const observer: StubObserver = {
    root: null,
    rootMargin: '0px',
    scrollMargin: '0px',
    thresholds: [0],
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
    takeRecords: () => [],
    emit: (target, isIntersecting, intersectionRatio) => {
      onIntersect([buildEntry(target, isIntersecting, intersectionRatio)], observer);
    },
  };

  observers.add(observer);

  return observer;
}

function buildEntry(
  target: Element,
  isIntersecting: boolean,
  intersectionRatio: number,
): IntersectionObserverEntry {
  const rect = target.getBoundingClientRect();

  return {
    boundingClientRect: rect,
    intersectionRatio,
    intersectionRect: rect,
    isIntersecting,
    rootBounds: null,
    target,
    time: 0,
  };
}
