/* 여정노트 웹앱 화면. 자료는 이 휴대폰 안(IndexedDB)에 저장하고, 로그인하면 내 구글 드라이브와 맞춘다(drive.js). */
(function () {
  'use strict';
  var TN = window.TN, db = new window.TNDB('tripnote'), sync = new window.TNSync(db);
  var $app = document.getElementById('app'), $title = document.getElementById('title'), $back = document.getElementById('back');
  var $sheet = document.getElementById('sheet'), $viewer = document.getElementById('viewer'), $toast = document.getElementById('toast');
  var photoUrls = {}, depth = 0, renderSeq = 0, kindFilter = '';   // kindFilter: v1.3.4 종류별 보기 ('' = 전체)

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
      var h = shareBanner() + syncCard();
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
      bindSync(); bindShareBanner();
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
      // v1.3.4 종류별 보기: [전체 n][맛집 n]… 거른 동안은 하루 순서 번호 그대로, 순서 바꾸기(▲▼·끌기) 잠금
      var kf = TN.KINDS.indexOf(kindFilter) >= 0 ? kindFilter : '', shown = kf ? places.filter(function (p) { return p.kind === kf; }) : places;
      h += '<h2>코스 · ' + places.length + '곳 · ' + won(date ? TN.costOf(d, date) : 0) + '</h2>';
      h += '<div class="days kindf" id="kfilter">' + [''].concat(TN.KINDS).map(function (k) {
        var n = k ? places.filter(function (p) { return p.kind === k; }).length : places.length;
        return '<button class="chip' + (k === kf ? ' on' : '') + '" data-kind="' + k + '">' + (k ? TN.kindName(k) : '전체') + ' <span class="cnt">' + n + '</span></button>';
      }).join('') + '</div><div id="list"' + (kf ? ' class="filtered"' : '') + '>';
      shown.forEach(function (p) {
        var i = places.indexOf(p);
        var sub = [TN.kindName(p.kind)]; if (p.time) sub.push(p.time); if (p.cost) sub.push(won(p.cost)); if (p.address) sub.push(p.address);
        h += '<div class="place" data-i="' + i + '"><div class="num k-' + p.kind + '">' + (i + 1) + '</div><div class="info" data-open="' + esc(p.id) + '"><div class="name">' +
          esc(p.name || '(이름 없음)') + '</div><div class="sub">' + esc(sub.join(' · ')) + '</div></div>' +
          '<div class="updown"><button data-up="' + i + '" aria-label="위로">▲</button><button data-down="' + i + '" aria-label="아래로">▼</button></div>' +
          '<div class="handle" role="button" aria-label="누르면 지도, 끌면 순서 바꾸기" title="누르면 지도 · 끌면 순서 바꾸기">≡' + PIN_SVG + '</div></div>';
      });
      if (!places.length) h += '<div class="empty">이 날 장소가 없습니다.</div>';
      else if (!shown.length) h += '<div class="empty">이 날 \'' + esc(TN.kindName(kf)) + '\' 장소가 없습니다. [전체]를 누르면 모두 보입니다.</div>';
      h += '</div><div class="row"><button class="btn primary grow" id="add">+ 장소</button><button class="btn grow" id="route"' + (places.length ? '' : ' disabled') + '>구글 길찾기</button></div>';
      var notes = date ? TN.notesOf(d, 'day:' + date) : [];
      h += '<h2>이 날 기록 · ' + notes.length + '개</h2>' + notesHtml(notes) + '<button class="btn" id="addNote">+ 기록 (사진·메모)</button>';
      $app.innerHTML = h;
      fillThumbs($app);
      var chip = $app.querySelector('.chip.on'); if (chip) chip.scrollIntoView({ inline: 'center', block: 'nearest' });

      $app.onclick = function (e) {
        var t = e.target, b;
        if ((b = t.closest('[data-day]'))) { replace('#/trip/' + id + '/' + b.getAttribute('data-day')); return; }
        if ((b = t.closest('[data-kind]'))) { kindFilter = b.getAttribute('data-kind'); route(); return; }
        if ((b = t.closest('[data-open]'))) { go('#/place/' + id + '/' + b.getAttribute('data-open')); return; }
        if ((b = t.closest('[data-up]'))) { move(+b.getAttribute('data-up'), -1); return; }
        if ((b = t.closest('[data-down]'))) { move(+b.getAttribute('data-down'), 1); return; }
        if ((b = t.closest('[data-photo]'))) { showPhoto(b.getAttribute('data-photo')); return; }
        if ((b = t.closest('[data-delnote]'))) { if (confirm('이 기록(메모·사진)을 지울까요?')) { TN.deleteNote(d, b.getAttribute('data-delnote')); save(d).then(route).catch(fail); } }
      };
      function move(i, delta) { if (kf) return; if (TN.movePlace(d, date, i, i + delta)) save(d).then(route).catch(fail); }
      document.getElementById('dm').onchange = function () { if (TN.setDayMemo(d, date, this.value)) save(d).catch(fail); };
      document.getElementById('add').onclick = function () {
        if (!date) return;
        kindFilter = '';   // 거른 동안 넣은 장소가 안 보이는 일 없게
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
      enableDrag(document.getElementById('list'), function (from, to) {
        if (kf) { toast('종류로 거른 동안은 순서를 바꿀 수 없습니다. [전체]에서 바꾸세요'); route(); return; }
        if (TN.movePlace(d, date, from, to)) save(d).then(route).catch(fail);
      },
        function (i) { var p = shown[i]; if (p) mapSheet(p, places.indexOf(p)); });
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
      { label: '구글 지도에 목록으로 저장 (일자·종류별)', run: function () { go('#/gsave/' + d.trip.id + '/' + di); } },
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

  // ---------- v1.3.4 화면: 구글 지도에 목록으로 저장 (PC src\SaveListUi.cs와 같은 흐름·문구) ----------
  // 구글 지도 '내 목록'에 직접 넣는 공식 방법이 없어 두 길: 하나씩 저장 도우미 / 내 지도(My Maps)용 KML·CSV. 일자·종류별로 나눔.
  var SaveText = {
    summary: function (count, groups) { return count ? '넣을 장소 ' + count + '곳 · 묶음 ' + groups.length + '개: ' + groups.join(', ') : '넣을 장소가 없습니다. 장소를 먼저 넣으세요.'; },
    warnings: function (noLoc, skipped) {
      var short = function (l) { return l.slice(0, 3).join(', ') + (l.length > 3 ? ' 외 ' + (l.length - 3) + '곳' : ''); }, r = [];
      if (noLoc.length) r.push('위치 없음 ' + noLoc.length + '곳 — 주소나 이름으로 찾습니다: ' + short(noLoc));
      if (skipped.length) r.push('넣을 수 없음 ' + skipped.length + '곳 — 이름·주소·위치가 모두 비었습니다: ' + short(skipped));
      return r.join('\n');
    },
    help1: function (n) {
      return "장소를 하나씩 구글 지도로 엽니다. 구글 지도에서 [저장]을 누르고 목록 '" + n + "'을(를) 고르세요. " +
        "그 목록이 없으면 [새 목록]으로 이 이름을 붙여 넣어 만드세요. (여정노트는 구글 계정의 목록을 확인하거나 만들지 않습니다)";
    },
    help2: function (n, file) {
      return '파일(' + file + ')을 저장한 뒤 PC 브라우저에서 google.com/mymaps → [새 지도 만들기] → [가져오기]로 고르세요. ' +
        "지도 제목(왼쪽 위 '제목 없는 지도')을 '" + n + "'(으)로 바꾸면 구글 지도 앱 [저장됨] → [지도]에 그 이름으로 보입니다. " +
        '가져올 때마다 새 지도가 생깁니다(같은 이름 지도가 있어도 합쳐지지 않음). 같은 이름이 있는지는 여정노트가 알 수 없으니 내 지도 목록에서 확인하세요. ' +
        '휴대폰(안드로이드)에서는 내 지도 가져오기가 안 됩니다.';
    }
  };
  function gsLoad(id) { try { var s = JSON.parse(localStorage.getItem('tn-gsave-' + id) || 'null'); return s && typeof s === 'object' ? s : {}; } catch (e) { return {}; } }
  function gsStore(id, s) { try { localStorage.setItem('tn-gsave-' + id, JSON.stringify(s)); } catch (e) { /* 저장 안 돼도 화면은 그대로 */ } }

  function renderGsave(seq, id, dayIdx) {
    $back.hidden = false;
    return db.getTrip(id).then(function (d) {
      if (seq !== renderSeq) return;
      if (!d || d.trip.deleted) { replace('#/'); return; }
      var ds = TN.dates(d), di = Math.max(0, Math.min(ds.length - 1, dayIdx | 0)), date = ds[di];
      var st = gsLoad(id);
      if (typeof st.name !== 'string') st.name = d.trip.name;
      if (!st.done || typeof st.done !== 'object') st.done = {};
      $title.textContent = '구글 지도에 목록으로 저장';
      var dayCount = date ? TN.placesOf(d, date).length : 0, allCount = ds.reduce(function (s, x) { return s + TN.placesOf(d, x).length; }, 0);
      $app.innerHTML = '<div class="gs"><p class="muted">구글 지도의 \'내 목록\'에 프로그램이 직접 넣는 공식 방법은 없습니다(구글 문서 확인). 아래 두 방법 중 고르세요. 장소는 일자·종류별로 나눠 넣습니다.</p>' +
        '<label class="f" for="gname">목록 이름</label><input class="t" id="gname" placeholder="예: 제주 맛집" value="' + esc(st.name) + '">' +
        '<label class="f">범위</label><div class="seg"><button class="btn" id="gall">여행 전체 (' + allCount + '곳)</button><button class="btn" id="gday"' + (date ? '' : ' disabled') + '>' + (di + 1) + '일차만 (' + dayCount + '곳)</button></div>' +
        '<div class="sum" id="gsum"></div><div class="warn" id="gwarn"></div>' +
        '<h2>방법 1. 하나씩 저장 — 구글 지도 \'내 목록\'에 진짜로 넣기</h2><p class="help" id="ghelp1"></p>' +
        '<button class="btn primary" id="gstart">하나씩 저장 시작</button><div id="ghelper" hidden>' +
        '<div class="muted">구글 지도에서 고를 목록</div><div class="row"><div class="bigname grow" id="gbig"></div><button class="btn" id="gcopy">목록 이름 복사</button></div>' +
        '<p class="help" id="ghelp3"></p><div class="prog" id="gprog"></div><div id="gitems"></div>' +
        '<div class="navrow"><button class="btn" id="gprev">◀ 이전</button><a class="btn primary" id="gnext" target="_blank" rel="noopener">다음 열기 ▶</a></div>' +
        '<button class="btn" id="greset">진행 지우기 (처음부터)</button></div>' +
        '<h2>방법 2. 내 지도(My Maps)로 한 번에 — 지도 하나로 만들기</h2><p class="help" id="ghelp2"></p>' +
        '<div class="row"><button class="btn grow" id="gkml">KML 파일 저장 (일자·종류별 폴더)</button><button class="btn grow" id="gcsv">CSV 파일 저장 (묶음 칸)</button></div></div>';
      var $ = function (x) { return document.getElementById(x); }, plan = null;
      function listName() { return st.name.trim() || d.trip.name.trim() || '여정노트'; }
      function dsel() { return st.oneDay && date ? [date] : ds; }
      function update() {
        var n = listName(), groups = TN.groups(d, dsel());
        plan = TN.savePlan(d, dsel());
        $('gall').className = 'btn' + (st.oneDay && date ? '' : ' primary'); $('gday').className = 'btn' + (st.oneDay && date ? ' primary' : '');
        $('gsum').textContent = SaveText.summary(plan.items.length, groups.map(function (g) { return g.short + ' ' + g.places.length + '곳'; }));
        $('gwarn').textContent = SaveText.warnings(plan.noLoc, plan.skipped);
        $('ghelp1').textContent = SaveText.help1(n);
        $('ghelp2').textContent = SaveText.help2(n, TN.listFileName(n, 'kml'));
        $('gstart').disabled = $('gkml').disabled = $('gcsv').disabled = !plan.items.length;
        $('ghelper').hidden = !st.started || !plan.items.length; $('gstart').hidden = !$('ghelper').hidden;
        $('gbig').textContent = n;
        $('ghelp3').textContent = "① [다음 열기]로 장소를 구글 지도에서 엽니다.  ② 구글 지도에서 [저장] → 목록 '" + n + "'을(를) 고릅니다. 없으면 [새 목록]으로 이 이름을 붙여 넣어 만드세요.  ③ 이 화면으로 돌아와 [다음 열기].";
        var cur = -1, done = 0, h = '', grp = null;
        plan.items.forEach(function (it, k) {
          if (it.place.id === st.cur) cur = k;
          if (st.done[it.place.id]) done++;
          if (it.group !== grp) { grp = it.group; h += '<div class="grp">' + esc(grp) + '</div>'; }
          h += '<a class="item' + (it.place.id === st.cur ? ' cur' : '') + '" data-k="' + k + '" href="' + esc(it.url) + '" target="_blank" rel="noopener" title="' + esc(it.label) + '"><span class="ck">' + (st.done[it.place.id] ? '✓' : '') + '</span>' +
            '<span class="nm">' + it.order + '. ' + esc(it.place.name.trim() || '(이름 없음)') + (it.hasLoc ? '' : ' <span class="muted">(위치 없음)</span>') + '</span></a>';
        });
        $('gitems').innerHTML = h;
        var total = plan.items.length;
        $('gprog').textContent = '연 장소 ' + done + '/' + total + (cur >= 0 ? ' · 지금: ' + plan.items[cur].label : '') + (done === total && total ? ' · 모두 열었습니다' : '');
        $('gprev').disabled = cur <= 0;
        var nx = plan.items[cur + 1];
        $('gnext').textContent = cur < 0 ? '첫 장소 열기 ▶' : '다음 열기 ▶';
        if (nx) { $('gnext').href = nx.url; $('gnext').removeAttribute('aria-disabled'); $('gnext').setAttribute('data-k', String(cur + 1)); }
        else { $('gnext').removeAttribute('href'); $('gnext').setAttribute('aria-disabled', 'true'); $('gnext').removeAttribute('data-k'); }
        $app.setAttribute('data-gs', done + '/' + total);
      }
      function mark(k) { var it = plan.items[k]; if (!it) return; st.cur = it.place.id; st.done[it.place.id] = 1; gsStore(id, st); setTimeout(update, 0); }
      $('gname').oninput = function () { st.name = this.value; gsStore(id, st); update(); };
      $('gall').onclick = function () { st.oneDay = false; gsStore(id, st); update(); };
      $('gday').onclick = function () { st.oneDay = true; gsStore(id, st); update(); };
      $('gstart').onclick = function () { st.started = true; gsStore(id, st); update(); };
      $('gcopy').onclick = function () {
        var n = listName(), ok = function () { $('gcopy').textContent = '복사했습니다 ✓'; };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(n).then(ok, function () { toast('복사가 안 됩니다. 이름을 길게 눌러 복사하세요'); });
        else toast('복사가 안 됩니다. 이름을 길게 눌러 복사하세요');
      };
      $('gitems').onclick = function (e) { var a = e.target.closest('[data-k]'); if (a) mark(+a.getAttribute('data-k')); };   // 열기는 링크가 함(팝업 차단 없음)
      $('gnext').onclick = function (e) { var k = this.getAttribute('data-k'); if (k === null) { e.preventDefault(); return; } mark(+k); };
      $('gprev').onclick = function () {
        var cur = -1; plan.items.forEach(function (it, k) { if (it.place.id === st.cur) cur = k; });
        var it = plan.items[cur - 1]; if (!it) return;
        window.open(it.url, '_blank', 'noopener'); mark(cur - 1);
      };
      $('greset').onclick = function () { if (!confirm('연 장소 표시를 지우고 처음부터 할까요?\n(구글 지도에 저장한 것은 그대로입니다)')) return; st.done = {}; st.cur = null; gsStore(id, st); update(); };
      $('gkml').onclick = function () { saveListFile(d, dsel(), 'kml', listName(), plan); };
      $('gcsv').onclick = function () { saveListFile(d, dsel(), 'csv', listName(), plan); };
      update();
    });
  }

  function saveListFile(d, ds, kind, listName, plan) {
    var text = kind === 'csv' ? TN.myMapsCsv(d, ds) : TN.kml(d, ds, listName), name = TN.listFileName(listName, kind);
    var type = kind === 'csv' ? 'text/csv;charset=utf-8' : 'application/vnd.google-earth.kml+xml', blob = new Blob([text], { type: type }), file = null;
    try { file = new File([blob], name, { type: type }); } catch (e) { file = null; }
    var warn = SaveText.warnings(plan.noLoc, plan.skipped), msg = '저장했습니다 (' + plan.items.length + '곳, 일자·종류별): ' + name + (warn ? '\n' + warn : '');
    var items = [{ label: '파일로 저장', run: function () { download(name, blob); toast(msg, 5000); } }];
    if (file && navigator.canShare && navigator.canShare({ files: [file] }))
      items.unshift({ label: '공유로 보내기 (카톡·메일·드라이브 → PC에서 내 지도로 가져오기)', run: function () { navigator.share({ files: [file], title: name }).catch(function () {}); } });
    sheet('내 지도용 ' + kind.toUpperCase() + ': ' + name, items);
  }

  // 손잡이(≡)를 끌어 순서 바꾸기 (손가락·마우스 공통 포인터 이벤트)
  // v1.3.2: 손가락(touch·pen)으로 톡 누르기만 하면(TAP_SLOP px 안에서, TAP_MS 안에 뗌) onTap → 지도 보기. 한 번이라도 TAP_SLOP을 넘으면 끌기(놓아도 팝업 없음).
  var TAP_SLOP = 10, TAP_MS = 500;
  var PIN_SVG = '<svg class="pin" viewBox="0 0 12 16" aria-hidden="true"><path d="M6 0C2.7 0 0 2.6 0 5.9 0 10.3 6 16 6 16s6-5.7 6-10.1C12 2.6 9.3 0 6 0z"/><circle cx="6" cy="6" r="2.2"/></svg>';
  function enableDrag(list, done, onTap) {
    if (!list) return;
    list.addEventListener('pointerdown', function (e) {
      var h = e.target.closest('.handle'); if (!h) return;
      if (e.isPrimary === false) return;
      var row = h.closest('.place'), rows = Array.prototype.slice.call(list.querySelectorAll('.place'));
      var from = rows.indexOf(row), startX = e.clientX, startY = e.clientY, to = from, t0 = Date.now(), dragging = false;
      var finger = e.pointerType === 'touch' || e.pointerType === 'pen';
      var mids = rows.map(function (r) { var b = r.getBoundingClientRect(); return b.top + b.height / 2; }), hgt = row.getBoundingClientRect().height + 8;
      if (!finger) { dragging = true; row.classList.add('dragging'); }   // 마우스는 지금처럼 바로 끌기
      try { h.setPointerCapture(e.pointerId); } catch (x) { /* 시험용 가짜 이벤트 */ }
      e.preventDefault();
      function onMove(ev) {
        if (ev.pointerId !== e.pointerId) return;
        var dy = ev.clientY - startY, y = mids[from] + dy;
        if (!dragging) {
          if (Math.abs(ev.clientX - startX) <= TAP_SLOP && Math.abs(dy) <= TAP_SLOP) return;   // 손 떨림: 아직 톡
          dragging = true; row.classList.add('dragging');
        }
        row.style.transform = 'translateY(' + dy + 'px)';
        to = 0; for (var i = 0; i < mids.length; i++) if (i !== from && y > mids[i]) to++;
        rows.forEach(function (r, i) {
          if (i === from) return;
          var shift = from < to && i > from && i <= to ? -hgt : from > to && i < from && i >= to ? hgt : 0;
          r.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
        });
      }
      function onUp(ev) {
        if (ev.pointerId !== e.pointerId) return;
        h.removeEventListener('pointermove', onMove); h.removeEventListener('pointerup', onUp); h.removeEventListener('pointercancel', onUp);
        rows.forEach(function (r) { r.style.transform = ''; r.classList.remove('dragging'); });
        if (dragging) { if (to !== from) done(from, to); return; }
        if (ev.type === 'pointerup' && finger && onTap && Date.now() - t0 <= TAP_MS &&
          Math.abs(ev.clientX - startX) <= TAP_SLOP && Math.abs(ev.clientY - startY) <= TAP_SLOP) onTap(from);
      }
      h.addEventListener('pointermove', onMove); h.addEventListener('pointerup', onUp); h.addEventListener('pointercancel', onUp);
    });
  }

  // v1.3.2 지도 보기 팝업: 이름·주소, (좌표 + 인터넷이면) OSM 미리보기, 구글·네이버·카카오 지도, 닫기. 링크 규칙은 장소 화면과 같음.
  function mapSheet(p, i) {
    var q = TN.mapQuery(p, true), g = TN.directions([p], TN.PC_WAYPOINTS)[0] || '';
    var hasLL = !!(p.lat && p.lng), online = navigator.onLine !== false;
    var h = '<div class="box mapbox"><h3><span class="num k-' + esc(p.kind) + '">' + (i + 1) + '</span> ' + esc(p.name || '(이름 없음)') + '</h3>' +
      '<div class="small">' + (p.address ? esc(p.address) : '<span class="muted">주소 없음</span>') + '</div>' +
      (hasLL ? '<div class="small muted">위치 ' + esc(p.lat + ', ' + p.lng) + '</div>' : '');
    if (hasLL && online) h += '<div class="mini" id="mini"><div class="tiles"></div><svg class="mpin" viewBox="0 0 12 16" aria-hidden="true"><path d="M6 0C2.7 0 0 2.6 0 5.9 0 10.3 6 16 6 16s6-5.7 6-10.1C12 2.6 9.3 0 6 0z"/><circle cx="6" cy="6" r="2.2"/></svg>' +
      '<a class="osm" href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a></div>';
    else h += '<div class="small muted mini-off">' + (hasLL ? '인터넷이 없어 지도 미리보기를 생략했습니다.' : '위치(좌표)가 없어 미리보기 없이 이름·주소로 찾습니다.') + '</div>';
    h += '<div class="maps">' +
      (g ? '<a class="btn" id="smg" href="' + esc(g) + '" target="_blank" rel="noopener">구글 지도</a>' : '') +
      (q ? '<a class="btn" id="smn" href="' + esc(TN.mapUrl('naver', q)) + '" target="_blank" rel="noopener">네이버 지도</a>' +
        '<a class="btn" id="smk" href="' + esc(TN.mapUrl('kakao', q)) + '" target="_blank" rel="noopener">카카오 지도</a>' : '') +
      (!g && !q ? '<div class="small muted">이름·주소·위치가 없어 지도를 열 수 없습니다.</div>' : '') +
      '</div><button class="btn" data-close>닫기</button></div>';
    $sheet.innerHTML = h; $sheet.hidden = false;
    var opened = Date.now();
    $sheet.onclick = function (e) {
      var b = e.target.closest('[data-close],a');
      if (b && b.tagName === 'A') { if (b.id) setTimeout(function () { $sheet.hidden = true; }, 0); return; }   // 지도를 열면 팝업은 닫는다
      // 손을 뗀 직후 따라오는 click이 바깥(배경)에 닿아 바로 닫히지 않게 잠깐 무시
      if ((e.target === $sheet && Date.now() - opened > 400) || b) $sheet.hidden = true;
    };
    var mini = document.getElementById('mini');
    if (mini) {
      var w = mini.clientWidth || 320, hh = mini.clientHeight || 160, tiles = TN.osmTiles(p.lat, p.lng, 16, w, hh, w > 500 ? 5 : 3), bad = 0;
      var box = mini.querySelector('.tiles');
      tiles.forEach(function (t) {
        var img = document.createElement('img');
        img.alt = ''; img.width = 256; img.height = 256; img.style.left = t.left + 'px'; img.style.top = t.top + 'px';
        img.onerror = function () { if (++bad >= Math.ceil(tiles.length / 2)) { mini.hidden = true; } };
        img.src = t.url; box.appendChild(img);
      });
    }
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
      var h = pasteBox() + '<label class="f" for="pn">이름</label><input class="t" id="pn" value="' + esc(p.name) + '">' +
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
      function setKind(k) { kind = k; Array.prototype.forEach.call(document.getElementById('kinds').children, function (c) { var x = c.getAttribute('data-kind'); c.className = x === kind ? 'on k-' + x : ''; }); }
      bindPaste(function (r, say) {
        if (r.name) document.getElementById('pn').value = r.name;
        if (r.address) document.getElementById('pa').value = r.address;
        document.getElementById('pl').value = r.lat ? r.lat + ', ' + r.lng : '';
        if (r.kind !== 'etc' && (isNew || p.name === '새 장소')) setKind(r.kind);
        if (r.link && !r.lat) document.getElementById('pm').value = TN.memoWithLink(val('pm'), r.link);
        commit();
        if (r.lat) { say('채웠습니다 (위치는 링크에서).'); return; }
        if (!r.name && !r.address) { say('짧은 링크만 있어 이름을 알 수 없습니다' + (r.relayWhy ? '(' + r.relayWhy + ')' : '') + '. 이름이나 주소를 넣어 주세요 (링크는 메모에 남김).'); return; }
        say('위치 찾는 중…');
        locate({ name: val('pn').trim(), address: val('pa').trim() }).then(function (g) {
          if (renderPlace.commit !== commit) return;   // 다른 화면으로 감
          if (!g.ok) { say('이름·주소를 채웠습니다. 위치는 못 찾았습니다(' + g.why + ').'); return; }
          document.getElementById('pl').value = g.lat + ', ' + g.lng;
          if (!val('pa').trim() && g.address) document.getElementById('pa').value = g.address;
          commit();
          say('채웠습니다 (위치: OpenStreetMap' + (g.byName ? ', 이름으로 찾음 — 맞는지 확인하세요' : '') + ').');
        });
      });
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

  // ---------- v1.3.0 구글 지도 공유·붙여넣기로 장소 넣기 ----------
  // 받은 공유 글은 화면을 그리기 전에 이 휴대폰 저장소(localStorage)에 먼저 넣어 둔다 → 넣기·버리기 전까지 잃지 않음(인터넷 없어도).
  var SHARE_KEY = 'tripnote-share', shareMem = null;
  function getShare() {
    try { var s = localStorage.getItem(SHARE_KEY); if (s) return JSON.parse(s); } catch (e) { /* 저장소 막힘 */ }
    return shareMem;
  }
  function setShare(v) {
    shareMem = v;
    try { if (v) localStorage.setItem(SHARE_KEY, JSON.stringify(v)); else localStorage.removeItem(SHARE_KEY); } catch (e) { /* 메모리에만 */ }
  }
  function takeShareFromUrl() {   // manifest share_target(GET): ?title=&text=&url=
    var sp; try { sp = new URLSearchParams(location.search); } catch (e) { return false; }
    var t = sp.get('title') || '', x = sp.get('text') || '', u = sp.get('url') || '';
    if (!t && !x && !u) return false;
    setShare({ title: t.slice(0, 2000), text: x.slice(0, 4000), url: u.slice(0, 2000), at: TN.now() });
    history.replaceState(null, '', location.pathname + '#/share');
    return true;
  }
  function shareBanner() {
    var s = getShare(); if (!s) return '';
    var r = TN.parseShare(s.title, s.text, s.url);
    return '<div class="card share-banner" id="shareBanner"><div class="row"><div class="grow small"><b>받은 장소</b><br><span class="muted">' + esc(r.name || r.link || '구글 지도 장소') +
      '</span></div><button class="btn primary" id="shareGo">넣기</button></div></div>';
  }
  function bindShareBanner() { var b = document.getElementById('shareGo'); if (b) b.onclick = function () { go('#/share'); }; }

  // "지금 여행": 오늘이 든 여행 → 다가오는 여행 → 최근에 고친 여행
  function todayStr() { return new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10); }
  function nowTrip(list) {
    var t = todayStr(), live = list.filter(function (d) { return !d.trip.deleted; });
    var cur = live.filter(function (d) { return d.trip.start <= t && t <= (d.trip.end || d.trip.start); })[0];
    if (cur) return cur;
    var up = live.filter(function (d) { return d.trip.start > t; }).sort(function (a, b) { return TN.cmp(a.trip.start, b.trip.start); })[0];
    if (up) return up;
    return live.slice().sort(function (a, b) { return TN.cmp(b.trip.updated, a.trip.updated); })[0] || null;
  }
  function defaultDate(d) { var ds = TN.dates(d), t = todayStr(); return ds.indexOf(t) >= 0 ? t : ds[0]; }

  // 좌표 찾기: OpenStreetMap Nominatim(키 없음, CORS 허용, 1초에 1번 이하). 머리글을 더하지 않음(사전 요청 피함).
  var geoLast = 0, geoCache = {};
  var geo = {
    fetch: function (u, o) { return fetch(u, o); },   // 시험에서 가짜로 바꿈
    wait: function (ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); },
    calls: []
  };
  function findCoord(q) {
    q = (q || '').trim();
    if (!q) return Promise.resolve({ ok: false, why: '찾을 주소·이름이 없음' });
    if (geoCache[q]) return Promise.resolve(geoCache[q]);
    if (navigator.onLine === false) return Promise.resolve({ ok: false, why: '인터넷 없음' });
    var gap = 1100 - (Date.now() - geoLast);
    return (gap > 0 ? geo.wait(gap) : Promise.resolve()).then(function () {
      geoLast = Date.now(); geo.calls.push(geoLast);
      var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, tm = ctl ? setTimeout(function () { ctl.abort(); }, 8000) : 0;
      return geo.fetch(TN.nominatimSearchUrl(q), ctl ? { signal: ctl.signal } : {}).then(function (r) {
        clearTimeout(tm);
        if (!r.ok) return { ok: false, why: 'OSM 오류(HTTP ' + r.status + ')' };
        return r.json().then(function (a) {
          var x = Array.isArray(a) && a[0], ll = x && TN.parseLatLng(String(x.lat) + ', ' + String(x.lon));
          if (!ll || !ll.lat) return { ok: false, why: 'OSM 결과 없음' };
          var res = { ok: true, lat: (+ll.lat).toFixed(7).replace(/\.?0+$/, ''), lng: (+ll.lng).toFixed(7).replace(/\.?0+$/, ''), address: TN.koreanOrder(x.name && (x.display_name || '').indexOf(x.name + ', ') === 0 ? x.display_name.slice(x.name.length + 2) : x.display_name || '') };
          geoCache[q] = res; return res;
        });
      }).catch(function () { clearTimeout(tm); return { ok: false, why: '인터넷 연결 실패' }; });
    });
  }
  // 주소 → 없으면 이름으로 찾기
  function locate(r) {
    if (r.lat && r.lng) return Promise.resolve({ ok: true, lat: r.lat, lng: r.lng, address: '', src: 'link' });
    return findCoord(r.address).then(function (g) {
      if (g.ok || !r.name || r.name === r.address) return g;
      return findCoord(r.name).then(function (g2) { if (g2.ok) g2.byName = true; return g2; });
    });
  }

  // v1.3.1 짧은 링크 풀기: config.js relayUrl의 중계(Cloudflare Worker)가 긴 주소를 돌려주면 그 주소에서 이름·좌표를 채운다.
  // 설정 없음·오프라인·실패면 r을 그대로 두고(지금 방식: 주소·이름으로 OSM) 이유만 r.relayWhy에 남긴다. 머리글을 더하지 않음(사전 요청 피함).
  var relay = { fetch: function (u, o) { return fetch(u, o); }, urls: [] };   // 시험에서 가짜로 바꿈
  function expandShort(r) {
    var base = (window.TN_CONFIG && window.TN_CONFIG.relayUrl) || '';
    if (!r.isShort || !r.link || r.lat) return Promise.resolve(r);
    if (!base) { r.relayWhy = '중계 설정 없음'; return Promise.resolve(r); }
    if (navigator.onLine === false) { r.relayWhy = '인터넷 없음'; return Promise.resolve(r); }
    var u = TN.relayRequestUrl(base, r.link); relay.urls.push(u);
    var ctl = typeof AbortController !== 'undefined' ? new AbortController() : null, tm = ctl ? setTimeout(function () { ctl.abort(); }, 8000) : 0;
    return relay.fetch(u, ctl ? { signal: ctl.signal } : {}).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (j) {
        clearTimeout(tm);
        if (!res.ok || !j || j.ok !== true || typeof j.url !== 'string') { r.relayWhy = (j && typeof j.message === 'string' && j.message.replace(/\.\s*$/, '')) || '링크 풀기 실패(HTTP ' + res.status + ')'; return r; }
        if (!TN.applyLongUrl(r, j.url)) r.relayWhy = (TN.isMapsUrl(j.url) && TN.parseMapUrl(j.url).error) || '풀린 링크에 장소가 없음';
        return r;
      });
    }).catch(function () { clearTimeout(tm); r.relayWhy = '링크 풀기 연결 실패'; return r; });
  }

  // 화면: 받은 장소 넣기 (안드로이드 공유로 들어오거나 받은 장소 배너에서)
  function renderShare(seq) {
    $back.hidden = false; $title.textContent = '받은 장소 넣기';
    var s = getShare();
    if (!s) { replace('#/'); return Promise.resolve(); }
    return db.allTrips().then(function (list) {
      if (seq !== renderSeq) return;
      list = list.filter(function (d) { return !d.trip.deleted; });
      var r = TN.parseShare(s.title, s.text, s.url), cur = nowTrip(list), kind = r.kind;
      var raw = [s.title, s.text, s.url].filter(Boolean).join('\n');
      var h = '<p class="small muted">구글 지도에서 받은 장소입니다. 이 장소 넣을까요? 내용을 고칠 수 있습니다.</p>' +
        '<label class="f" for="sn">이름</label><input class="t" id="sn" value="' + esc(r.name) + '" placeholder="장소 이름">' +
        '<label class="f" for="sa">주소</label><input class="t" id="sa" value="' + esc(r.address) + '" placeholder="(없으면 이름으로 위치를 찾습니다)">' +
        '<div class="small muted" id="sl">' + (!r.name && !r.address && r.link ? '짧은 링크만 받아 이름을 모릅니다. 이름을 넣어 주세요 (링크는 메모에 남김).' : r.lat ? '위치: ' + esc(r.lat + ', ' + r.lng) + ' (링크에서)' : r.link ? '위치: 넣을 때 주소로 찾습니다 (짧은 링크는 메모에 남김)' : '위치: 넣을 때 주소로 찾습니다') + '</div>' +
        '<label class="f">종류</label><div class="kinds" id="skinds">' + TN.KINDS.map(function (k, i) {
          return '<button data-kind="' + k + '" class="' + (kind === k ? 'on k-' + k : '') + '">' + TN.KIND_NAMES[i] + '</button>'; }).join('') + '</div>';
      if (!list.length) h += '<div class="empty">여행이 없습니다. 먼저 새 여행을 만드세요.<br>받은 장소는 넣거나 버릴 때까지 남아 있습니다.</div><div class="row end"><button class="btn primary" id="snew">+ 새 여행</button></div>';
      else h += '<div class="two"><div><label class="f" for="st">여행</label><select class="t" id="st">' + list.map(function (d) {
          return '<option value="' + esc(d.trip.id) + '"' + (d === cur ? ' selected' : '') + '>' + esc(d.trip.name || '(이름 없음)') + '</option>'; }).join('') + '</select></div>' +
        '<div><label class="f" for="sd">날짜</label><select class="t" id="sd"></select></div></div>';
      h += '<div class="err" id="ser">' + esc(r.error) + '</div>' +
        '<div class="row end"><button class="btn danger" id="sdrop">버리기</button>' + (list.length ? '<button class="btn primary" id="sok">넣기</button>' : '') + '</div>' +
        '<details class="small muted"><summary>받은 글 보기</summary><pre class="raw">' + esc(raw) + '</pre></details>';
      $app.innerHTML = h;
      function fillDates() {
        var sel = document.getElementById('sd'); if (!sel) return;
        var d = list.filter(function (x) { return x.trip.id === document.getElementById('st').value; })[0];
        var ds = d ? TN.dates(d) : [], def = d ? defaultDate(d) : '';
        sel.innerHTML = ds.map(function (x, i) { return '<option value="' + x + '"' + (x === def ? ' selected' : '') + '>' + esc(TN.dateLabel(x, i)) + '</option>'; }).join('');
      }
      if (list.length) { fillDates(); document.getElementById('st').onchange = fillDates; }
      document.getElementById('skinds').onclick = function (e) {
        var b = e.target.closest('[data-kind]'); if (!b) return;
        kind = b.getAttribute('data-kind');
        Array.prototype.forEach.call(this.children, function (c) { var k = c.getAttribute('data-kind'); c.className = k === kind ? 'on k-' + k : ''; });
      };
      document.getElementById('sdrop').onclick = function () { if (confirm('받은 장소를 버릴까요?')) { setShare(null); replace('#/'); } };
      var nb = document.getElementById('snew'); if (nb) nb.onclick = function () { go('#/edit/new'); };
      var ok = document.getElementById('sok');
      // v1.3.1 짧은 링크면 중계로 풀어 이름(비었을 때)·정확한 위치를 채운다. 푸는 동안(최대 8초) [넣기]를 잠깐 막는다.
      if (r.isShort && !r.lat && (window.TN_CONFIG && window.TN_CONFIG.relayUrl) && navigator.onLine !== false) {
        if (ok) ok.disabled = true;
        document.getElementById('sl').textContent = '짧은 링크 푸는 중…';
        expandShort(r).then(function () {
          if (seq !== renderSeq) return;
          var sn = document.getElementById('sn'), sa = document.getElementById('sa');
          if (!sn.value.trim() && r.name) sn.value = r.name;
          if (!sa.value.trim() && r.address) sa.value = r.address;
          if (r.lat && kind === 'etc' && r.kind !== 'etc') document.querySelector('#skinds [data-kind="' + r.kind + '"]').click();
          document.getElementById('sl').textContent = r.lat ? '위치: ' + r.lat + ', ' + r.lng + ' (링크에서)'
            : r.longUrl ? '위치: 넣을 때 주소·이름으로 찾습니다 (링크에 좌표 없음, 링크는 메모에 남김)'
            : '위치: 넣을 때 주소로 찾습니다 (짧은 링크를 풀지 못함: ' + (r.relayWhy || '') + ', 링크는 메모에 남김)';
          if (ok) ok.disabled = false;
        });
      }
      if (ok) ok.onclick = function () {
        var v = { name: document.getElementById('sn').value.trim(), address: document.getElementById('sa').value.trim(), lat: r.lat, lng: r.lng };
        if (!v.name && !v.address) { document.getElementById('ser').textContent = '이름이나 주소를 넣으세요.'; return; }
        var tid = document.getElementById('st').value, date = document.getElementById('sd').value;
        ok.disabled = true; document.getElementById('sl').textContent = '위치 찾는 중…';
        locate(v).then(function (g) {
          return db.getTrip(tid).then(function (d) {
            if (!d) throw new Error('여행을 찾지 못했습니다');
            var p = TN.addPlace(d, date, v.name || v.address, kind);
            TN.updatePlace(p, { name: v.name || v.address, kind: kind, address: v.address || (g.ok && g.address) || '', lat: g.ok ? g.lat : '', lng: g.ok ? g.lng : '',
              time: '', memo: r.link && !(g.ok && g.src === 'link') ? TN.memoWithLink('', r.link) : '', cost: 0 });
            return save(d).then(function () {
              setShare(null);
              var ds = TN.dates(d);
              toast(g.ok ? "'" + p.name + "'을(를) 넣었습니다" + (g.src === 'link' ? '' : g.byName ? ' (위치는 이름으로 찾음 — 맞는지 확인하세요)' : ' (위치: OpenStreetMap)')
                : "'" + p.name + "'을(를) 넣었습니다. 위치는 못 찾았습니다(" + g.why + '). 이름·주소로 지도 찾기는 됩니다.', 5000);
              replace('#/trip/' + tid + '/' + Math.max(0, ds.indexOf(date)));
            });
          });
        }).catch(function (e) { ok.disabled = false; fail(e); });
      };
    });
  }

  // 장소 화면의 "구글 지도 링크 붙여넣기" 칸: 붙여넣은 글로 이름·주소·위치·종류를 채운다
  function pasteBox() {
    return '<div class="card paste"><label class="f" for="gl">구글 지도 링크 붙여넣기</label><div class="row"><input class="t grow" id="gl" placeholder="구글 지도 → 공유 → 복사 한 글" autocomplete="off">' +
      '<button class="btn primary" id="glp">붙여넣기</button></div><div class="small muted" id="gls">구글 지도 앱에서 장소 [공유 → 복사] 후 [붙여넣기]. 버튼이 안 되면 칸을 길게 눌러 붙여넣기 하세요.</div></div>';
  }
  function bindPaste(apply) {
    var inp = document.getElementById('gl'), st = document.getElementById('gls');
    function run(text) {
      text = (text || '').trim(); if (!text) return;
      var r = TN.parseShare('', text, '');
      if (r.error) { st.textContent = r.error; return; }
      var my = run.seq = (run.seq || 0) + 1;
      st.textContent = r.isShort ? '짧은 링크 푸는 중…' : '채우는 중…';
      expandShort(r).then(function (r2) {
        if (my !== run.seq || !document.body.contains(st)) return;   // 그 사이 다시 붙였거나 다른 화면으로 감
        apply(r2, function (msg) { st.textContent = msg; });
      });
    }
    inp.addEventListener('paste', function () { setTimeout(function () { run(inp.value); }, 0); });
    inp.addEventListener('change', function () { run(inp.value); });
    document.getElementById('glp').onclick = function () {
      if (!navigator.clipboard || !navigator.clipboard.readText) { st.textContent = '이 브라우저는 클립보드 읽기를 못 합니다. 칸을 길게 눌러 붙여넣기 하세요.'; inp.focus(); return; }
      navigator.clipboard.readText().then(function (t) {
        if (!t || !t.trim()) { st.textContent = '클립보드가 비어 있습니다. 구글 지도에서 [공유 → 복사]를 먼저 하세요.'; return; }
        inp.value = t; run(t);
      }).catch(function () { st.textContent = '클립보드 읽기가 허용되지 않았습니다. 칸을 길게 눌러 붙여넣기 하세요.'; inp.focus(); });
    };
    bindPaste.run = run;   // 시험용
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
    else if (a[0] === 'share') p = renderShare(seq);
    else if (a[0] === 'gsave') p = renderGsave(seq, a[1], +a[2] || 0);
    else p = renderHome(seq);
    return Promise.resolve(p).catch(fail).then(function () { document.documentElement.setAttribute('data-ready', String(seq)); window.scrollTo(0, 0); });
  }
  $back.onclick = function () {
    if (depth > 0) { depth--; history.back(); return; }
    var a = location.hash.replace(/^#\//, '').split(/[/?]/);
    replace(a[0] === 'gsave' ? '#/trip/' + a[1] + '/' + (a[2] || 0) : a[0] === 'place' || a[0] === 'note' || (a[0] === 'edit' && a[1] !== 'new') ? '#/trip/' + a[1] + '/0' : '#/');
  };
  window.addEventListener('hashchange', route);
  window.TNAPP = { db: db, sync: sync, route: route, openRoute: openRoute, openAppRoute: openAppRoute, addFiles: function (f) { return renderNote.addFiles && renderNote.addFiles(f); },
    geo: geo, relay: relay, expandShort: expandShort, getShare: getShare, setShare: setShare, findCoord: findCoord, paste: function (t) { return bindPaste.run && bindPaste.run(t); } };
  takeShareFromUrl();
  route();

  // 인터넷 없이 열리게: 서비스 워커가 앱 파일을 저장
  if ('serviceWorker' in navigator && /^(https:|http:\/\/(localhost|127\.0\.0\.1))/.test(location.href)) {
    navigator.serviceWorker.register('./sw.js').catch(function (e) { console.warn('서비스 워커 등록 실패', e); });
  }
})();
