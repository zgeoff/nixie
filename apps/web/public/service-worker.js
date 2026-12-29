// The service worker shows each push as a notice and opens the app on its link when you tap it. A
// push holds a text, a link, whether it is loud, and at times a tag.

const noticeTag = 'nixie-notice';

globalThis.addEventListener('install', () => {
  globalThis.skipWaiting();
});

globalThis.addEventListener('activate', (event) => {
  event.waitUntil(globalThis.clients.claim());
});

globalThis.addEventListener('push', (event) => {
  const notice = event.data === null ? null : event.data.json();

  if (notice === null) {
    return;
  }

  // The same tag makes a quiet notice replace the one on screen, and renotify makes a loud one alert.
  // A ring's link names its call, and the ring takes a tag of its own, so no notice replaces it. A
  // message brings its own tag.
  event.waitUntil(
    globalThis.registration.showNotification('nixie', {
      body: notice.text,
      tag: notice.tag ?? pickTag(notice.link),
      icon: '/icons/icon-192.png',
      badge: '/icons/icon-192.png',
      renotify: notice.isLoud,
      silent: !notice.isLoud,
      data: { link: notice.link },
    }),
  );
});

function pickTag(link) {
  const ring = new URL(link).searchParams.get('ring');

  return ring === null ? noticeTag : `nixie-ring-${ring}`;
}

globalThis.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(openLink(event.notification.data.link));
});

async function openLink(link) {
  // A forced reload leaves a window uncontrolled, and the browser refuses to navigate it from here.
  const windows = await globalThis.clients.matchAll({ type: 'window' });
  const target = windows.find((window) => new URL(window.url).origin === new URL(link).origin);

  if (target === undefined) {
    await globalThis.clients.openWindow(link);

    return;
  }

  const navigated = await target.navigate(link);

  await (navigated ?? target).focus();
}
