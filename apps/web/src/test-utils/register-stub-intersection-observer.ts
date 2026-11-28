import { onTestFinished } from 'bun:test';

export interface StubIntersectionObserver {
  // tells every observer of the target that it moved into view or out of it
  readonly setIntersecting: (target: Element, isIntersecting: boolean) => void;
}

interface StubObserver extends IntersectionObserver {
  readonly targets: Set<Element>;
  readonly emit: (target: Element, isIntersecting: boolean) => void;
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
    setIntersecting: (target, isIntersecting) => {
      for (const observer of observers) {
        if (observer.targets.has(target)) {
          observer.emit(target, isIntersecting);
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
    emit: (target, isIntersecting) => {
      onIntersect([buildEntry(target, isIntersecting)], observer);
    },
  };

  observers.add(observer);

  return observer;
}

function buildEntry(target: Element, isIntersecting: boolean): IntersectionObserverEntry {
  const rect = target.getBoundingClientRect();

  return {
    boundingClientRect: rect,
    intersectionRatio: isIntersecting ? 1 : 0,
    intersectionRect: rect,
    isIntersecting,
    rootBounds: null,
    target,
    time: 0,
  };
}
