/* 여정노트 구글 드라이브 맞추기 (v1.2.0). 서버 없음: 이 휴대폰 ↔ 사용자 자신의 구글 드라이브 "여정노트" 폴더.
   로그인 = Google Identity Services 토큰 모델(클라이언트 비밀 없음), 권한 = drive.file(이 앱이 만든 파일만).
   맞추기 규칙은 src\Drive.cs DriveSync와 같다(분석.md 5절). 토큰은 메모리에만 두고 저장·기록하지 않는다. */
(function (global) {
  'use strict';
  var TN = global.TN, cfg = global.TN_CONFIG || {};
  var SCOPE = 'https://www.googleapis.com/auth/drive.file', FOLDER = '여정노트', KEY = 'tripnote.google';
  var Q_TRIP = "appProperties has { key='tripnote' and value='trip' } and trashed=false";
  var Q_PHOTO = "appProperties has { key='tripnote' and value='photo' } and trashed=false";
  var Q_FOLDER = "mimeType='application/vnd.google-apps.folder' and appProperties has { key='tripnote' and value='root' } and trashed=false";
  var MIME = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };

  function DriveError(msg, kind) { var e = new Error(msg); e.kind = kind || ''; return e; }   // kind: 'login' | 'offline' | ''

  function Sync(db) {
    this.db = db; this.token = ''; this.exp = 0; this.busy = false; this.again = false; this.timer = 0;
    this.status = ''; this.last = null; this.onchange = null; this.onresult = null; this.gisLoading = null; this.client = null;
    var s = {}; try { s = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { s = {}; }
    this.state = { on: !!s.on, email: s.email || '', lastSync: s.lastSync || '', auto: s.auto !== false };   // 토큰은 넣지 않는다
    this.api = cfg.driveApi || 'https://www.googleapis.com';
  }
  Sync.prototype.configured = function () { return !!(cfg.googleClientId && String(cfg.googleClientId).trim()); };
  Sync.prototype.saveState = function () { try { localStorage.setItem(KEY, JSON.stringify(this.state)); } catch (e) { /* 저장 안 되는 브라우저 */ } };
  Sync.prototype.hasToken = function () { return !!this.token && Date.now() < this.exp - 60000; };
  Sync.prototype.changed = function () { if (this.onchange) try { this.onchange(); } catch (e) { console.warn(e); } };

  // 구글 로그인 스크립트: 설정이 있고 인터넷이 될 때만 미리 불러 둔다(버튼을 누른 그 순간 팝업을 열어야 막히지 않음)
  Sync.prototype.loadGis = function () {
    var self = this;
    if (!self.configured()) return Promise.reject(DriveError('맞추기 설정 전입니다'));
    if (global.google && global.google.accounts && global.google.accounts.oauth2) return Promise.resolve();
    if (self.gisLoading) return self.gisLoading;
    self.gisLoading = new Promise(function (ok, no) {
      var s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = function () { ok(); };
      s.onerror = function () { self.gisLoading = null; no(DriveError('구글 로그인 화면을 불러오지 못했습니다(인터넷 확인)', 'offline')); };
      document.head.appendChild(s);
    });
    return self.gisLoading;
  };
  Sync.prototype.ready = function () { return !!(global.google && global.google.accounts && global.google.accounts.oauth2); };

  // 반드시 버튼을 누른 처리 안에서 부른다(팝업). select=true면 계정 고르기 + 동의 화면.
  Sync.prototype.signIn = function (select) {
    var self = this;
    if (!self.configured()) return Promise.reject(DriveError('맞추기 설정 전입니다'));
    if (!self.ready()) { self.loadGis().catch(function () {}); return Promise.reject(DriveError('구글 로그인 준비 중입니다. 잠시 뒤 다시 누르세요', 'offline')); }
    return new Promise(function (ok, no) {
      var c = global.google.accounts.oauth2.initTokenClient({
        client_id: String(cfg.googleClientId).trim(), scope: SCOPE, prompt: select ? 'select_account consent' : '',
        callback: function (r) {
          if (!r || r.error || !r.access_token) { no(DriveError(r && r.error === 'access_denied' ? '구글 화면에서 허용하지 않았습니다' : '구글 로그인 실패' + (r && r.error ? ': ' + r.error : ''))); return; }
          if (global.google.accounts.oauth2.hasGrantedAllScopes && !global.google.accounts.oauth2.hasGrantedAllScopes(r, SCOPE)) { no(DriveError('드라이브 권한을 허용해야 맞출 수 있습니다')); return; }
          self.token = r.access_token; self.exp = Date.now() + (Number(r.expires_in) || 3599) * 1000;
          ok();
        },
        error_callback: function (e) { no(DriveError(e && e.type === 'popup_closed' ? '로그인 창을 닫았습니다' : '로그인 창을 열지 못했습니다(팝업 차단 확인)')); }
      });
      c.requestAccessToken();
    }).then(function () {
      return self.call('GET', '/drive/v3/about?fields=' + encodeURIComponent('user(emailAddress)')).then(function (r) { return r.json(); }).then(function (o) {
        var email = (o && o.user && o.user.emailAddress) || '';
        if (self.state.on && self.state.email && email && email !== self.state.email) self.state.lastSync = '';
        self.state.on = true; self.state.email = email; self.saveState(); self.changed();
      });
    });
  };

  Sync.prototype.signOut = function () {
    var t = this.token;
    this.token = ''; this.exp = 0; this.state.on = false; this.state.email = ''; this.state.lastSync = ''; this.status = ''; this.last = null;
    this.saveState();
    if (t && this.ready() && global.google.accounts.oauth2.revoke) try { global.google.accounts.oauth2.revoke(t, function () {}); } catch (e) { /* 무시 */ }
    this.changed();
  };

  // 시험용: 흉내 드라이브(이 PC의 localhost)와 가짜 토큰. 진짜 구글 주소에는 쓰지 못한다.
  Sync.prototype.useTestDrive = function (base, token) {
    if (!/^http:\/\/localhost:\d+$/.test(base)) throw new Error('test drive must be localhost');
    this.api = base; this.token = token; this.exp = Date.now() + 3600000; this.state.on = true; this.state.email = 'fake.user@example.com';
    cfg.googleClientId = cfg.googleClientId || 'fake-client.apps.googleusercontent.com';
  };

  Sync.prototype.call = function (method, path, body, ct, allow404) {
    var self = this, h = { Authorization: 'Bearer ' + self.token };
    if (ct) h['Content-Type'] = ct;
    if (!self.hasToken()) return Promise.reject(DriveError('구글 로그인이 필요합니다', 'login'));
    return fetch(self.api + path, { method: method, headers: h, body: body, cache: 'no-store' }).catch(function () {
      throw DriveError('인터넷에 연결할 수 없습니다', 'offline');
    }).then(function (r) {
      if (r.status === 401) { self.token = ''; self.exp = 0; throw DriveError('구글 로그인이 필요합니다(시간이 지남)', 'login'); }
      if (r.status === 404 && allow404) return r;
      if (!r.ok) return r.text().then(function (t) {
        var m = ''; try { m = JSON.parse(t).error.message || ''; } catch (e) { m = ''; }
        throw DriveError('구글 드라이브 오류 ' + r.status + (m ? ': ' + m.slice(0, 120) : ''));
      });
      return r;
    });
  };
  Sync.prototype.list = function (q) {
    var self = this, out = [];
    function page(tok) {
      return self.call('GET', '/drive/v3/files?spaces=drive&pageSize=1000&q=' + encodeURIComponent(q) + '&fields=' +
        encodeURIComponent('nextPageToken,files(id,name,createdTime,appProperties)') + (tok ? '&pageToken=' + encodeURIComponent(tok) : ''))
        .then(function (r) { return r.json(); }).then(function (o) {
          (o.files || []).forEach(function (f) { out.push({ id: f.id || '', name: f.name || '', created: f.createdTime || '', props: f.appProperties || {} }); });
          return o.nextPageToken ? page(o.nextPageToken) : out.sort(function (a, b) { return TN.cmp(a.created, b.created) || TN.cmp(a.id, b.id); });
        });
    }
    return page('');
  };
  Sync.prototype.download = function (id) {
    return this.call('GET', '/drive/v3/files/' + encodeURIComponent(id) + '?alt=media').then(function (r) { return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
  };
  function meta(name, parent, mime, props) {
    var m = { name: name, mimeType: mime, appProperties: props };
    if (parent) m.parents = [parent];
    return JSON.stringify(m);
  }
  Sync.prototype.create = function (name, parent, props, mime, data) {
    var b = 'tripnote_' + TN.uuid().replace(/-/g, '');
    var body = new Blob(['--' + b + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + meta(name, parent, mime, props) +
      '\r\n--' + b + '\r\nContent-Type: ' + mime + '\r\n\r\n', data, '\r\n--' + b + '--\r\n']);
    return this.call('POST', '/upload/drive/v3/files?uploadType=multipart&fields=id', body, 'multipart/related; boundary=' + b)
      .then(function (r) { return r.json(); }).then(function (o) { return o.id; });
  };
  Sync.prototype.createFolder = function () {
    return this.call('POST', '/drive/v3/files?fields=id', meta(FOLDER, null, 'application/vnd.google-apps.folder', { tripnote: 'root' }), 'application/json; charset=UTF-8')
      .then(function (r) { return r.json(); }).then(function (o) { return o.id; });
  };
  Sync.prototype.update = function (id, data, mime) {
    return this.call('PATCH', '/upload/drive/v3/files/' + encodeURIComponent(id) + '?uploadType=media&fields=id', data, mime);
  };
  Sync.prototype.remove = function (id) { return this.call('DELETE', '/drive/v3/files/' + encodeURIComponent(id), null, null, true); };

  // ---------- 맞추기 ----------
  Sync.prototype.run = function () {
    var self = this, db = self.db, res = { trips: 0, tripsUp: 0, tripsDown: 0, photosUp: 0, photosDown: 0, removed: 0, changed: [], errors: [] };
    var folder = '', photoIds = {}, extraPhotos = [], groups = {}, local = {}, used = {}, clean = true;
    return self.list(Q_FOLDER).then(function (fs) {
      return fs.length ? fs[0].id : self.createFolder();
    }).then(function (f) {
      folder = f;
      return Promise.all([self.list(Q_TRIP), self.list(Q_PHOTO), db.allTrips(true)]);
    }).then(function (a) {
      a[1].forEach(function (f) { if (!TN.PHOTO_RX.test(f.name)) return; if (photoIds[f.name]) extraPhotos.push(f.id); else photoIds[f.name] = f.id; });
      a[0].forEach(function (f) { var id = f.props.tripId || ''; if (!TN.ID_RX.test(id)) return; (groups[id] = groups[id] || []).push(f); });
      a[2].forEach(function (d) { local[d.trip.id] = d; });
      var ids = Object.keys(local).concat(Object.keys(groups)).filter(function (x, i, arr) { return arr.indexOf(x) === i; }).sort(TN.cmp);
      return ids.reduce(function (pr, id) { return pr.then(function () { return one(id); }); }, Promise.resolve());
    }).then(function () {
      if (!clean) return;
      var dels = Object.keys(photoIds).filter(function (n) { return !used[n]; }).map(function (n) { return photoIds[n]; }).concat(extraPhotos);
      res.removed = dels.length - extraPhotos.length;
      return dels.reduce(function (pr, id) { return pr.then(function () { return self.remove(id); }); }, Promise.resolve());
    }).then(function () { return res; });

    function one(id) {
      var mine = local[id] || null, g = groups[id] || [], merged = mine, firstText = null, saved = null;
      return g.reduce(function (pr, f, k) {
        return pr.then(function () { return self.download(f.id); }).then(function (b) {
          var text = new TextDecoder('utf-8').decode(b);
          if (text.charCodeAt(0) === 0xFEFF) text = text.slice(1);
          if (k === 0) firstText = text;
          var rd;
          try { rd = TN.fromJson(text); } catch (e) { res.errors.push(f.name + ': ' + e.message); return; }
          if (rd.trip.id !== id) { res.errors.push(f.name + ': 여행 ID가 다름'); return; }
          merged = merged ? TN.merge(merged, rd) : rd;
        });
      }, Promise.resolve()).then(function () {
        if (!merged) return;
        return db.saveTrip(merged).then(function (s) {   // 저장소와 한 번 더 합쳐 저장 (화면에서 막 고친 것도 남게)
          saved = s;
          var json = TN.toJson(saved);
          if (!mine || TN.toJson(mine) !== json) { res.changed.push(id); res.tripsDown++; }
          if (saved.trip.deleted) return json;
          res.trips++;
          return TN.usedPhotos(saved).reduce(function (pr, name) {
            return pr.then(function () {
              used[name] = 1;
              return db.hasPhoto(name).then(function (has) {
                var rid = photoIds[name];
                if (!has && rid) return self.download(rid).then(function (b) {
                  return TN.sha256hex(b).then(function (h) {
                    if (h + '.' + TN.photoExt(b) !== name) { res.errors.push('사진 내용이 이름과 다름: ' + name.slice(0, 12) + '…'); return; }
                    return db.addPhotoBytes(b).then(function () { res.photosDown++; if (res.changed.indexOf(id) < 0) res.changed.push(id); });
                  });
                });
                if (has && !rid) return db.getPhoto(name).then(function (row) {
                  return self.create(name, folder, { tripnote: 'photo' }, MIME[name.slice(65)], new Uint8Array(row.data)).then(function (nid) { photoIds[name] = nid; res.photosUp++; });
                });
              });
            });
          }, Promise.resolve()).then(function () { return json; });
        }).then(function (json) {
          var data = TN.utf8(json);
          if (!g.length) return self.create('trip_' + id + '.json', folder, { tripnote: 'trip', tripId: id }, 'application/json', data).then(function () { res.tripsUp++; });
          var p = firstText !== json ? self.update(g[0].id, data, 'application/json').then(function () { res.tripsUp++; }) : Promise.resolve();
          return g.slice(1).reduce(function (pr, f) { return pr.then(function () { return self.remove(f.id); }); }, p);   // 같은 여행 파일이 여럿 → 하나만
        });
      }).catch(function (e) {
        if (e && (e.kind === 'login' || e.kind === 'offline')) throw e;   // 인터넷·로그인 문제는 전체를 멈춤
        res.errors.push(id.slice(0, 8) + ': ' + (e && e.message || e)); clean = false;
      });
    }
  };

  function stamp() { var d = new Date(), p = function (n) { return (n < 10 ? '0' : '') + n; }; return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()); }

  // 지금 맞추기. interactive=true(버튼)면 토큰이 없을 때 구글 창으로 다시 받는다(처음 동의 뒤에는 바로 닫힘).
  Sync.prototype.syncNow = function (interactive) {
    var self = this;
    clearTimeout(self.timer);
    if (!self.configured() || !self.state.on) return Promise.resolve(null);
    if (self.busy) { self.again = true; return Promise.resolve(null); }
    if (!self.hasToken()) {
      if (!interactive) { self.status = '드라이브: 다시 맞추려면 [맞추기]를 누르세요'; self.changed(); return Promise.resolve(null); }
      return self.signIn(false).then(function () { return self.syncNow(false); });
    }
    self.busy = true; self.status = '드라이브 맞추는 중…'; self.changed();
    return self.run().then(function (r) {
      self.busy = false; self.last = r; self.state.lastSync = stamp(); self.saveState();
      if (self.onresult) try { self.onresult(r); } catch (e) { console.warn(e); }
      self.status = '드라이브 ' + self.state.lastSync + ' 맞춤' + (r.errors.length ? ' (문제 ' + r.errors.length + '건)' : '');
      self.changed();
      if (self.again) { self.again = false; self.schedule(); }
      return r;
    }, function (e) {
      self.busy = false;
      self.status = e && e.kind === 'offline' ? '드라이브: 인터넷 없음 (자료는 이 휴대폰에 그대로)' : e && e.kind === 'login' ? '드라이브: 다시 맞추려면 [맞추기]를 누르세요' : '맞추기 실패: ' + (e && e.message || e);
      self.changed();
      throw e;
    });
  };
  // 저장할 때마다: 3초 조용하면 맞춘다(로그인돼 있고, 토큰이 살아 있고, 인터넷이 있을 때만 — 팝업을 몰래 열지 않음)
  Sync.prototype.schedule = function () {
    var self = this;
    if (!self.configured() || !self.state.on || !self.state.auto || !self.hasToken() || (global.navigator && navigator.onLine === false)) return false;
    clearTimeout(self.timer);
    self.timer = setTimeout(function () { self.syncNow(false).catch(function () {}); }, 3000);
    return true;
  };
  Sync.prototype.setAuto = function (on) { this.state.auto = !!on; this.saveState(); if (!on) clearTimeout(this.timer); this.changed(); };
  Sync.prototype.label = function () {
    if (!this.configured()) return '드라이브 맞추기 설정 전';
    if (!this.state.on) return '드라이브: 로그인 안 함';
    return this.status || (this.state.lastSync ? '드라이브 ' + this.state.lastSync + ' 맞춤' : '드라이브: 로그인됨');
  };

  global.TNSync = Sync;
})(typeof window !== 'undefined' ? window : self);
