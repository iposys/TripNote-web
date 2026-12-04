/* 여정노트 웹앱 화면. 자료는 이 휴대폰 안(IndexedDB)에 저장하고, 로그인하면 내 구글 드라이브와 맞춘다(drive.js). */
(function () {
  'use strict';
  var TN = window.TN, db = new window.TNDB('tripnote'), sync = new window.TNSync(db);
  var $app = document.getElementById('app'), $title = document.getElementById('title'), $back = document.getElementById('back');
  var $sheet = document.getElementById('sheet'), $viewer = document.getElementById('viewer'), $toast = document.getElementById('toast');
  var photoUrls = {}, depth = 0, renderSeq = 0;

  // ---------- 도우미 ----------
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function won(n) { return TN.n0(n) + '원'; }
  function toast(msg, ms) {
    $toast.textContent = msg; $toast.hidden = false;
    clearTimeout(toast.t); toast.t = setTimeout(function () { $toast.hidden = true; }, ms || 2600);
  }
  function go(hash) { depth++; location.hash = hash; }
  function replace(hash) { history.replaceState(null, '', hash); route(); }
  function fail(e) { console.error(e); toast('문제가 생겼습니다: ' + (e && e.message || e), 5000); }
  function persist() { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); }
  function photoUrl(name) {
    if (photoUrls[name]) return Promise.resolve(photoUrls[name]);
    return db.getPhoto(name).then(function (r) {
      if (!r) return '';
      photoUrls[name] = URL.createObjectURL(new Blob([r.data], { type: r.type }));
      return photoUrls[name];
    });
  }
  function fillThumbs(root) {
    Array.prototype.forEach.call(root.querySelectorAll('img[data-photo]'), function (img) {
      photoUrl(img.getAttribute('data-photo')).then(function (u) { if (u) img.src = u; else img.alt = '사진 없음'; });
    });
  }
  function save(d) { return db.saveTrip(d).then(function () { persist(); sync.schedule(); }); }

  // ---------- 구글 드라이브 맞추기 (첫 화면 카드) ----------
  function syncCard() {
    var h = '<div class="card sync" id="sync">';
    if (!sync.configured()) h += '<div class="small muted">구글 드라이브 맞추기: 설정 전 — PC와는 .tripnote 파일(가져오기·내보내기)로 주고받으세요.</div>';
    else if (!sync.state.on) h += '<div class="row"><div class="grow small"><b>구글 드라이브로 PC와 맞추기</b><br><span class="muted">내 구글 계정으로 로그인하면 PC 여정노트와 같은 여행(일정·사진·메모)을 봅니다. 여정노트가 만든 파일만 봅니다.</span></div>' +
      '<button class="btn primary" id="gsign">구글 로그인</button></div><div class="small muted"><a href="./privacy.html">개인정보 처리방침</a></div>';
    else h += '<div class="row"><div class="grow small"><b>' + esc(sync.state.email || '구글 계정') + '</b><br><span class="muted" id="slabel">' + esc(sync.label()) + '</span></div>' +
      '<button class="btn primary" id="gsync"' + (sync.busy ? ' disabled' : '') + '>맞추기</button><button class="btn" id="gmore" aria-label="맞추기 설정">⋯</button></div>';
    return h + '</div>';
  }
  function bindSync() {
    var b;
    if ((b = document.getElementById('gsign'))) b.onclick = function () {
      sync.signIn(true).then(function () { return sync.syncNow(false); }).then(afterSync).catch(function (e) { toast(e.message, 5000); });
    };
    if ((b = document.getElementById('gsync'))) b.onclick = function () { sync.syncNow(true).then(afterSync).catch(function (e) { toast(e.message, 5000); }); };
    if ((b = document.getElementById('gmore'))) b.onclick = function () {
      sheet('구글 드라이브 맞추기 · ' + (sync.state.email || ''), [
        { label: sync.state.auto ? '저장할 때 자동 맞추기 끄기' : '저장할 때 자동 맞추기 켜기', run: function () { sync.setAuto(!sync.state.auto); toast(sync.state.auto ? '자동 맞추기를 켰습니다' : '자동 맞추기를 껐습니다'); } },
        { label: '계정 바꾸기', run: function () { if (confirm('지금 계정에서 로그아웃할까요?\n다른 계정으로 로그인해 맞추면 이 휴대폰의 여행이 새 계정 드라이브에도 올라갑니다.')) { sync.signOut(); toast('[구글 로그인]으로 다른 계정에 로그인하세요', 4000); } } },
        { label: '로그아웃', cls: 'danger', run: function () { if (confirm('구글 드라이브 맞추기에서 로그아웃할까요?\n이 휴대폰의 여행과 드라이브 파일은 그대로 남습니다.')) sync.signOut(); } },
        { label: '개인정보 처리방침', href: './privacy.html' }
      ]);
    };
  }
  function afterSync(r) {
    if (!r) return;
    toast('맞췄습니다: 여행 ' + r.trips + '개 · 받음 ' + r.tripsDown + ' · 올림 ' + r.tripsUp + ' · 사진 ' + r.photosDown + '↓ ' + r.photosUp + '↑' + (r.errors.length ? '\n문제: ' + r.errors.slice(0, 3).join(' / ') : ''), 4000);
  }
  sync.onchange = function () {
    var c = document.getElementById('sync');
    if (c) { c.outerHTML = syncCard(); bindSync(); }
  };
  // 다른 기기의 고침을 받았으면 목록·여행 화면만 다시 그린다(입력 중인 장소·기록 화면은 건드리지 않음)
  sync.onresult = function (r) {
    if (!r.changed.length) return;
    var h = location.hash.replace(/^#/, '') || '/';
    if (h === '/' || /^\/trip\//.test(h)) route();
  };
  window.addEventListener('online', function () { sync.schedule(); });
  function download(name, blob) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 30000);
  }
  function sheet(title, items) {   // items: [{label, run, cls, href}]
    var h = '<div class="box">' + (title ? '<h3>' + esc(title) + '</h3>' : '');
    items.forEach(function (it, i) {
      h += it.href ? '<a class="btn ' + (it.cls || '') + '" href="' + esc(it.href) + '" target="_blank" rel="noopener" data-i="' + i + '">' + esc(it.label) + '</a>'
        : '<button class="btn ' + (it.cls || '') + '" data-i="' + i + '">' + esc(it.label) + '</button>';
    });
    h += '<button class="btn" data-close>닫기</button></div>';
    $sheet.innerHTML = h; $sheet.hidden = false;
    $sheet.onclick = function (e) {
      var b = e.target.closest('[data-i],[data-close]');
      if (e.target === $sheet || (b && b.hasAttribute('data-close'))) { $sheet.hidden = true; return; }
      if (b) { var it = items[+b.getAttribute('data-i')]; $sheet.hidden = true; if (it.run) it.run(); }
    };
  }
  $viewer.onclick = function () { $viewer.hidden = true; };
  function showPhoto(name) { photoUrl(name).then(function (u) { if (!u) return; $viewer.querySelector('img').src = u; $viewer.hidden = false; }); }

  // 사진을 긴 변 1600px JPEG로 줄인다(위치정보 등 사진 속 정보도 빠짐). 못 읽으면 원본.
  function shrink(file) {
    return new Promise(function (ok) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var s = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * s)); c.height = Math.max(1, Math.round(img.naturalHeight * s));
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob(function (b) { ok(b || file); }, 'image/jpeg', 0.85);
      };
      img.onerror = function () { URL.revokeObjectURL(url); ok(file); };
      img.src = url;
    }).then(function (b) { return b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer(); }).then(function (ab) { return new Uint8Array(ab); });
  }
  function pickFiles(input) {
    return new Promise(function (ok) {
      input.value = '';
      input.onchange = function () { ok(Array.prototype.slice.call(input.files || [])); };
      input.click();
    });
  }

  // ---------- 화면: 여행 목록 ----------
  function renderHome(seq) {
    $title.textContent = '여정노트'; $back.hidden = true;
    return db.allTrips().then(function (list) {
      if (seq !== renderSeq) return;
      var h = syncCard();
      if (!list.length) h += '<div class="empty">아직 여행이 없습니다.<br>[+ 새 여행]으로 시작하거나,<br>PC에서 내보낸 .tripnote 파일을 [가져오기] 하세요.</div>';
      list.forEach(function (d) {
        var n = TN.dates(d).length;
        h += '<div class="card tap" data-trip="' + esc(d.trip.id) + '"><h3>' + esc(d.trip.name || '(이름 없음)') + '</h3><div class="sum">' +
          esc(d.trip.start.replace(/-/g, '.')) + (n > 1 ? ' ~ ' + esc(d.trip.end.replace(/-/g, '.')) : '') + ' · ' + n + '일 · 장소 ' +
          TN.dates(d).reduce(function (s, x) { return s + TN.placesOf(d, x).length; }, 0) + '곳 · 사진 ' + TN.photoCount(d) + '장</div></div>';
      });
      h += sync.state.on && sync.configured()
        ? '<div class="notice">여행·사진·기록은 <b>이 휴대폰</b>과 <b>내 구글 드라이브의 "여정노트" 폴더</b>에만 저장됩니다(여정노트 서버 없음). 인터넷이 없어도 휴대폰 안에서 그대로 쓰고, 연결되면 맞춥니다.</div>'
        : '<div class="notice">사진·기록은 <b>이 휴대폰 안에만</b> 저장됩니다(서버 없음). 휴대폰을 바꾸거나 앱을 지우기 전에, 여행 화면의 [더보기 → 내보내기]로 백업해 두세요.</div>';
      h += '<div class="fab-row"><button class="btn" id="imp">가져오기</button><button class="btn primary" id="new">+ 새 여행</button></div>';
      $app.innerHTML = h;
      $app.onclick = function (e) { var c = e.target.closest('[data-trip]'); if (c) go('#/trip/' + c.getAttribute('data-trip') + '/0'); };
      document.getElementById('new').onclick = function () { go('#/edit/new'); };
      document.getElementById('imp').onclick = importFlow;
      bindSync();
      if (sync.configured() && navigator.onLine !== false) sync.loadGis().catch(function () {});   // 로그인 버튼을 바로 쓸 수 있게 미리
    });
  }

  function importFlow() {
    pickFiles(document.getElementById('pickImport')).then(function (files) {
      if (!files.length) return;
      var msgs = [], last = null;
      return files.reduce(function (pr, f) {
        return pr.then(function () { return f.arrayBuffer ? f.arrayBuffer() : new Response(f).arrayBuffer(); })
          .then(function (ab) { return db.importBytes(new Uint8Array(ab)); })
          .then(function (r) { last = r.doc.trip.id; msgs.push(f.name + ': ' + (r.merged ? '있던 여행에 합침' : '새 여행') + ', 새 사진 ' + r.photosAdded + '장'); })
          .catch(function (e) { msgs.push(f.name + ': 실패 — ' + e.message); });
      }, Promise.resolve()).then(function () {
        persist(); sync.schedule(); toast(msgs.join('\n'), 5000);
        if (last) go('#/trip/' + last + '/0'); else route();
      });
    }).catch(fail);
  }

  // ---------- 화면: 여행 정보 ----------
  function renderEdit(seq, id) {
    $back.hidden = false;
    var p = id === 'new' ? Promise.resolve(null) : db.getTrip(id);
    return p.then(function (d) {
      if (seq !== renderSeq) return;
      var today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
      var t = d ? d.trip : { name: '', start: today, end: today };
      $title.textContent = d ? '여행 정보 바꾸기' : '새 여행';
      $app.innerHTML = '<label class="f" for="tn">여행 이름</label><input class="t" id="tn" placeholder="예: 제주 2박 3일" value="' + esc(t.name) + '">' +
        '<div class="two"><div><label class="f" for="ts">시작일</label><input class="t" id="ts" type="date" value="' + esc(t.start) + '"></div>' +
        '<div><label class="f" for="te">끝날</label><input class="t" id="te" type="date" value="' + esc(t.end) + '"></div></div>' +
        '<div class="err" id="er"></div><div class="row end"><button class="btn primary" id="ok">' + (d ? '저장' : '만들기') + '</button></div>';
      document.getElementById('ts').onchange = function () { var e = document.getElementById('te'); if (!e.value || e.value < this.value) e.value = this.value; };
      document.getElementById('ok').onclick = function () {
        var r = TN.checkTripInfo(document.getElementById('tn').value, document.getElementById('ts').value, document.getElementById('te').value);
        if (r.error) { document.getElementById('er').textContent = r.error; return; }
        var doc = d || TN.create(r.name, r.start, r.end);
        if (d) TN.setTripInfo(doc, r.name, r.start, r.end);
        save(doc).then(function () { replace('#/trip/' + doc.trip.id + '/0'); }).catch(fail);
      };
    });
  }

  // ---------- 화면: 여행(날짜별 코스) ----------
  function renderTrip(seq, id, dayIdx, q) {
    $back.hidden = false;
    return db.getTrip(id).then(function (d) {
      if (seq !== renderSeq) return;
      if (!d || d.trip.deleted) { replace('#/'); return; }
      var ds = TN.dates(d), di = Math.max(0, Math.min(ds.length - 1, dayIdx | 0)), date = ds[di];
      $title.textContent = d.trip.name || '(이름 없음)';
      var places = date ? TN.placesOf(d, date) : [], day = date ? TN.findDay(d, date) : null;
      var h = '<div class="row"><div class="sum grow">' + esc(d.trip.start.replace(/-/g, '.')) + ' ~ ' + esc(d.trip.end.replace(/-/g, '.')) + ' · ' + ds.length +
        '일 · 예상 ' + won(TN.totalCost(d)) + ' · 사진 ' + TN.photoCount(d) + '장</div><button class="btn" id="more">더보기 ▾</button></div>';
      h += '<div class="days" id="days">' + ds.map(function (x, i) { return '<button class="chip' + (i === di ? ' on' : '') + '" data-day="' + i + '">' + esc(TN.dateLabel(x, i)) + '</button>'; }).join('') + '</div>';
      h += '<input class="t" id="dm" placeholder="이 날 메모 (예: 렌터카 9시 인수)" value="' + esc(day ? day.memo : '') + '">';
      h += '<button class="btn app-route" id="approute"' + (places.length > 1 ? '' : ' disabled') + '>구글 지도 앱으로 ' + (di + 1) + '일차 전체 경로 <span class="muted">(장소 ' + places.length + '곳, 순서대로)</span></button>';
      h += '<h2>코스 · ' + places.length + '곳 · ' + won(date ? TN.costOf(d, date) : 0) + '</h2><div id="list">';
      places.forEach(function (p, i) {
        var sub = [TN.kindName(p.kind)]; if (p.time) sub.push(p.time); if (p.cost) sub.push(won(p.cost)); if (p.address) sub.push(p.address);
        h += '<div class="place" data-i="' + i + '"><div class="num k-' + p.kind + '">' + (i + 1) + '</div><div class="info" data-open="' + esc(p.id) + '"><div class="name">' +
          esc(p.name || '(이름 없음)') + '</div><div class="sub">' + esc(sub.join(' · ')) + '</div></div>' +
          '<div class="updown"><button data-up="' + i + '" aria-label="위로">▲</button><button data-down="' + i + '" aria-label="아래로">▼</button></div>' +
          '<div class="handle" aria-label="끌어서 순서 바꾸기">≡</div></div>';
      });
      if (!places.length) h += '<div class="empty">이 날 장소가 없습니다.</div>';
      h += '</div><div class="row"><button class="btn primary grow" id="add">+ 장소</button><button class="btn grow" id="route"' + (places.length ? '' : ' disabled') + '>구글 길찾기</button></div>';
      var notes = date ? TN.notesOf(d, 'day:' + date) : [];
      h += '<h2>이 날 기록 · ' + notes.length + '개</h2>' + notesHtml(notes) + '<button class="btn" id="addNote">+ 기록 (사진·메모)</button>';
      $app.innerHTML = h;
      fillThumbs($app);
      var chip = $app.querySelector('.chip.on'); if (chip) chip.scrollIntoView({ inline: 'center', block: 'nearest' });

      $app.onclick = function (e) {
        var t = e.target, b;
        if ((b = t.closest('[data-day]'))) { replace('#/trip/' + id + '/' + b.getAttribute('data-day')); return; }
        if ((b = t.closest('[data-open]'))) { go('#/place/' + id + '/' + b.getAttribute('data-open')); return; }
        if ((b = t.closest('[data-up]'))) { move(+b.getAttribute('data-up'), -1); return; }
        if ((b = t.closest('[data-down]'))) { move(+b.getAttribute('data-down'), 1); return; }
        if ((b = t.closest('[data-photo]'))) { showPhoto(b.getAttribute('data-photo')); return; }
        if ((b = t.closest('[data-delnote]'))) { if (confirm('이 기록(메모·사진)을 지울까요?')) { TN.deleteNote(d, b.getAttribute('data-delnote')); save(d).then(route).catch(fail); } }
      };
      function move(i, delta) { if (TN.movePlace(d, date, i, i + delta)) save(d).then(route).catch(fail); }
      document.getElementById('dm').onchange = function () { if (TN.setDayMemo(d, date, this.value)) save(d).catch(fail); };
      document.getElementById('add').onclick = function () {
        if (!date) return;
        var p = TN.addPlace(d, date, '새 장소', 'sight');
        save(d).then(function () { go('#/place/' + id + '/' + p.id + '?new=1'); }).catch(fail);
      };
      document.getElementById('route').onclick = function () { openRoute(places); };
      document.getElementById('approute').onclick = function () { openAppRoute(places, id, di); };
      if (/noapp=1/.test(q || '')) {   // 안드로이드: 구글 지도 앱이 없어 크롬이 이 주소로 돌아옴 → 기존 길찾기
        history.replaceState(null, '', '#/trip/' + id + '/' + di);
        toast('구글 지도 앱이 없어 브라우저 길찾기(구간 나눔)로 엽니다', 4000);
        openRoute(places, true);
      }
      document.getElementById('addNote').onclick = function () { go('#/note/' + id + '/' + encodeURIComponent('day:' + date)); };
      document.getElementById('more').onclick = function () { tripMenu(d, date, di); };
      enableDrag(document.getElementById('list'), function (from, to) { if (TN.movePlace(d, date, from, to)) save(d).then(route).catch(fail); });
    });
  }

  // 구글 길찾기: 휴대폰 브라우저는 경유지 3개까지라 넘으면 구간으로 나눈다(앞 구간 도착지 = 다음 구간 출발지)
  // 구글 지도 앱으로 하루 전체 경로 (v1.2.0): 앱은 경유지 9개(장소 11곳)까지 한 번에. 넘을 때만 구간을 나눈다.
  // 안드로이드: intent(앱이 없으면 크롬이 fallback 주소 = 이 화면 ?noapp=1 → 기존 길찾기). 아이폰: comgooglemapsurl:// (앱이 안 열리면 기존 길찾기).
  function platform() {
    var ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'android';
    if (/iPhone|iPad|iPod/i.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) return 'ios';
    return 'other';
  }
  function openAppRoute(places, id, di) {
    var pf = platform(), fb = location.href.split('#')[0] + '#/trip/' + id + '/' + di + '?noapp=1';
    var links = TN.appRoute(places, pf, fb);
    openAppRoute.last = links;   // 시험용
    if (!links.length) return;
    function open(u) {
      if (pf === 'other') { window.open(u, '_blank', 'noopener'); return; }
      location.href = u;
      if (pf === 'ios') setTimeout(function () {
        if (document.visibilityState === 'visible') { toast('구글 지도 앱이 열리지 않아 브라우저 길찾기(구간 나눔)로 엽니다', 4000); openRoute(places, true); }
      }, 2000);
    }
    if (links.length === 1) { open(links[0]); return; }
    var pts = places.filter(function (p) { return p.lat && p.lng || p.address.trim() || p.name.trim(); }), per = TN.APP_WAYPOINTS + 1;
    sheet('장소가 ' + pts.length + '곳이라 ' + links.length + '구간으로 나눴습니다(구글 지도 앱은 한 번에 ' + (TN.APP_WAYPOINTS + 2) + '곳까지). 차례로 여세요.', links.map(function (u, k) {
      var s = k * per, e = Math.min(pts.length - 1, s + per);
      return { label: '구간 ' + (k + 1) + ': ' + (s + 1) + '. ' + pts[s].name + ' → ' + (e + 1) + '. ' + pts[e].name, run: function () { open(u); } };
    }));
  }

  // asSheet: 한 구간이어도 목록으로 보여 줌(누를 때 열기 — 팝업 차단 피함)
  function openRoute(places, asSheet) {
    var links = TN.directions(places, TN.MOBILE_WAYPOINTS);
    if (!links.length) return;
    if (links.length === 1 && !asSheet) { window.open(links[0], '_blank', 'noopener'); return; }
    var pts = places.filter(function (p) { return p.lat && p.lng || p.address.trim() || p.name.trim(); }), per = TN.MOBILE_WAYPOINTS + 1;
    sheet(links.length > 1 ? '장소가 많아 ' + links.length + '구간으로 나눴습니다. 차례로 여세요.' : '브라우저 구글 길찾기', links.map(function (u, k) {
      var s = k * per, e = Math.min(pts.length - 1, s + per);
      return { label: '구간 ' + (k + 1) + ': ' + (s + 1) + '. ' + pts[s].name + ' → ' + (e + 1) + '. ' + pts[e].name, href: u };
    }));
  }

  function tripMenu(d, date, di) {
    sheet(d.trip.name, [
      { label: '여행 이름·기간 바꾸기', run: function () { go('#/edit/' + d.trip.id); } },
      { label: '내보내기 (.tripnote → PC·다른 폰)', run: function () { exportTrip(d); } },
      { label: '구글 내 지도용 CSV (여행 전체)', run: function () { exportGoogle(d, TN.dates(d), 'csv', ''); } },
      { label: '구글 내 지도용 KML (여행 전체)', run: function () { exportGoogle(d, TN.dates(d), 'kml', ''); } },
      { label: '구글 내 지도용 CSV (' + (di + 1) + '일차만)', run: function () { exportGoogle(d, [date], 'csv', '_' + (di + 1) + '일차'); } },
      { label: '구글 내 지도용 KML (' + (di + 1) + '일차만)', run: function () { exportGoogle(d, [date], 'kml', '_' + (di + 1) + '일차'); } },
      { label: '여행 지우기', cls: 'danger', run: function () {
        if (!confirm("'" + d.trip.name + "' 여행과 사진·기록을 이 휴대폰에서 지울까요?\n(먼저 내보내기 해 두면 다시 가져올 수 있습니다)")) return;
        db.deleteTrip(d.trip.id).then(function () { sync.schedule(); replace('#/'); }).catch(fail);
      } }
    ]);
  }

  function exportTrip(d) {
    db.exportBytes(d).then(function (bytes) {
      var name = TN.exportFileName(d), blob = new Blob([bytes], { type: 'application/octet-stream' });
      var file = null;
      try { file = new File([blob], name, { type: 'application/octet-stream' }); } catch (e) { file = null; }
      var canShare = file && navigator.canShare && navigator.canShare({ files: [file] });
      var items = [{ label: '파일로 저장', run: function () { download(name, blob); toast('저장했습니다: ' + name); } }];
      if (canShare) items.unshift({ label: '공유로 보내기 (카톡·메일·드라이브)', run: function () { navigator.share({ files: [file], title: name }).catch(function () {}); } });
      sheet('내보내기: ' + name + ' (' + Math.round(bytes.length / 1024) + 'KB)', items);
    }).catch(fail);
  }

  function exportGoogle(d, ds, kind, suffix) {
    var text = kind === 'csv' ? TN.myMapsCsv(d, ds) : TN.kml(d, ds);
    var name = TN.exportFileName(d).replace(/\.tripnote$/, '') + suffix + '.' + kind;
    download(name, new Blob([text], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/vnd.google-earth.kml+xml' }));
    toast('저장했습니다: ' + name + '\n구글 내 지도 → 가져오기에서 고르세요', 4000);
  }

  // 손잡이(≡)를 끌어 순서 바꾸기 (손가락·마우스 공통 포인터 이벤트)
  function enableDrag(list, done) {
    if (!list) return;
    list.addEventListener('pointerdown', function (e) {
      var h = e.target.closest('.handle'); if (!h) return;
      var row = h.closest('.place'), rows = Array.prototype.slice.call(list.querySelectorAll('.place'));
      var from = rows.indexOf(row), startY = e.clientY, to = from;
      var mids = rows.map(function (r) { var b = r.getBoundingClientRect(); return b.top + b.height / 2; }), hgt = row.getBoundingClientRect().height + 8;
      row.classList.add('dragging');
      try { h.setPointerCapture(e.pointerId); } catch (x) { /* 시험용 가짜 이벤트 */ }
      e.preventDefault();
      function onMove(ev) {
        var dy = ev.clientY - startY, y = mids[from] + dy;
        row.style.transform = 'translateY(' + dy + 'px)';
        to = 0; for (var i = 0; i < mids.length; i++) if (i !== from && y > mids[i]) to++;
        rows.forEach(function (r, i) {
          if (i === from) return;
          var shift = from < to && i > from && i <= to ? -hgt : from > to && i < from && i >= to ? hgt : 0;
          r.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        });
      }
      function onUp() {
        h.removeEventListener('pointermove', onMove); h.removeEventListener('pointerup', onUp); h.removeEventListener('pointercancel', onUp);
        rows.forEach(function (r) { r.style.transform = ''; r.classList.remove('dragging'); });
        if (to !== from) done(from, to);
      }
      h.addEventListener('pointermove', onMove); h.addEventListener('pointerup', onUp); h.addEventListener('pointercancel', onUp);
    });
  }

  function notesHtml(notes) {
    return notes.map(function (n) {
      var t = new Date(n.created), when = isNaN(t) ? '' : (t.getMonth() + 1) + '/' + t.getDate() + ' ' + ('0' + t.getHours()).slice(-2) + ':' + ('0' + t.getMinutes()).slice(-2);
      return '<div class="card note"><div class="meta"><span>' + esc(when) + (n.photos.length ? ' · 사진 ' + n.photos.length + '장' : '') + '</span><button class="del" data-delnote="' + esc(n.id) + '">지우기</button></div>' +
        (n.text ? '<div class="text">' + esc(n.text) + '</div>' : '') +
        (n.photos.length ? '<div class="thumbs">' + n.photos.map(function (p) { return '<img data-photo="' + esc(p) + '" alt="여행 사진">'; }).join('') + '</div>' : '') + '</div>';
    }).join('');
  }

  // ---------- 화면: 장소 ----------
  function renderPlace(seq, id, pid, isNew) {
    $back.hidden = false;
    return db.getTrip(id).then(function (d) {
      if (seq !== renderSeq) return;
      var p = d && TN.findPlace(d, pid);
      if (!p || p.deleted) { replace(d ? '#/trip/' + id + '/0' : '#/'); return; }
      var ds = TN.dates(d), cur = TN.dateOfPlace(d, pid);
      $title.textContent = p.name || '장소';
      var h = '<label class="f" for="pn">이름</label><input class="t" id="pn" value="' + esc(p.name) + '">' +
        '<label class="f">종류</label><div class="kinds" id="kinds">' + TN.KINDS.map(function (k, i) {
          return '<button data-kind="' + k + '" class="' + (p.kind === k ? 'on k-' + k : '') + '">' + TN.KIND_NAMES[i] + '</button>'; }).join('') + '</div>' +
        '<label class="f" for="pa">주소</label><input class="t" id="pa" value="' + esc(p.address) + '" placeholder="지도 찾기에 씀">' +
        '<label class="f" for="pl">위도·경도 (있으면, 구글 지도에서 복사)</label><input class="t" id="pl" inputmode="decimal" placeholder="37.5665, 126.9780" value="' + esc(p.lat ? p.lat + ', ' + p.lng : '') + '"><div class="err" id="ple"></div>' +
        '<div class="two"><div><label class="f" for="pt">시간</label><input class="t" id="pt" type="time" value="' + esc(p.time) + '"></div>' +
        '<div><label class="f" for="pc">예상 비용(원)</label><input class="t" id="pc" inputmode="numeric" value="' + (p.cost ? p.cost : '') + '"></div></div>' +
        '<label class="f" for="pm">메모</label><textarea class="t" id="pm">' + esc(p.memo) + '</textarea>' +
        '<label class="f" for="pd">날짜</label><select class="t" id="pd">' + ds.map(function (x, i) { return '<option value="' + x + '"' + (x === cur ? ' selected' : '') + '>' + esc(TN.dateLabel(x, i)) + '</option>'; }).join('') + '</select>' +
        '<h2>지도로 열기 (인터넷이 있을 때)</h2><div class="row"><a class="btn grow" id="mn" target="_blank" rel="noopener">네이버 지도</a><a class="btn grow" id="mk" target="_blank" rel="noopener">카카오 지도</a><a class="btn grow" id="mg" target="_blank" rel="noopener">구글 지도</a></div>' +
        '<label class="row small muted" style="margin-top:8px"><input type="checkbox" id="byaddr" checked> 주소가 있으면 주소로 찾기</label>';
      var notes = TN.notesOf(d, 'place:' + pid);
      h += '<h2>이 장소 기록 · ' + notes.length + '개</h2>' + notesHtml(notes) +
        '<div class="row"><button class="btn primary grow" id="addNote">+ 기록 (사진·메모)</button><button class="btn danger" id="del">장소 지우기</button></div>';
      $app.innerHTML = h;
      fillThumbs($app);
      var kind = p.kind, timer = 0;
      function val(x) { return document.getElementById(x).value; }
      function links() {
        var cur2 = { name: val('pn').trim(), address: val('pa').trim(), lat: p.lat, lng: p.lng };
        var by = document.getElementById('byaddr').checked, q = TN.mapQuery(cur2, by);
        document.getElementById('mn').href = TN.mapUrl('naver', q);
        document.getElementById('mk').href = TN.mapUrl('kakao', q);
        document.getElementById('mg').href = TN.directions([cur2], 9)[0] || '#';
      }
      function commit() {
        clearTimeout(timer);
        var ll = TN.parseLatLng(val('pl'));
        document.getElementById('ple').textContent = ll ? '' : '형식: 37.5665, 126.9780 (위도, 경도) — 이 칸은 저장하지 않았습니다';
        if (!ll) ll = { lat: p.lat, lng: p.lng };
        var c = val('pc').replace(/[,원\s]/g, ''), cost = /^-?\d+$/.test(c) ? parseInt(c, 10) : c === '' ? 0 : p.cost;
        if (TN.updatePlace(p, { name: val('pn').trim(), kind: kind, address: val('pa').trim(), lat: ll.lat, lng: ll.lng, time: val('pt').trim(), memo: val('pm'), cost: cost })) {
          $title.textContent = p.name || '장소';
          save(d).catch(fail);
        }
        links();
      }
      ['pn', 'pa', 'pl', 'pt', 'pc', 'pm'].forEach(function (x) {
        var el = document.getElementById(x);
        el.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(commit, 500); });
        el.addEventListener('change', commit);
      });
      document.getElementById('byaddr').onchange = links;
      document.getElementById('kinds').onclick = function (e) {
        var b = e.target.closest('[data-kind]'); if (!b) return;
        kind = b.getAttribute('data-kind');
        Array.prototype.forEach.call(this.children, function (c) { var k = c.getAttribute('data-kind'); c.className = k === kind ? 'on k-' + k : ''; });
        commit();
      };
      document.getElementById('pd').onchange = function () { commit(); if (TN.movePlaceToDay(d, pid, this.value)) save(d).then(function () { toast('다른 날로 옮겼습니다'); }).catch(fail); };
      document.getElementById('addNote').onclick = function () { commit(); go('#/note/' + id + '/' + encodeURIComponent('place:' + pid)); };
      document.getElementById('del').onclick = function () {
        if (!confirm("'" + p.name + "'을(를) 일정에서 지울까요?")) return;
        TN.deletePlace(d, pid);
        save(d).then(function () { history.back(); }).catch(fail);
      };
      $app.onclick = function (e) {
        var b;
        if ((b = e.target.closest('[data-photo]'))) showPhoto(b.getAttribute('data-photo'));
        else if ((b = e.target.closest('[data-delnote]'))) { if (confirm('이 기록(메모·사진)을 지울까요?')) { TN.deleteNote(d, b.getAttribute('data-delnote')); save(d).then(route).catch(fail); } }
        else if (e.target.closest('a.btn')) commit();
      };
      window.onbeforeunload = commit; renderPlace.commit = commit;
      links();
      if (isNew) { var n = document.getElementById('pn'); n.focus(); n.select(); }
    });
  }

  // ---------- 화면: 기록 남기기 ----------
  function renderNote(seq, id, target) {
    $back.hidden = false;
    return db.getTrip(id).then(function (d) {
      if (seq !== renderSeq) return;
      if (!d || d.trip.deleted) { replace('#/'); return; }
      var what = target.indexOf('place:') === 0 ? (TN.findPlace(d, target.slice(6)) || { name: '?' }).name : TN.dateLabel(target.slice(4), TN.dates(d).indexOf(target.slice(4)));
      $title.textContent = '기록: ' + what;
      var pending = [];
      $app.innerHTML = '<label class="f" for="nt">메모</label><textarea class="t" id="nt" placeholder="무엇을 보고 먹었나요? (사진만 넣어도 됩니다)"></textarea>' +
        '<div class="row" style="margin-top:10px"><button class="btn grow" id="cam">카메라로 찍기</button><button class="btn grow" id="gal">사진첩에서 고르기</button></div>' +
        '<div class="thumbs" id="pv"></div><div class="small muted" id="pi"></div>' +
        '<div class="row end" style="margin-top:12px"><button class="btn primary" id="ok">기록 남기기</button></div>';
      function addFiles(files) {
        if (!files.length) return;
        document.getElementById('pi').textContent = '사진 넣는 중…';
        files.reduce(function (pr, f) {
          return pr.then(function () { return shrink(f); }).then(function (b) { return db.addPhotoBytes(b); })
            .then(function (n) { if (pending.indexOf(n) < 0) pending.push(n); }).catch(function (e) { toast(f.name + ': ' + e.message); });
        }, Promise.resolve()).then(function () {
          document.getElementById('pv').innerHTML = pending.map(function (n) { return '<img data-photo="' + n + '" alt="넣을 사진">'; }).join('');
          document.getElementById('pi').textContent = pending.length ? '사진 ' + pending.length + '장' : '';
          fillThumbs($app);
        });
      }
      document.getElementById('cam').onclick = function () { pickFiles(document.getElementById('pickCamera')).then(addFiles); };
      document.getElementById('gal').onclick = function () { pickFiles(document.getElementById('pickPhotos')).then(addFiles); };
      document.getElementById('ok').onclick = function () {
        var text = document.getElementById('nt').value.trim();
        if (!text && !pending.length) { toast('메모를 쓰거나 사진을 넣으세요'); return; }
        TN.addNote(d, target, text, pending);
        save(d).then(function () { toast('기록을 남겼습니다'); history.back(); }).catch(fail);
      };
      renderNote.addFiles = addFiles;   // 시험용
    });
  }

  // ---------- 길 찾기(해시 주소) ----------
  function route() {
    if (renderPlace.commit) { try { renderPlace.commit(); } catch (e) { /* 이미 지운 장소 */ } renderPlace.commit = null; window.onbeforeunload = null; }
    $sheet.hidden = true; $viewer.hidden = true;
    var seq = ++renderSeq, h = location.hash.replace(/^#/, '') || '/', q = '';
    var qi = h.indexOf('?'); if (qi >= 0) { q = h.slice(qi + 1); h = h.slice(0, qi); }
    var a = h.split('/').filter(Boolean), p;
    if (!a.length) p = renderHome(seq);
    else if (a[0] === 'edit') p = renderEdit(seq, a[1] || 'new');
    else if (a[0] === 'trip') p = renderTrip(seq, a[1], +a[2] || 0, q);
    else if (a[0] === 'place') p = renderPlace(seq, a[1], a[2], /new=1/.test(q));
    else if (a[0] === 'note') p = renderNote(seq, a[1], decodeURIComponent(a[2] || ''));
    else p = renderHome(seq);
    return Promise.resolve(p).catch(fail).then(function () { document.documentElement.setAttribute('data-ready', String(seq)); window.scrollTo(0, 0); });
  }
  $back.onclick = function () {
    if (depth > 0) { depth--; history.back(); return; }
    var a = location.hash.replace(/^#\//, '').split(/[/?]/);
    replace(a[0] === 'place' || a[0] === 'note' || (a[0] === 'edit' && a[1] !== 'new') ? '#/trip/' + a[1] + '/0' : '#/');
  };
  window.addEventListener('hashchange', route);
  window.TNAPP = { db: db, sync: sync, route: route, openRoute: openRoute, openAppRoute: openAppRoute, addFiles: function (f) { return renderNote.addFiles && renderNote.addFiles(f); } };
  route();

  // 인터넷 없이 열리게: 서비스 워커가 앱 파일을 저장
  if ('serviceWorker' in navigator && /^(https:|http:\/\/(localhost|127\.0\.0\.1))/.test(location.href)) {
    navigator.serviceWorker.register('./sw.js').catch(function (e) { console.warn('서비스 워커 등록 실패', e); });
  }
})();
