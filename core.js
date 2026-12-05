/* 여정노트 core: 데이터 형식·합치기·zip·구글 내보내기. PC(src\Model.cs·Zip.cs·Google.cs)와 글자 하나까지 같은 결과를 만든다. */
(function (global) {
  'use strict';
  var KINDS = ['food', 'sight', 'stay', 'cafe', 'etc'];
  var KIND_NAMES = ['맛집', '관광지', '숙소', '카페', '기타'];
  var PHOTO_RX = /^[0-9a-f]{64}\.(jpg|png|gif|webp)$/;
  var ID_RX = /^[0-9A-Za-z-]{1,64}$/;

  function str(v) { return v === undefined || v === null ? '' : typeof v === 'string' ? v : typeof v === 'number' || typeof v === 'boolean' ? String(v) : ''; }
  function num(v) { var n = typeof v === 'number' ? v : typeof v === 'string' ? parseInt(v, 10) : 0; return isFinite(n) ? Math.round(n) : 0; }
  function cmp(a, b) { return a < b ? -1 : a > b ? 1 : 0; }   // UTF-16 단위 비교 = C# string.CompareOrdinal
  function kindOk(k) { return KINDS.indexOf(k) >= 0 ? k : 'etc'; }
  function kindName(k) { var i = KINDS.indexOf(k); return i < 0 ? '기타' : KIND_NAMES[i]; }

  var clock = function () { return new Date(); };
  function now() { return clock().toISOString(); }
  function uuid() {
    if (global.crypto && crypto.randomUUID) return crypto.randomUUID();
    var b = new Uint8Array(16); crypto.getRandomValues(b);
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = Array.prototype.map.call(b, function (x) { return (x + 256).toString(16).slice(1); }).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  // ---------- 정해진 순서의 JSON ----------
  function tripObj(t) { return { id: str(t.id), name: str(t.name), start: str(t.start), end: str(t.end), updated: str(t.updated), deleted: t.deleted === true }; }
  function dayObj(d) { return { date: str(d.date), placeIds: (d.placeIds || []).filter(function (x) { return typeof x === 'string'; }), memo: str(d.memo), updated: str(d.updated) }; }
  function placeObj(p) {
    return { id: str(p.id), name: str(p.name), kind: kindOk(p.kind), address: str(p.address), lat: str(p.lat), lng: str(p.lng),
      time: str(p.time), memo: str(p.memo), cost: num(p.cost), updated: str(p.updated), deleted: p.deleted === true };
  }
  function noteObj(n) {
    return { id: str(n.id), target: str(n.target), text: str(n.text), photos: (n.photos || []).filter(function (x) { return typeof x === 'string'; }),
      created: str(n.created), updated: str(n.updated), deleted: n.deleted === true };
  }
  var J = JSON.stringify;

  function pick(a, b, js) {
    if (!a) return b; if (!b) return a;
    var c = cmp(a.updated, b.updated);
    if (c !== 0) return c > 0 ? a : b;
    return cmp(js(a), js(b)) >= 0 ? a : b;
  }
  function dedup(list, key, js) {
    var m = {}, order = [];
    list.forEach(function (x) { var k = key(x); if (!(k in m)) order.push(k); m[k] = pick(m[k], x, js); });
    return order.map(function (k) { return m[k]; });
  }
  var jsTrip = function (x) { return J(tripObj(x)); }, jsDay = function (x) { return J(dayObj(x)); },
      jsPlace = function (x) { return J(placeObj(x)); }, jsNote = function (x) { return J(noteObj(x)); };

  function normalize(d) {
    d.days.sort(function (a, b) { return cmp(a.date, b.date); });
    d.places.sort(function (a, b) { return cmp(a.id, b.id); });
    d.notes.sort(function (a, b) { return cmp(a.id, b.id); });
    return d;
  }

  function toJson(d) {
    normalize(d);
    return '{"format":"tripnote","version":1,"trip":' + jsTrip(d.trip) +
      ',"days":[' + d.days.map(jsDay).join(',') + ']' +
      ',"places":[' + d.places.map(jsPlace).join(',') + ']' +
      ',"notes":[' + d.notes.map(jsNote).join(',') + ']}';
  }

  function fromJson(text) {
    var r = JSON.parse(text);
    if (!r || r.format !== 'tripnote') throw new Error('여정노트 파일이 아닙니다');
    if (num(r.version) > 1) throw new Error('더 새 버전의 파일입니다. 웹앱을 새로 고치세요');
    if (!r.trip || !str(r.trip.id)) throw new Error('여행 정보가 없습니다');
    var arr = function (v) { return Array.isArray(v) ? v.filter(function (o) { return o && typeof o === 'object' && !Array.isArray(o); }) : []; };
    var d = {
      trip: tripObj(r.trip),
      days: arr(r.days).map(dayObj).filter(function (x) { return x.date; }),
      places: arr(r.places).map(placeObj).filter(function (x) { return x.id; }),
      notes: arr(r.notes).map(noteObj).filter(function (x) { return x.id; })
    };
    d.notes.forEach(function (n) { n.photos = n.photos.filter(function (p) { return PHOTO_RX.test(p); }); });
    d.days = dedup(d.days, function (x) { return x.date; }, jsDay);
    d.places = dedup(d.places, function (x) { return x.id; }, jsPlace);
    d.notes = dedup(d.notes, function (x) { return x.id; }, jsNote);
    return normalize(d);
  }

  function merge(a, b) {
    if (a.trip.id !== b.trip.id) throw new Error('다른 여행은 합칠 수 없습니다');
    var x = fromJson(toJson(a)), y = fromJson(toJson(b));
    return normalize({
      trip: pick(x.trip, y.trip, jsTrip),
      days: dedup(x.days.concat(y.days), function (v) { return v.date; }, jsDay),
      places: dedup(x.places.concat(y.places), function (v) { return v.id; }, jsPlace),
      notes: dedup(x.notes.concat(y.notes), function (v) { return v.id; }, jsNote)
    });
  }

  // ---------- 날짜 ----------
  function parseDate(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    var t = Date.UTC(+m[1], +m[2] - 1, +m[3]), dt = new Date(t);
    return dt.getUTCFullYear() === +m[1] && dt.getUTCMonth() === +m[2] - 1 && dt.getUTCDate() === +m[3] ? t : null;
  }
  function fmtDate(t) { return new Date(t).toISOString().slice(0, 10); }
  function dates(d) {
    var a = parseDate(d.trip.start), b = parseDate(d.trip.end), r = [];
    if (a === null) return r;
    if (b === null || b < a) b = a;
    for (var t = a; t <= b && r.length < 366; t += 86400000) r.push(fmtDate(t));
    return r;
  }
  function dateLabel(date, i) {
    var t = parseDate(date);
    if (t === null) return (i + 1) + '일차';
    var x = new Date(t);
    return (i + 1) + '일차 ' + (x.getUTCMonth() + 1) + '/' + x.getUTCDate() + '(' + '일월화수목금토'[x.getUTCDay()] + ')';
  }
  function checkTripInfo(name, start, end) {
    name = (name || '').trim(); start = (start || '').trim(); end = (end || '').trim();
    if (!name) return { error: '여행 이름을 넣으세요.' };
    var a = parseDate(start); if (a === null) return { error: '시작일을 고르세요.' };
    if (!end) end = start;
    var b = parseDate(end); if (b === null) return { error: '끝날을 고르세요.' };
    if (b < a) return { error: '끝날이 시작일보다 앞입니다.' };
    if ((b - a) / 86400000 > 365) return { error: '기간은 1년 이내로 넣으세요.' };
    return { name: name, start: start, end: end };
  }

  // ---------- 찾기·고치기 (PC TripDoc과 같은 규칙) ----------
  function create(name, start, end) { return { trip: { id: uuid(), name: name, start: start, end: end, updated: now(), deleted: false }, days: [], places: [], notes: [] }; }
  function findDay(d, date) { for (var i = 0; i < d.days.length; i++) if (d.days[i].date === date) return d.days[i]; return null; }
  function findPlace(d, id) { for (var i = 0; i < d.places.length; i++) if (d.places[i].id === id) return d.places[i]; return null; }
  function dayForEdit(d, date) { var x = findDay(d, date); if (!x) { x = { date: date, placeIds: [], memo: '', updated: '' }; d.days.push(x); } return x; }
  function placesOf(d, date) {
    var day = findDay(d, date), r = [], seen = {};
    if (!day) return r;
    day.placeIds.forEach(function (id) { if (seen[id]) return; seen[id] = 1; var p = findPlace(d, id); if (p && !p.deleted) r.push(p); });
    return r;
  }
  function dateOfPlace(d, id) { var ds = dates(d); for (var i = 0; i < ds.length; i++) { var x = findDay(d, ds[i]); if (x && x.placeIds.indexOf(id) >= 0) return ds[i]; } return null; }
  function costOf(d, date) { return placesOf(d, date).reduce(function (s, p) { return s + p.cost; }, 0); }
  function totalCost(d) { return dates(d).reduce(function (s, x) { return s + costOf(d, x); }, 0); }
  function notesOf(d, target) {
    return d.notes.filter(function (n) { return !n.deleted && n.target === target; })
      .sort(function (a, b) { return cmp(a.created, b.created) || cmp(a.id, b.id); });
  }
  function photoCount(d) { return d.notes.reduce(function (s, n) { return s + (n.deleted ? 0 : n.photos.length); }, 0); }
  function usedPhotos(d) {
    var m = {};
    d.notes.forEach(function (n) { if (!n.deleted) n.photos.forEach(function (p) { m[p] = 1; }); });
    return Object.keys(m).sort(cmp);
  }
  function setTripInfo(d, name, start, end) {
    if (d.trip.name === name && d.trip.start === start && d.trip.end === end) return false;
    d.trip.name = name; d.trip.start = start; d.trip.end = end; d.trip.updated = now(); return true;
  }
  function addPlace(d, date, name, kind) {
    var p = placeObj({ id: uuid(), name: name, kind: kind, updated: now() });
    d.places.push(p);
    var day = dayForEdit(d, date); day.placeIds.push(p.id); day.updated = now();
    return p;
  }
  function movePlace(d, date, from, to) {
    var vis = placesOf(d, date);
    if (from < 0 || from >= vis.length || to < 0 || to >= vis.length || from === to) return false;
    var p = vis.splice(from, 1)[0]; vis.splice(to, 0, p);
    var day = dayForEdit(d, date); day.placeIds = vis.map(function (x) { return x.id; }); day.updated = now();
    return true;
  }
  function movePlaceToDay(d, id, toDate) {
    var from = dateOfPlace(d, id);
    if (from === toDate) return false;
    if (from !== null) { var f = dayForEdit(d, from); f.placeIds = f.placeIds.filter(function (x) { return x !== id; }); f.updated = now(); }
    var t = dayForEdit(d, toDate); t.placeIds.push(id); t.updated = now();
    return true;
  }
  function deletePlace(d, id) {
    var p = findPlace(d, id); if (!p) return;
    p.deleted = true; p.updated = now();
    d.days.forEach(function (x) { var n = x.placeIds.length; x.placeIds = x.placeIds.filter(function (v) { return v !== id; }); if (x.placeIds.length !== n) x.updated = now(); });
  }
  function updatePlace(p, v) {
    var keys = ['name', 'kind', 'address', 'lat', 'lng', 'time', 'memo', 'cost'], changed = false;
    keys.forEach(function (k) { if (p[k] !== v[k]) changed = true; });
    if (!changed) return false;
    keys.forEach(function (k) { p[k] = v[k]; }); p.updated = now();
    return true;
  }
  function setDayMemo(d, date, memo) {
    var x = findDay(d, date);
    if ((x ? x.memo : '') === memo) return false;
    x = dayForEdit(d, date); x.memo = memo; x.updated = now(); return true;
  }
  function addNote(d, target, text, photos) {
    var t = now(), uniq = [];
    (photos || []).forEach(function (p) { if (uniq.indexOf(p) < 0) uniq.push(p); });
    var n = { id: uuid(), target: target, text: text, photos: uniq, created: t, updated: t, deleted: false };
    d.notes.push(n); return n;
  }
  function deleteNote(d, id) {
    d.notes.forEach(function (n) { if (n.id === id) { n.deleted = true; n.text = ''; n.photos = []; n.updated = now(); } });
  }
  // "37.5665, 126.978" → {lat, lng}. 빈 글은 지움. 틀리면 null.
  function parseLatLng(s) {
    s = (s || '').trim();
    if (!s) return { lat: '', lng: '' };
    var a = s.split(/[ ,]+/).filter(Boolean);
    if (a.length !== 2) return null;
    var re = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
    if (!re.test(a[0]) || !re.test(a[1])) return null;
    var x = parseFloat(a[0]), y = parseFloat(a[1]);
    if (x < -90 || x > 90 || y < -180 || y > 180) return null;
    return { lat: a[0], lng: a[1] };
  }

  // ---------- 지도·구글 ----------
  function utf8(s) { return new TextEncoder().encode(s); }
  function enc(s) {
    var b = utf8(s || ''), r = '';
    for (var i = 0; i < b.length; i++) {
      var c = b[i];
      if ((c >= 65 && c <= 90) || (c >= 97 && c <= 122) || (c >= 48 && c <= 57) || c === 45 || c === 95 || c === 46 || c === 126) r += String.fromCharCode(c);
      else r += '%' + (c < 16 ? '0' : '') + c.toString(16).toUpperCase();
    }
    return r;
  }
  function mapUrl(site, q) { q = enc((q || '').trim()); return site === 'kakao' ? 'https://map.kakao.com/link/search/' + q : 'https://map.naver.com/p/search/' + q; }
  function mapQuery(p, useAddress) {
    if (useAddress && p.address.trim()) return p.address.trim();
    return p.name.trim() ? p.name.trim() : p.address.trim();
  }
  function gPoint(p) { if (p.lat && p.lng) return p.lat + ',' + p.lng; if (p.address.trim()) return p.address.trim(); return p.name.trim(); }
  var PC_WAYPOINTS = 9, MOBILE_WAYPOINTS = 3;
  function directions(places, maxWp) {
    var pts = places.map(gPoint).filter(function (x) { return x !== ''; }), r = [];
    if (!pts.length) return r;
    if (pts.length === 1) return ['https://www.google.com/maps/search/?api=1&query=' + enc(pts[0])];
    var per = maxWp + 2;
    for (var s = 0; s < pts.length - 1; s += per - 1) {
      var e = Math.min(pts.length - 1, s + per - 1);
      var u = 'https://www.google.com/maps/dir/?api=1&origin=' + enc(pts[s]) + '&destination=' + enc(pts[e]);
      if (e - s > 1) u += '&waypoints=' + pts.slice(s + 1, e).map(enc).join('%7C');
      r.push(u);
    }
    return r;
  }
  // v1.3.2 지도 보기 미리보기: OSM 타일(키 없음) n×n장을 붙여 좌표가 가운데 오게 한다. 반환: 타일 주소와 상자 안 위치(px)
  function osmTiles(lat, lng, z, w, h, n) {
    z = z || 16; w = w || 320; h = h || 160; n = n || 3;
    var s = Math.pow(2, z), la = Math.max(-85.05, Math.min(85.05, +lat)) * Math.PI / 180;
    var fx = ((+lng + 180) / 360) * s, fy = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * s;
    var tx = Math.floor(fx), ty = Math.floor(fy), half = (n - 1) / 2, r = [];
    for (var j = 0; j < n; j++) for (var i = 0; i < n; i++) {
      var x = tx - half + i, y = ty - half + j;
      if (y < 0 || y >= s) continue;
      r.push({ url: 'https://tile.openstreetmap.org/' + z + '/' + ((x % s) + s) % s + '/' + y + '.png',
        left: Math.round(w / 2 + (x - fx) * 256), top: Math.round(h / 2 + (y - fy) * 256) });
    }
    return r;
  }
  // 지운 여행의 "지움 표시": 여행 정보만 남기고 내용은 비운다 (src\Model.cs Tombstone과 같음)
  function tombstone(t) { return { trip: { id: t.id, name: t.name, start: t.start, end: t.end, updated: t.updated, deleted: true }, days: [], places: [], notes: [] }; }

  // 구글 지도 앱으로 하루 전체 경로 (v1.2.0). 구글 문서: 경유지는 휴대폰 브라우저 3개, 그 밖(앱 포함) 9개까지.
  // platform: 'android' → intent(앱이 없으면 fallbackUrl로), 'ios' → comgooglemapsurl://, 그 밖 → https 주소 그대로
  var APP_WAYPOINTS = 9;
  function appRoute(places, platform, fallbackUrl) {
    return directions(places, APP_WAYPOINTS).map(function (u) {
      var rest = u.replace(/^https:\/\//, '');
      if (platform === 'android') return 'intent://' + rest + '#Intent;scheme=https;package=com.google.android.apps.maps;' +
        (fallbackUrl ? 'S.browser_fallback_url=' + encodeURIComponent(fallbackUrl) + ';' : '') + 'end';
      if (platform === 'ios') return 'comgooglemapsurl://' + rest;
      return u;
    });
  }
  // ---------- 구글 지도 링크·공유 글 (v1.3.0, PC src\MapLink.cs FindUrl·IsShort·IsMapsUrl·Parse와 같은 규칙) ----------
  var URL_RX = /https?:\/\/[^\s<>"']+/gi, RX_3D4D = /!3d(-?\d{1,3}(?:\.\d+)?)!4d(-?\d{1,3}(?:\.\d+)?)/, RX_AT = /\/@(-?\d{1,3}\.\d+),(-?\d{1,3}\.\d+)/;
  var RX_PAIR = /^\s*(?:loc:)?\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/, RX_GHOST = /^(?:www\.|maps\.)?google\.(?:com|co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})$/;
  function U(u) { try { var x = new URL(u); return x.protocol === 'https:' || x.protocol === 'http:' ? x : null; } catch (e) { return null; } }
  function isShortMapUrl(u) {
    var x = U(u); if (!x) return false;
    var h = x.hostname.toLowerCase(), p = x.pathname;
    return (h === 'maps.app.goo.gl' && p.length > 1) || (h === 'goo.gl' && p.indexOf('/maps/') === 0) || (h === 'g.co' && p.indexOf('/kgs/') === 0);
  }
  function isMapsUrl(u) {
    var x = U(u); if (!x) return false;
    var h = x.hostname.toLowerCase();
    if (!RX_GHOST.test(h)) return false;
    return h.indexOf('maps.') === 0 || x.pathname === '/maps' || x.pathname.indexOf('/maps/') === 0;
  }
  function findMapUrl(text) {
    if (!text || text.length > 4000) return null;
    var m = String(text).match(URL_RX) || [];
    for (var i = 0; i < m.length; i++) { var u = m[i].replace(/[.,;)\]>]+$/, ''); if (isMapsUrl(u) || isShortMapUrl(u)) return u; }
    return null;
  }
  function dec(s) { try { return decodeURIComponent(s.replace(/\+/g, ' ')); } catch (e) { return s; } }
  function coordNum(s, min, max) {   // PC MapLink.Num: 범위 안, 0은 안 됨, 소수 7자리, 뒤 0 뺌
    var v = parseFloat(s);
    if (!/^-?\d+(\.\d+)?$/.test(s) || !isFinite(v) || v < min || v > max || v === 0) return null;
    var r = (Math.round(v * 1e7) / 1e7).toFixed(7).replace(/\.?0+$/, '');
    return r === '-0' ? '0' : r;
  }
  function setPair(m, a, b) { var la = coordNum(a, -90, 90), ln = coordNum(b, -180, 180); if (la === null || ln === null) return false; m.lat = la; m.lng = ln; return true; }
  function urlQuery(x) {
    var d = {};
    x.search.replace(/^\?/, '').split('&').forEach(function (part) {
      if (!part) return; var i = part.indexOf('='), k = dec(i < 0 ? part : part.slice(0, i)).toLowerCase(), v = i < 0 ? '' : dec(part.slice(i + 1));
      if (!(k in d)) d[k] = v;
    });
    return d;
  }
  // 긴 구글 지도 주소 → {name, lat, lng, address, url, error} (인터넷 안 씀)
  function parseMapUrl(url) {
    var m = { name: '', lat: '', lng: '', address: '', url: url, error: '' }, x = U(url);
    if (!x || !isMapsUrl(url)) { m.error = '구글 지도 링크가 아닙니다.'; return m; }
    var path = x.pathname, seg = path.split('/'), i, a, b;
    if (path.indexOf('/maps/dir') === 0) { m.error = "길찾기 링크입니다. 장소 하나를 '공유' 한 링크를 넣으세요."; return m; }
    var q = urlQuery(x);
    for (i = 0; i + 1 < seg.length; i++)
      if ((seg[i] === 'place' || seg[i] === 'search') && seg[i + 1] !== '' && seg[i + 1].charAt(0) !== '@' && seg[i + 1].indexOf('data=') !== 0) { m.name = dec(seg[i + 1]).trim(); break; }
    a = RX_3D4D.exec(url);
    if (!(a && setPair(m, a[1], a[2]))) {
      b = RX_AT.exec(path);
      if (!(b && setPair(m, b[1], b[2])))
        ['q', 'query', 'll', 'center', 'daddr', 'destination'].some(function (k) { var p = k in q ? RX_PAIR.exec(q[k]) : null; return !!(p && setPair(m, p[1], p[2])); });
    }
    if (m.name === '')
      ['q', 'query'].some(function (k) {
        var v = q[k]; if (v === undefined || !v.trim() || RX_PAIR.test(v)) return false;
        v = v.trim(); var c = v.indexOf(',');
        if (c > 0 && !m.lat) { m.name = v.slice(0, c).trim(); m.address = v.slice(c + 1).trim(); } else m.name = v;
        return true;
      });
    var nm = RX_PAIR.exec(m.name);
    if (nm) { if (!m.lat) setPair(m, nm[1], nm[2]); m.name = ''; }
    if (m.name.length > 200) m.name = m.name.slice(0, 200);
    if (m.name === '' && !m.lat) m.error = '이 링크에서 장소 이름이나 위치를 찾지 못했습니다.';
    return m;
  }

  // 휴대폰 공유 글(제목·글·주소) 또는 붙여넣은 글 → 장소 후보.
  // 안드로이드 구글 지도 앱: "이름\n주소\n(★ 평점 · 분류)\nhttps://maps.app.goo.gl/…" 꼴(줄 순서는 보장 안 됨), 아이폰 링크 복사: 링크만.
  // 결과: {name, address, lat, lng, link, isShort, category, kind, error}
  var GENERIC_TITLE = /^(google\s*(maps|지도)|구글\s*지도|지도|maps?|공유|share|위치 공유)$/i;
  var RX_PHONE = /^\+?[\d\s()-]{7,}$/;
  var RX_RATING = /[★☆]|^\d([.,]\d)?\s*(\(|\*|★|·|$)/;
  function looksAddress(s) {
    return /\d/.test(s) && /(시|군|구|동|읍|면|리|로|길|번지|도|가)\b|(시|군|구|동|읍|면|리|로|길|번지)\s|[,，]|\d{3,}|street|st\.|ave|road|rd\.|blvd|japan|日本|〒/i.test(s) || /^(대한민국|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청|충북|충남|전라|전북|전남|경상|경북|경남|제주)/.test(s);
  }
  function guessKind(s) {
    s = s || '';
    if (/카페|커피|cafe|coffee|베이커리|빵|디저트|bakery|dessert|티룸|tea/i.test(s)) return 'cafe';
    if (/호텔|모텔|숙소|리조트|펜션|게스트하우스|민박|hostel|hotel|resort|inn|ryokan|료칸|lodging/i.test(s)) return 'stay';
    if (/식당|음식|맛집|레스토랑|국수|국밥|고기|구이|횟집|분식|치킨|피자|버거|라멘|스시|초밥|우동|한식|중식|일식|양식|술집|bar|pub|restaurant|food|ramen|sushi|bbq|grill|diner|bistro/i.test(s)) return 'food';
    if (/관광|명소|박물관|미술관|공원|해변|해수욕장|사찰|성당|궁궐|전망대|폭포|시장|유적|museum|park|beach|temple|shrine|castle|tourist|attraction|landmark|gallery|viewpoint|market/i.test(s)) return 'sight';
    return '';
  }
  function parseShare(title, text, url) {
    var all = [title, text, url].map(str).join('\n');
    var r = { name: '', address: '', lat: '', lng: '', link: '', isShort: false, category: '', kind: '', error: '' };
    var link = findMapUrl(all);
    if (link) {
      r.link = link; r.isShort = isShortMapUrl(link);
      if (!r.isShort) {
        var p = parseMapUrl(link);
        if (p.error && /길찾기/.test(p.error)) { r.error = p.error; return r; }
        r.name = p.name; r.address = p.address; r.lat = p.lat; r.lng = p.lng;
      }
    }
    // 글 줄: 링크·평점·전화·빈 줄을 빼고 이름·주소를 고른다
    var lines = [];
    [title, text].map(str).join('\n').split(/\r?\n/).forEach(function (ln) {
      ln = ln.replace(URL_RX, ' ').replace(/\s+/g, ' ').trim().replace(/^[-–·•:]+|[-–·•:]+$/g, '').trim();
      if (!ln || GENERIC_TITLE.test(ln) || RX_PHONE.test(ln) || lines.indexOf(ln) >= 0) return;
      if (RX_RATING.test(ln)) { var c = ln.split(/·/).slice(1).join('·').trim(); if (c && !r.category) r.category = c; return; }
      lines.push(ln);
    });
    if (!r.name && lines.length) {
      // 한 줄에 "이름 주소 전화"가 붙어 온 경우는 그대로 이름으로 (고칠 수 있게 보여 줌)
      r.name = lines[0];
      lines = lines.slice(1);
    } else lines = lines.filter(function (x) { return x !== r.name; });
    if (!r.address) for (var i = 0; i < lines.length; i++) if (looksAddress(lines[i])) { r.address = lines[i]; lines.splice(i, 1); break; }
    if (!r.category) for (var j = 0; j < lines.length; j++) if (guessKind(lines[j])) { r.category = lines[j]; break; }
    if (r.name.length > 200) r.name = r.name.slice(0, 200);
    if (r.address.length > 300) r.address = r.address.slice(0, 300);
    r.kind = guessKind(r.category) || guessKind(r.name) || 'etc';
    if (!r.link) r.error = '구글 지도 링크가 없습니다. 구글 지도에서 장소 [공유] 한 글을 넣으세요.';
    return r;
  }
  // OSM 주소 "110, 세종대로, …, 서울특별시, 04524, 대한민국" → "서울특별시 … 세종대로 110" (PC Geo.KoreanOrder와 같음)
  function koreanOrder(a) {
    a = a || '';
    if (!/대한민국\s*$/.test(a)) return a;
    return a.split(',').map(function (x) { return x.trim(); }).filter(function (x) { return x && x !== '대한민국' && !/^\d{5}$/.test(x); }).reverse().join(' ');
  }
  function nominatimSearchUrl(q) { return 'https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&accept-language=ko&q=' + enc(q); }
  // v1.3.1 짧은 링크 중계(relay\worker.js): GET <relayUrl>?u=<짧은 링크> → {ok, url(긴 주소)}. 이름·좌표는 여기서 parseMapUrl로 뽑는다(PC와 같은 규칙).
  function relayRequestUrl(base, link) {
    base = str(base).trim(); if (!base || !link) return '';
    return base.replace(/[?#].*$/, '') + '?u=' + encodeURIComponent(link);
  }
  // 중계가 준 긴 주소로 공유 결과(r)를 채운다. 좌표는 링크 것을 쓰고, 이름·주소는 비었을 때만(공유 글의 이름을 그대로 둠). 채운 것이 있으면 true.
  function applyLongUrl(r, url) {
    if (!url || isShortMapUrl(url) || !isMapsUrl(url)) return false;
    var p = parseMapUrl(url); if (p.error && !p.lat && !p.name) return false;
    var got = false;
    if (p.lat && p.lng) { r.lat = p.lat; r.lng = p.lng; got = true; }
    if (!r.name && p.name) { r.name = p.name; got = true; }
    if (!r.address && p.address) r.address = p.address;
    if (got) { r.longUrl = url; r.kind = guessKind(r.category) || guessKind(r.name) || 'etc'; if (r.error && r.name) r.error = ''; }
    return got;
  }
  // 짧은 링크를 풀지 못했을 때(중계 없음·실패) 메모 칸에 남겨 둔다. PC 여정노트에서 복사해 넣으면 좌표를 채울 수 있다.
  function memoWithLink(memo, link) {
    memo = memo || '';
    if (!link || memo.indexOf(link) >= 0) return memo;
    return (memo ? memo.replace(/\s+$/, '') + '\n' : '') + '구글 지도: ' + link;
  }

  function n0(n) { return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function csvCell(s) { s = s || ''; return /[,"\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
  function myMapsCsv(d, ds) {
    // v1.3.4: 일자·종류 묶음 순서로, 마지막 칸 "묶음". 넣을 수 없는 장소는 뺌. (src\Google.cs MyMapsCsv와 같음)
    var out = '﻿이름,종류,주소,위도,경도,날짜,순서,시간,예상비용,메모,묶음\r\n';
    groups(d, ds).forEach(function (g) {
      g.places.forEach(function (op) {
        var p = op.place;
        out += [csvCell(p.name), csvCell(kindName(p.kind)), csvCell(p.address), csvCell(p.lat), csvCell(p.lng), csvCell(g.date),
          String(op.order), csvCell(p.time), String(p.cost), csvCell(p.memo), csvCell(g.name)].join(',') + '\r\n';
      });
    });
    return out;
  }
  function x(s) { return (s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;'); }
  var ICONS = ['red-circle', 'grn-circle', 'blu-circle', 'ylw-circle', 'wht-circle'];
  // listName: 내 지도에 보일 지도 이름(v1.3.4 캡틴이 정한 목록 이름). 비면 여행 이름. (src\Google.cs Kml과 같음)
  function kml(d, ds, listName) {
    var title = (listName || '').trim();
    var s = '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2">\n<Document>\n<name>' + x(title || d.trip.name) + '</name>\n';
    KINDS.forEach(function (k, i) {
      s += '<Style id="kind-' + k + '"><IconStyle><scale>1.1</scale><Icon><href>https://maps.google.com/mapfiles/kml/paddle/' + ICONS[i] +
        '.png</href></Icon></IconStyle><LabelStyle><scale>0.9</scale></LabelStyle></Style>\n';
    });
    var data = function (n, v) { return '<Data name="' + x(n) + '"><value>' + x(v) + '</value></Data>'; };
    groups(d, ds).forEach(function (g) {
      s += '<Folder>\n<name>' + x(g.name) + '</name>\n';
      g.places.forEach(function (op) {
        var p = op.place, o = String(op.order);
        var desc = [kindName(p.kind)];
        if (p.time) desc.push(p.time);
        if (p.cost !== 0) desc.push(n0(p.cost) + '원');
        if (p.address) desc.push(p.address);
        if (p.memo) desc.push(p.memo);
        s += '<Placemark>\n<name>' + o + '. ' + x(p.name) + '</name>\n<description>' + x(desc.join(' · ')) + '</description>\n' +
          '<styleUrl>#kind-' + kindOk(p.kind) + '</styleUrl>\n<ExtendedData>' + data('종류', kindName(p.kind)) + data('날짜', g.date) + data('순서', o) +
          data('주소', p.address) + data('메모', p.memo) + '</ExtendedData>\n';
        s += p.lat && p.lng ? '<Point><coordinates>' + x(p.lng) + ',' + x(p.lat) + ',0</coordinates></Point>\n' : '<address>' + x(p.address || p.name) + '</address>\n';
        s += '</Placemark>\n';
      });
      s += '</Folder>\n';
    });
    return s + '</Document>\n</kml>\n';
  }
  // v1.3.4 일자·종류별 묶음 (src\Google.cs Groups와 같음): 날짜 → 종류(맛집·관광지·숙소·카페·기타) → 그 날 순서. 이름 "1일차 3/1(월) · 맛집"
  function groups(d, ds) {
    var r = [], all = dates(d);
    ds.forEach(function (date) {
      var ps = placesOf(d, date), day = all.indexOf(date) + 1;
      KINDS.forEach(function (k) {
        var g = { date: date, day: day, kind: k, name: dateLabel(date, day - 1) + ' · ' + kindName(k), short: day + '일차 · ' + kindName(k), places: [] };
        ps.forEach(function (p, i) { if (kindOk(p.kind) === k && usable(p)) g.places.push({ order: i + 1, place: p }); });
        if (g.places.length) r.push(g);
      });
    });
    return r;
  }

  // ---------- v1.3.4 구글 지도에 목록으로 저장 (src\Google.cs SavePlan·SaveUrl·ListFileName과 같은 결과) ----------
  function hasLoc(p) { return !!(p.lat && p.lng); }
  function usable(p) { return hasLoc(p) || !!p.address.trim() || !!p.name.trim(); }
  function saveQuery(p) {   // 이름+주소 → 위치(핀) → 주소 → 이름
    var n = p.name.trim(), a = p.address.trim();
    if (n && a) return n + ' ' + a;
    if (hasLoc(p)) return p.lat + ',' + p.lng;
    return a || n;
  }
  function saveUrl(p) { var q = saveQuery(p); return q ? 'https://www.google.com/maps/search/?api=1&query=' + enc(q) : ''; }
  function showName(p) { return p.name.trim() || '(이름 없음)'; }
  function savePlan(d, ds) {   // 순서는 groups와 같음. 글: "1일차 · 맛집 · 2. 이름"
    var r = { items: [], noLoc: [], skipped: [] }, all = dates(d);
    groups(d, ds).forEach(function (g) {
      g.places.forEach(function (op) {
        var p = op.place, label = g.short + ' · ' + op.order + '. ' + showName(p);
        if (!hasLoc(p)) r.noLoc.push(label);
        r.items.push({ date: g.date, group: g.short, day: g.day, order: op.order, place: p, label: label, url: saveUrl(p), hasLoc: hasLoc(p) });
      });
    });
    ds.forEach(function (date) {
      placesOf(d, date).forEach(function (p, i) { if (!usable(p)) r.skipped.push((all.indexOf(date) + 1) + '일차 · ' + kindName(p.kind) + ' · ' + (i + 1) + '. ' + showName(p)); });
    });
    return r;
  }
  function listFileName(listName, ext) {
    var n = (listName || '').trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
    if (n.length > 60) n = n.slice(0, 60);
    n = n.trim().replace(/[. ]+$/, '');
    return (n || '여정노트') + '.' + ext;
  }

  // ---------- zip (저장 방식, 고정 시각, 정해진 순서) ----------
  var CRC = (function () { var t = new Uint32Array(256); for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zipWrite(entries) {   // [{name, data: Uint8Array}]
    var size = 22, i;
    var meta = entries.map(function (e) { var n = utf8(e.name); size += 30 + n.length + e.data.length + 46 + n.length; return { n: n, crc: crc32(e.data) }; });
    var out = new Uint8Array(size), v = new DataView(out.buffer), p = 0, offs = [];
    function u16(x) { v.setUint16(p, x, true); p += 2; } function u32(x) { v.setUint32(p, x >>> 0, true); p += 4; }
    for (i = 0; i < entries.length; i++) {
      var e = entries[i], m = meta[i]; offs.push(p);
      u32(0x04034b50); u16(20); u16(0x0800); u16(0); u16(0); u16(0x21); u32(m.crc); u32(e.data.length); u32(e.data.length); u16(m.n.length); u16(0);
      out.set(m.n, p); p += m.n.length; out.set(e.data, p); p += e.data.length;
    }
    var cd = p;
    for (i = 0; i < entries.length; i++) {
      var e2 = entries[i], m2 = meta[i];
      u32(0x02014b50); u16(20); u16(20); u16(0x0800); u16(0); u16(0); u16(0x21); u32(m2.crc); u32(e2.data.length); u32(e2.data.length);
      u16(m2.n.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(offs[i]);
      out.set(m2.n, p); p += m2.n.length;
    }
    var cds = p - cd;
    u32(0x06054b50); u16(0); u16(0); u16(entries.length); u16(entries.length); u32(cds); u32(cd); u16(0);
    return out;
  }
  function inflateRaw(b) {
    if (typeof DecompressionStream === 'undefined') return Promise.reject(new Error('이 브라우저는 압축된 zip을 못 엽니다. PC 여정노트에서 내보낸 파일을 쓰세요.'));
    var ds = new DecompressionStream('deflate-raw');
    var stream = new Blob([b]).stream().pipeThrough(ds);
    return new Response(stream).arrayBuffer().then(function (ab) { return new Uint8Array(ab); });
  }
  function zipRead(z) {   // → Promise<{name: Uint8Array}>
    var v = new DataView(z.buffer, z.byteOffset, z.byteLength), eocd = -1;
    for (var i = z.length - 22; i >= 0 && i >= z.length - 22 - 65535; i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    if (eocd < 0) return Promise.reject(new Error('zip 파일이 아닙니다'));
    var count = v.getUint16(eocd + 10, true), p = v.getUint32(eocd + 16, true), jobs = [], out = {};
    var dec = new TextDecoder('utf-8');
    for (var k = 0; k < count; k++) {
      if (p + 46 > z.length || v.getUint32(p, true) !== 0x02014b50) return Promise.reject(new Error('zip 목록이 깨졌습니다'));
      var method = v.getUint16(p + 10, true), crc = v.getUint32(p + 16, true), cs = v.getUint32(p + 20, true), us = v.getUint32(p + 24, true);
      var nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), loc = v.getUint32(p + 42, true);
      var name = dec.decode(z.subarray(p + 46, p + 46 + nl)).replace(/\\/g, '/');   // 일부 프로그램은 폴더를 \ 로 씀
      p += 46 + nl + xl + cl;
      if (/\/$/.test(name)) continue;
      if (loc + 30 > z.length || v.getUint32(loc, true) !== 0x04034b50) return Promise.reject(new Error('zip 항목이 깨졌습니다'));
      var data = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true);
      if (data + cs > z.length) return Promise.reject(new Error('zip 항목 크기 오류'));
      var raw = z.slice(data, data + cs);
      (function (name, method, crc, us, raw) {
        var pr = method === 0 ? Promise.resolve(raw) : method === 8 ? inflateRaw(raw) : Promise.reject(new Error('지원하지 않는 압축 방식: ' + method));
        jobs.push(pr.then(function (b) {
          if (b.length !== us || crc32(b) !== crc) throw new Error('zip 내용 검사(CRC) 실패: ' + name);
          out[name] = b;
        }));
      })(name, method, crc, us, raw);
    }
    return Promise.all(jobs).then(function () { return out; });
  }

  function sha256hex(b) {
    return crypto.subtle.digest('SHA-256', b).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h), function (x) { return (x + 256).toString(16).slice(1); }).join('');
    });
  }
  function photoExt(b) {
    if (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8) return 'jpg';
    if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4E && b[3] === 0x47) return 'png';
    if (b.length > 6 && b[0] === 71 && b[1] === 73 && b[2] === 70) return 'gif';
    if (b.length > 12 && b[0] === 82 && b[1] === 73 && b[2] === 70 && b[3] === 70 && b[8] === 87 && b[9] === 69 && b[10] === 66 && b[11] === 80) return 'webp';
    return null;
  }
  function exportFileName(d) {
    var n = d.trip.name.trim().replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
    return (n || '여행') + '_' + d.trip.start.replace(/-/g, '') + '.tripnote';
  }

  global.TN = {
    KINDS: KINDS, KIND_NAMES: KIND_NAMES, PHOTO_RX: PHOTO_RX, ID_RX: ID_RX, PC_WAYPOINTS: PC_WAYPOINTS, MOBILE_WAYPOINTS: MOBILE_WAYPOINTS, APP_WAYPOINTS: APP_WAYPOINTS, appRoute: appRoute, tombstone: tombstone,
    setClock: function (f) { clock = f; }, now: now, uuid: uuid, kindName: kindName, cmp: cmp, n0: n0,
    toJson: toJson, fromJson: fromJson, merge: merge, normalize: normalize,
    dates: dates, dateLabel: dateLabel, parseDate: parseDate, checkTripInfo: checkTripInfo,
    create: create, findDay: findDay, findPlace: findPlace, placesOf: placesOf, dateOfPlace: dateOfPlace, costOf: costOf, totalCost: totalCost,
    notesOf: notesOf, photoCount: photoCount, usedPhotos: usedPhotos, setTripInfo: setTripInfo, addPlace: addPlace, movePlace: movePlace,
    movePlaceToDay: movePlaceToDay, deletePlace: deletePlace, updatePlace: updatePlace, setDayMemo: setDayMemo, addNote: addNote, deleteNote: deleteNote,
    parseLatLng: parseLatLng, enc: enc, mapUrl: mapUrl, mapQuery: mapQuery, directions: directions, osmTiles: osmTiles, myMapsCsv: myMapsCsv, kml: kml, groups: groups, savePlan: savePlan, saveUrl: saveUrl, listFileName: listFileName,
    findMapUrl: findMapUrl, isShortMapUrl: isShortMapUrl, isMapsUrl: isMapsUrl, parseMapUrl: parseMapUrl, parseShare: parseShare, guessKind: guessKind,
    koreanOrder: koreanOrder, nominatimSearchUrl: nominatimSearchUrl, memoWithLink: memoWithLink, relayRequestUrl: relayRequestUrl, applyLongUrl: applyLongUrl,
    crc32: crc32, zipWrite: zipWrite, zipRead: zipRead, sha256hex: sha256hex, photoExt: photoExt, utf8: utf8, exportFileName: exportFileName
  };
})(typeof window !== 'undefined' ? window : self);
