/* 여정노트 저장: 휴대폰 안 IndexedDB에만 (외부 서버 없음). trips: {id, json}, photos: {name, type, data(ArrayBuffer)} */
(function (global) {
  'use strict';
  var TN = global.TN;
  function req(r) { return new Promise(function (ok, no) { r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }); }

  function DB(name) { this.name = name || 'tripnote'; this._db = null; }
  DB.prototype.open = function () {
    var self = this;
    if (self._db) return Promise.resolve(self._db);
    var r = indexedDB.open(self.name, 1);
    r.onupgradeneeded = function () {
      var db = r.result;
      if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'name' });
    };
    return req(r).then(function (db) { self._db = db; return db; });
  };
  DB.prototype.tx = function (stores, mode) { return this.open().then(function (db) { return db.transaction(stores, mode); }); };
  function done(t) { return new Promise(function (ok, no) { t.oncomplete = function () { ok(); }; t.onerror = function () { no(t.error); }; t.onabort = function () { no(t.error || new Error('저장 취소됨')); }; }); }

  // withDeleted=false: 지운 여행(지움 표시)은 뺀다
  DB.prototype.allTrips = function (withDeleted) {
    return this.tx(['trips'], 'readonly').then(function (t) { return req(t.objectStore('trips').getAll()); }).then(function (rows) {
      var list = [];
      rows.forEach(function (r) { try { var d = TN.fromJson(r.json); if (withDeleted || !d.trip.deleted) list.push(d); } catch (e) { console.warn('읽지 못한 여행', r.id, e); } });
      return list.sort(function (a, b) { return TN.cmp(a.trip.start, b.trip.start) || TN.cmp(a.trip.name, b.trip.name); });
    });
  };
  DB.prototype.getTrip = function (id) {
    return this.tx(['trips'], 'readonly').then(function (t) { return req(t.objectStore('trips').get(id)); }).then(function (r) { return r ? TN.fromJson(r.json) : null; });
  };
  // 저장: 저장소에 있는 내용과 합친 뒤 쓴다(드라이브 맞추기가 받아 온 고침과 화면의 고침이 둘 다 남게).
  // 실제로 쓴 내용을 돌려준다. 지움 표시가 이기면 내용은 비운다.
  DB.prototype.saveTrip = function (d) {
    var self = this, saved = null, dropped = [];
    return this.tx(['trips'], 'readwrite').then(function (t) {
      var st = t.objectStore('trips'), g = st.get(d.trip.id);
      g.onsuccess = function () {
        var cur = null;
        if (g.result) { try { cur = TN.fromJson(g.result.json); } catch (e) { cur = null; } }
        saved = cur ? TN.merge(cur, d) : TN.fromJson(TN.toJson(d));
        if (saved.trip.deleted) { dropped = TN.usedPhotos(saved); saved = TN.tombstone(saved.trip); }
        st.put({ id: saved.trip.id, json: TN.toJson(saved) });
      };
      return done(t);
    }).then(function () { return dropped.length ? self.cleanPhotos(dropped).then(function () { return saved; }) : saved; });
  };
  // 지운 여행의 사진 중 다른 여행이 쓰지 않는 것만 지운다
  DB.prototype.cleanPhotos = function (names) {
    var self = this;
    return self.allTrips().then(function (all) {
      var used = {};
      all.forEach(function (d) { TN.usedPhotos(d).forEach(function (p) { used[p] = 1; }); });
      return self.tx(['photos'], 'readwrite').then(function (t) {
        var st = t.objectStore('photos');
        names.forEach(function (name) { if (!used[name]) st.delete(name); });
        return done(t);
      });
    });
  };
  // 여행 지우기: 사진·기록은 지우고, 드라이브 맞추기에서 되살아나지 않게 "지움 표시"만 남긴다
  DB.prototype.deleteTrip = function (id) {
    var self = this;
    return self.getTrip(id).then(function (d) {
      if (!d) return;
      d.trip.deleted = true; d.trip.updated = TN.now();
      return self.saveTrip(d);
    });
  };
  DB.prototype.getPhoto = function (name) {
    return this.tx(['photos'], 'readonly').then(function (t) { return req(t.objectStore('photos').get(name)); });
  };
  DB.prototype.hasPhoto = function (name) {
    return this.tx(['photos'], 'readonly').then(function (t) { return req(t.objectStore('photos').count(name)); }).then(function (n) { return n > 0; });
  };
  var MIME = { jpg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp' };
  // 사진 저장: 이름 = 내용 SHA-256 + 확장자 (같은 사진은 한 번만)
  DB.prototype.addPhotoBytes = function (bytes) {
    var self = this, ext = TN.photoExt(bytes);
    if (!ext) return Promise.reject(new Error('사진 형식(jpg·png·gif·webp)이 아닙니다'));
    return TN.sha256hex(bytes).then(function (h) {
      var name = h + '.' + ext;
      return self.tx(['photos'], 'readwrite').then(function (t) {
        t.objectStore('photos').put({ name: name, type: MIME[ext], data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
        return done(t);
      }).then(function () { return name; });
    });
  };

  DB.prototype.exportBytes = function (d) {
    var self = this, entries = [{ name: 'trip.json', data: TN.utf8(TN.toJson(d)) }];
    var names = TN.usedPhotos(d);
    return Promise.all(names.map(function (n) { return self.getPhoto(n); })).then(function (rows) {
      rows.forEach(function (r, i) { if (r) entries.push({ name: 'photos/' + names[i], data: new Uint8Array(r.data) }); });
      return TN.zipWrite(entries);
    });
  };

  // 가져오기: 같은 여행이면 합친다(중복 없음). 이름이 내용의 SHA-256과 맞는 사진만 받는다.
  DB.prototype.importBytes = function (bytes) {
    var self = this, res = { merged: false, photosAdded: 0, photosSkipped: 0, doc: null };
    return TN.zipRead(bytes).then(function (files) {
      if (!files['trip.json']) throw new Error('trip.json이 없습니다');
      var text = new TextDecoder('utf-8').decode(files['trip.json']);
      var inc = TN.fromJson(text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text);
      if (!TN.ID_RX.test(inc.trip.id)) throw new Error('여행 ID가 올바르지 않습니다');
      var names = Object.keys(files).filter(function (n) { return n.indexOf('photos/') === 0; });
      return names.reduce(function (pr, n) {
        return pr.then(function () {
          var name = n.slice(7), b = files[n];
          if (!TN.PHOTO_RX.test(name) || TN.photoExt(b) !== name.slice(65)) { res.photosSkipped++; return; }
          return TN.sha256hex(b).then(function (h) {
            if (h + name.slice(64) !== name) { res.photosSkipped++; return; }
            return self.hasPhoto(name).then(function (has) {
              if (has) return;
              res.photosAdded++;
              return self.addPhotoBytes(b);
            });
          });
        });
      }, Promise.resolve()).then(function () { return self.getTrip(inc.trip.id); }).then(function (cur) {
        if (cur && cur.trip.deleted) { cur = null; inc.trip.deleted = false; inc.trip.updated = TN.now(); }   // 지운 여행을 다시 가져오면 되살린다
        res.merged = !!cur;
        return self.saveTrip(cur ? TN.merge(cur, inc) : inc);
      }).then(function (saved) { res.doc = saved; return res; });
    });
  };

  global.TNDB = DB;
})(typeof window !== 'undefined' ? window : self);
