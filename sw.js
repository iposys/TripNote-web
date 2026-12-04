/* 여정노트 서비스 워커: 앱 파일을 휴대폰에 저장해 인터넷 없이 열리게 한다. 자료(여행·사진)는 IndexedDB에 있고 여기서 다루지 않는다. */
var CACHE = 'tripnote-1.2.0';
var FILES = ['./', './index.html', './app.css', './config.js', './core.js', './db.js', './drive.js', './app.js', './privacy.html', './manifest.webmanifest', './badge.png',
  './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon-32.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf('tripnote-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

// 저장한 앱 파일 먼저(인터넷 없이도 바로), 없으면 인터넷. 인터넷도 안 되면 페이지 이동만 index.html로.
self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(caches.open(CACHE).then(function (c) {
    return c.match(req, { ignoreSearch: true }).then(function (hit) {
      if (hit) return hit;
      return fetch(req).catch(function (err) {
        if (req.mode === 'navigate') return c.match('./index.html').then(function (idx) { if (idx) return idx; throw err; });
        throw err;
      });
    });
  }));
});
