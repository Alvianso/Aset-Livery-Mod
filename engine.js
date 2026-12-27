/* =========================================================
   SimHub SEO — Post Interactive Engine JS (External / On-Demand)
   Upload ke: https://bussid3d.netlify.app/engine.js
   Dipanggil otomatis oleh tema HANYA di post yang punya:
   #stsMasterApp, #mod3dApp, #srMasterApp, atau #modGalStatic
   ========================================================= */
(function () {
  "use strict";
  if (window.__SIMHUB_ENGINE_LOADED__) return;
  window.__SIMHUB_ENGINE_LOADED__ = true;

  // --- SHARED UTILITIES ---
  function escHtml(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function resizeBloggerImg(u, token) {
    if (!u) return "";
    if (u.indexOf("googleusercontent.com") === -1 && u.indexOf("bp.blogspot.com") === -1) return u;
    return u.replace(/\/(s|w)\d+[^/]*\//, "/" + token + "/");
  }

  function copyText(val, onDone) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(val).then(onDone).catch(onDone);
    } else {
      var ta = document.createElement("textarea");
      ta.value = val;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand("copy"); } catch (e) {}
      document.body.removeChild(ta);
      onDone();
    }
  }

  function flashCopyToast(badge) {
    var t = badge && badge.querySelector(".sts-copy-toast");
    if (t) {
      t.style.display = "block";
      setTimeout(function () { t.style.display = "none"; }, 1400);
    }
  }

  function fetchBuf(u, opt) {
    var o = { mode: "cors", credentials: "omit" };
    if (opt) for (var k in opt) o[k] = opt[k];
    return fetch(u, o).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.arrayBuffer();
    });
  }

  function fetchImageTexture(THREE, url, isLocalBlob) {
    if (isLocalBlob) {
      return new Promise(function (res, rej) {
        new THREE.TextureLoader().load(url, res, undefined, rej);
      });
    }
    return fetchBuf(resizeBloggerImg(url, "s2048"), { cache: "no-store" })
      .catch(function () {
        return fetchBuf("https://images.weserv.nl/?url=" + encodeURIComponent(url.replace(/^https?:\/\//, "")) + "&w=2048&output=jpg");
      })
      .then(function (buf) {
        return new Promise(function (res, rej) {
          var obj = URL.createObjectURL(new Blob([buf]));
          new THREE.TextureLoader().load(
            obj,
            function (t) { URL.revokeObjectURL(obj); res(t); },
            undefined,
            function () { URL.revokeObjectURL(obj); rej(new Error("Gambar invalid")); }
          );
        });
      });
  }

  // Shared lazy Three.js module cache (diunduh 1x saja per halaman)
  var threeLibPromise = null;
  function loadThreeModules() {
    if (threeLibPromise) return threeLibPromise;
    var base = "https://esm.sh/three@0.160.0";
    threeLibPromise = Promise.all([
      import(base),
      import(base + "/examples/jsm/controls/OrbitControls.js"),
      import(base + "/examples/jsm/loaders/GLTFLoader.js"),
      import(base + "/examples/jsm/environments/RoomEnvironment.js")
    ]).then(function (m) {
      return {
        THREE: m[0],
        OrbitControls: m[1].OrbitControls,
        GLTFLoader: m[2].GLTFLoader,
        RoomEnvironment: m[3].RoomEnvironment
      };
    }).catch(function (e) {
      threeLibPromise = null;
      throw e;
    });
    return threeLibPromise;
  }

  // --- SHARED MS-NRBF (.bussidmod) + ETC1 DECODER (1x saja, dipakai bersama) ---
  var NRBF_MAGIC = [0, 1, 0, 0, 0, 255, 255, 255, 255, 1, 0, 0, 0];
  function findMagic(u, from) {
    for (var i = from; i <= u.length - 13; i++) {
      if (u[i] !== 0) continue;
      var ok = true;
      for (var j = 1; j < 13; j++) if (u[i + j] !== NRBF_MAGIC[j]) { ok = false; break; }
      if (ok) return i;
    }
    return -1;
  }

  function parseNRBF(buf, start) {
    var dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    var td = new TextDecoder();
    var p = start || 0, objs = {}, classes = {};
    var u8 = function () { return buf[p++]; };
    var i32 = function () { var v = dv.getInt32(p, true); p += 4; return v; };
    var str = function () {
      var len = 0, sh = 0, b;
      do { b = buf[p++]; len |= (b & 127) << sh; sh += 7; } while (b & 128);
      var s = td.decode(buf.subarray(p, p + len)); p += len; return s;
    };
    var chr = function () {
      var c = buf[p], n = c < 0x80 ? 1 : c < 0xe0 ? 2 : c < 0xf0 ? 3 : 4;
      var s = td.decode(buf.subarray(p, p + n)); p += n; return s;
    };
    var prim = function (t) {
      switch (t) {
        case 1: return buf[p++] !== 0;
        case 2: return buf[p++];
        case 3: return chr();
        case 5: case 18: return str();
        case 6: var v6 = dv.getFloat64(p, true); p += 8; return v6;
        case 7: var v7 = dv.getInt16(p, true); p += 2; return v7;
        case 8: var v8 = dv.getInt32(p, true); p += 4; return v8;
        case 9: case 12: case 13: var v9 = dv.getBigInt64(p, true); p += 8; return v9;
        case 10: return dv.getInt8(p++);
        case 11: var v11 = dv.getFloat32(p, true); p += 4; return v11;
        case 14: var v14 = dv.getUint16(p, true); p += 2; return v14;
        case 15: var v15 = dv.getUint32(p, true); p += 4; return v15;
        case 16: var v16 = dv.getBigUint64(p, true); p += 8; return v16;
        default: throw new Error("NRBF prim " + t);
      }
    };
    var sizes = { 2: 1, 6: 8, 7: 2, 8: 4, 10: 1, 11: 4, 14: 2, 15: 4 };
    var primArr = function (t, n) {
      var sz = sizes[t];
      if (sz) {
        var a = buf.slice(p, p + n * sz); p += n * sz;
        return t === 2 ? a : t === 11 ? new Float32Array(a.buffer) : t === 8 ? new Int32Array(a.buffer)
          : t === 7 ? new Int16Array(a.buffer) : t === 14 ? new Uint16Array(a.buffer)
          : t === 15 ? new Uint32Array(a.buffer) : t === 6 ? new Float64Array(a.buffer) : new Int8Array(a.buffer);
      }
      var r = []; for (var i = 0; i < n; i++) r.push(prim(t)); return r;
    };
    var members = function (cls) {
      var o = { __class: cls.name };
      for (var i = 0; i < cls.names.length; i++) o[cls.names[i]] = cls.types[i] === 0 ? prim(cls.info[i]) : rec();
      return o;
    };
    var classDef = function (withLib) {
      var id = i32(), name = str(), n = i32(), names = [], types = [], info = [];
      for (var i = 0; i < n; i++) names.push(str());
      for (var j = 0; j < n; j++) types.push(u8());
      for (var k = 0; k < n; k++) {
        var t = types[k];
        if (t === 0 || t === 7) info.push(u8());
        else if (t === 3) info.push(str());
        else if (t === 4) info.push([str(), i32()]);
        else info.push(null);
      }
      if (withLib) i32();
      var cls = { id: id, name: name, names: names, types: types, info: info };
      classes[id] = cls;
      return cls;
    };
    var nulls = 0;
    var rec = function () {
      if (nulls > 0) { nulls--; return null; }
      var t = u8();
      switch (t) {
        case 0: p += 16; return rec();
        case 12: i32(); str(); return rec();
        case 1: var id1 = i32(), mid = i32(), o1 = members(classes[mid]); objs[id1] = o1; return o1;
        case 4: var c4 = classDef(false), o4 = members(c4); objs[c4.id] = o4; return o4;
        case 5: var c5 = classDef(true), o5 = members(c5); objs[c5.id] = o5; return o5;
        case 6: var id6 = i32(), s6 = str(); objs[id6] = s6; return s6;
        case 7:
          var id7 = i32(), at = u8(), rank = i32(), lens = [];
          for (var i = 0; i < rank; i++) lens.push(i32());
          if (at >= 3) for (var j = 0; j < rank; j++) i32();
          var bt = u8(), ai = null;
          if (bt === 0 || bt === 7) ai = u8();
          else if (bt === 3) ai = str();
          else if (bt === 4) ai = [str(), i32()];
          var tot = lens.reduce(function (a, b) { return a * b; }, 1), arr;
          if (bt === 0) arr = primArr(ai, tot);
          else { arr = []; while (arr.length < tot) arr.push(rec()); }
          objs[id7] = arr; return arr;
        case 8: return prim(u8());
        case 9: return { __ref: i32() };
        case 10: return null;
        case 11: return undefined;
        case 13: nulls = u8() - 1; return null;
        case 14: nulls = i32() - 1; return null;
        case 15: var id15 = i32(), n15 = i32(), pt = u8(), a15 = primArr(pt, n15); objs[id15] = a15; return a15;
        case 16: case 17:
          var id16 = i32(), n16 = i32(), arr16 = [];
          while (arr16.length < n16) arr16.push(rec());
          objs[id16] = arr16; return arr16;
        default: throw new Error("Unknown NRBF " + t);
      }
    };
    var root = rec();
    while (p < buf.length && buf[p] !== 11) rec();
    p++;
    var seen = new Set();
    (function res(o) {
      if (!o || typeof o !== "object" || ArrayBuffer.isView(o) || seen.has(o)) return;
      seen.add(o);
      (Array.isArray(o) ? o.map(function (_, i) { return i; }) : Object.keys(o)).forEach(function (k) {
        var v = o[k];
        if (v && typeof v === "object" && v.__ref !== undefined && Object.keys(v).length === 1) {
          v = objs[v.__ref];
          o[k] = v;
        }
        res(v);
      });
    })(root);
    return { root: root, end: p };
  }

  var ETC1_MOD = [
    [2, 8, -2, -8], [5, 17, -5, -17], [9, 29, -9, -29], [13, 42, -13, -42],
    [18, 60, -18, -60], [24, 80, -24, -80], [33, 106, -33, -106], [47, 183, -47, -183]
  ];
  function clamp255(v) { return v < 0 ? 0 : (v > 255 ? 255 : v); }
  function parseKtxHeader(bytes) {
    if (!bytes || bytes.length < 64) return null;
    if (bytes[0] !== 0xAB || bytes[1] !== 0x4B || bytes[2] !== 0x54 || bytes[3] !== 0x58) return null;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var le = dv.getUint32(12, true) === 0x04030201;
    var glInternal = dv.getUint32(28, le);
    var w = dv.getUint32(36, le), h = dv.getUint32(40, le);
    var kvBytes = dv.getUint32(60, le);
    var pos = 64 + kvBytes;
    var imgSize = dv.getUint32(pos, le); pos += 4;
    return { glInternal: glInternal, w: w, h: h, data: bytes.subarray(pos, pos + imgSize) };
  }
  function decodeEtc1Block(src, off, dst, w, h, bx, by) {
    var b0 = src[off], b1 = src[off + 1], b2 = src[off + 2], b3 = src[off + 3];
    var b4 = src[off + 4], b5 = src[off + 5], b6 = src[off + 6], b7 = src[off + 7];
    var diff = (b3 & 2) !== 0, flip = (b3 & 1) !== 0;
    var t1 = ETC1_MOD[(b3 >> 5) & 7], t2 = ETC1_MOD[(b3 >> 2) & 7];
    var r1, g1, bl1, r2, g2, bl2;
    if (diff) {
      var dr = ((b0 & 7) << 29) >> 29, dg = ((b1 & 7) << 29) >> 29, db = ((b2 & 7) << 29) >> 29;
      var sr1 = b0 >> 3, sg1 = b1 >> 3, sb1 = b2 >> 3;
      var sr2 = sr1 + dr, sg2 = sg1 + dg, sb2 = sb1 + db;
      r1 = (sr1 << 3) | (sr1 >> 2); g1 = (sg1 << 3) | (sg1 >> 2); bl1 = (sb1 << 3) | (sb1 >> 2);
      r2 = (sr2 << 3) | (sr2 >> 2); g2 = (sg2 << 3) | (sg2 >> 2); bl2 = (sb2 << 3) | (sb2 >> 2);
    } else {
      r1 = (b0 >> 4) * 17; g1 = (b1 >> 4) * 17; bl1 = (b2 >> 4) * 17;
      r2 = (b0 & 15) * 17; g2 = (b1 & 15) * 17; bl2 = (b2 & 15) * 17;
    }
    var msb = (b4 << 8) | b5, lsb = (b6 << 8) | b7;
    for (var px = 0; px < 4; px++) {
      var gx = bx + px; if (gx >= w) continue;
      for (var py = 0; py < 4; py++) {
        var gy = by + py; if (gy >= h) continue;
        var bit = px * 4 + py;
        var modIdx = ((msb >> bit) & 1) * 2 + ((lsb >> bit) & 1);
        var inSub2 = flip ? (py >= 2) : (px >= 2);
        var d = inSub2 ? t2[modIdx] : t1[modIdx];
        var di = (gy * w + gx) * 4;
        dst[di] = clamp255((inSub2 ? r2 : r1) + d);
        dst[di + 1] = clamp255((inSub2 ? g2 : g1) + d);
        dst[di + 2] = clamp255((inSub2 ? bl2 : bl1) + d);
        dst[di + 3] = 255;
      }
    }
  }
  function decodeEtc1ToRgba(ktx) {
    var w = ktx.w, h = ktx.h, bw = (w + 3) >> 2, bh = (h + 3) >> 2;
    var rgba = new Uint8Array(w * h * 4), off = 0;
    for (var by = 0; by < bh; by++) {
      for (var bx = 0; bx < bw; bx++) {
        decodeEtc1Block(ktx.data, off, rgba, w, h, bx * 4, by * 4);
        off += 8;
      }
    }
    return { w: w, h: h, rgba: rgba };
  }

  function buildBussidGroup(THREE, buf) {
    var u = new Uint8Array(buf), pos = 0, model = null, vdata = null;
    while (pos >= 0 && pos < u.length) {
      var r = null;
      try { r = parseNRBF(u, pos); } catch (e) { r = null; }
      if (r) {
        if (r.root && r.root.__class === "VehicleData") vdata = r.root;
        if (r.root && r.root.__class === "ModelFile.MFModel") { model = r.root; break; }
        pos = findMagic(u, r.end);
      } else {
        pos = findMagic(u, pos + 1);
      }
    }
    if (!model) throw new Error("Format .bussidmod tidak valid.");

    var dict = function (x) { return x && Array.isArray(x.KeyValuePairs) ? x.KeyValuePairs.filter(Boolean) : []; };
    var getDictVal = function (d, key) {
      var list = dict(d);
      for (var i = 0; i < list.length; i++) if (list[i].key === key) return list[i].value;
      return null;
    };

    var decodeEmbeddedTex = function (texData, alphaData) {
      if (!texData || !texData.bytes || !texData.bytes.length) return null;
      try {
        var bytes = texData.bytes instanceof Uint8Array ? texData.bytes : new Uint8Array(texData.bytes);
        var ktx = parseKtxHeader(bytes);
        if (ktx && ktx.glInternal === 0x8d64) {
          var dec = decodeEtc1ToRgba(ktx);
          if (alphaData && alphaData.bytes && alphaData.bytes.length) {
            var aktx = parseKtxHeader(alphaData.bytes instanceof Uint8Array ? alphaData.bytes : new Uint8Array(alphaData.bytes));
            if (aktx && aktx.glInternal === 0x8d64 && aktx.w === dec.w && aktx.h === dec.h) {
              var adec = decodeEtc1ToRgba(aktx);
              for (var i = 0; i < dec.rgba.length; i += 4) dec.rgba[i + 3] = adec.rgba[i];
            }
          }
          var dt = new THREE.DataTexture(dec.rgba, dec.w, dec.h, THREE.RGBAFormat);
          dt.colorSpace = THREE.SRGBColorSpace;
          dt.wrapS = dt.wrapT = THREE.RepeatWrapping;
          dt.flipY = false;
          dt.generateMipmaps = true;
          dt.minFilter = THREE.LinearMipmapLinearFilter;
          dt.magFilter = THREE.LinearFilter;
          dt.needsUpdate = true;
          return dt;
        }
        var blobUrl = URL.createObjectURL(new Blob([bytes]));
        var tex = new THREE.TextureLoader().load(blobUrl, function () { URL.revokeObjectURL(blobUrl); });
        tex.flipY = true;
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        return tex;
      } catch (e) { return null; }
    };

    var makeGlassTex = function (texData, c) {
      var cv = document.createElement("canvas"); cv.width = cv.height = 1;
      var ctx = cv.getContext("2d");
      var tint = "rgba(" + Math.round(c.x * 255) + "," + Math.round(c.y * 255) + "," + Math.round(c.z * 255) + "," + Math.min(c.w, 0.35) + ")";
      ctx.fillStyle = tint; ctx.fillRect(0, 0, 1, 1);
      var tex = new THREE.CanvasTexture(cv);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      if (typeof createImageBitmap === "function") {
        createImageBitmap(new Blob([new Uint8Array(texData.bytes)])).then(function (img) {
          cv.width = img.width; cv.height = img.height;
          ctx.fillStyle = tint; ctx.fillRect(0, 0, cv.width, cv.height);
          ctx.drawImage(img, 0, 0);
          tex.dispose(); tex.needsUpdate = true;
        }).catch(function () {});
      }
      return tex;
    };

    var partByName = new Map(dict(vdata && vdata.parts).map(function (e) { return [e.key, e.value]; }));
    var isHidden = function (name) {
      var part = partByName.get(name);
      if (!part) return /^(cube|plane|collider|hitbox|rg)(\.\d+)?$/i.test(name);
      var type = getDictVal(part.enums, "partType");
      return type === "RainGlass" || type === "Collider" || getDictVal(part.enums, "lodType") === "AlwaysHidden";
    };
    var meshById = new Map(dict(model.meshes).map(function (e) { return [e.key, e.value]; }));
    var matById = new Map(dict(model.materials).map(function (e) { return [e.key, e.value]; }));
    var texById = new Map(dict(model.textures).map(function (e) { return [e.key, e.value]; }));
    var alphaById = new Map(dict(model.alphaTextures).map(function (e) { return [e.key, e.value]; }));
    var texCache = new Map();
    var getTex = function (id) {
      if (id === null || id === undefined || !texById.has(id)) return null;
      if (!texCache.has(id)) texCache.set(id, decodeEmbeddedTex(texById.get(id), alphaById.get(id)));
      return texCache.get(id);
    };
    var matCache = new Map();
    var infoByName = new Map(dict(vdata && vdata.materials).map(function (e) { return [e.key, e.value]; }));
    var fileName = function (x) { return String(x || "").split(/[\\/]/).pop().toLowerCase(); };
    var livPart = partByName.get("_LiveryTexture");
    var livName = fileName(livPart && getDictVal(livPart.strings, "liveryTextureName"));
    var hasLiveryData = false;

    var getMat = function (id) {
      if (matCache.has(id)) return matCache.get(id);
      var md = matById.get(id), nm = (md && md.name) || ("mat" + id), sh = (md && md.shaderName) || "";
      var cv = md ? getDictVal(md.colors, "_Color") : null;
      var col = new THREE.Color(0xd9e0e8);
      if (cv) col.setRGB(cv.x, cv.y, cv.z, THREE.SRGBColorSpace);
      var alpha = (cv && typeof cv.w === "number") ? cv.w : 1;
      var mainTexId = md ? getDictVal(md.textures, "_MainTex") : null;
      var info = infoByName.get(nm);
      var refl = info ? getDictVal(info.floats, "Reflections") : null;
      var isLivery = !!(info && livName && fileName(getDictVal(info.strings, "DiffuseTexture")) === livName);
      var isGlass = sh ? /glass|transparent/i.test(sh) : /glass|transparent|window|kaca/i.test(nm);
      var m;
      if (isGlass) {
        var raw = texById.get(mainTexId);
        var isKtx = raw && raw.bytes && raw.bytes[0] === 0xAB;
        var gmap = (raw && raw.bytes && !isKtx) ? makeGlassTex(raw, cv || { x: 0.1, y: 0.1, z: 0.1, w: 0.35 }) : getTex(mainTexId);
        m = new THREE.MeshStandardMaterial({
          color: (raw && !isKtx) ? 0xffffff : col,
          map: gmap || null,
          opacity: (raw && !isKtx) ? 1 : Math.min(alpha, 0.35),
          roughness: 0.08, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide
        });
      } else {
        var map = getTex(mainTexId);
        var hasAlpha = (mainTexId !== null && mainTexId !== undefined && alphaById.has(mainTexId)) || alpha < 0.99;
        m = new THREE.MeshStandardMaterial({
          color: map ? 0xffffff : col,
          map: map || null,
          roughness: 0.45,
          metalness: (refl !== null ? refl >= 0.5 : /chrome|metal/i.test(nm)) ? 0.85 : 0.1,
          transparent: hasAlpha,
          alphaTest: hasAlpha ? 0.05 : 0,
          side: THREE.FrontSide
        });
        if (alpha === 0) m.visible = false;
      }
      m.name = nm;
      if (isGlass) { m._isGlass = true; m._tint = cv || { x: 0.1, y: 0.1, z: 0.1, w: 0.35 }; }
      if (isLivery) { m._isLivery = true; hasLiveryData = true; }
      matCache.set(id, m);
      return m;
    };

    var root = new THREE.Group();
    var buildNode = function (go) {
      var obj = new THREE.Object3D(); root.add(obj); obj.name = go.name || "node";
      var p = go.position, q = go.rotation, s = go.localScale;
      obj.position.set(-p.x, p.y, p.z);
      obj.quaternion.set(q.x, -q.y, -q.z, q.w);
      obj.scale.set(s.x, s.y, s.z);
      if (go.meshId && meshById.has(go.meshId)) {
        var md = meshById.get(go.meshId);
        if (md && md.vertices) {
          var g = new THREE.BufferGeometry(), n = md.vertices.length / 3;
          var pv = new Float32Array(md.vertices);
          for (var i = 0; i < n; i++) pv[i * 3] = -pv[i * 3];
          g.setAttribute("position", new THREE.BufferAttribute(pv, 3));
          if (md.normals && md.normals.length === pv.length) {
            var nr = new Float32Array(md.normals);
            for (var j = 0; j < n; j++) nr[j * 3] = -nr[j * 3];
            g.setAttribute("normal", new THREE.BufferAttribute(nr, 3));
          }
          if (md.uv1 && md.uv1.length === n * 2) g.setAttribute("uv", new THREE.BufferAttribute(md.uv1, 2));
          var subs = md.submeshes || [], tot = 0;
          subs.forEach(function (sb) { if (sb && sb.triangles) tot += sb.triangles.length; });
          var idx = new Uint32Array(tot), o = 0;
          subs.forEach(function (sb, si) {
            if (!sb || !sb.triangles) return;
            var st = o, t = sb.triangles;
            for (var k = 0; k + 2 < t.length; k += 3) { idx[o++] = t[k]; idx[o++] = t[k + 2]; idx[o++] = t[k + 1]; }
            g.addGroup(st, o - st, si);
          });
          g.setIndex(new THREE.BufferAttribute(idx, 1));
          if (!g.getAttribute("normal")) g.computeVertexNormals();
          var ids = go.materialsIds ? Array.from(go.materialsIds) : [];
          var nG = g.groups.reduce(function (a, gr) { return Math.max(a, gr.materialIndex + 1); }, 1);
          var mats = [];
          for (var mi = 0; mi < nG; mi++) mats.push(getMat(ids[Math.min(mi, ids.length - 1)] || 0));
          var mesh = new THREE.Mesh(g, mats.length === 1 ? mats[0] : mats);
          mesh.name = obj.name;
          if (mats.some(function (mt) { return mt && mt._isGlass; })) mesh.renderOrder = 2;
          if (!isHidden(obj.name)) obj.add(mesh);
        }
      }
      if (go.children && go.children._items) {
        for (var c = 0; c < go.children._size; c++) if (go.children._items[c]) buildNode(go.children._items[c]);
      }
    };
    dict(model.gameObjects).forEach(function (e) { buildNode(e.value); });
    root.userData = { hasLiveryData: hasLiveryData };
    return root;
  }

  function saveOrigMatState(m) {
    if (!m || m._origState) return;
    m._origState = {
      map: m.map,
      color: m.color ? m.color.clone() : null,
      opacity: m.opacity,
      transparent: m.transparent,
      depthWrite: m.depthWrite
    };
  }

  function restoreDefaultLivery(root) {
    if (!root) return;
    root.traverse(function (o) {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (!m || !m._origState) return;
        m.map = m._origState.map;
        if (m.color && m._origState.color) m.color.copy(m._origState.color);
        m.opacity = m._origState.opacity;
        m.transparent = m._origState.transparent;
        m.depthWrite = m._origState.depthWrite;
        m.needsUpdate = true;
      });
    });
  }

  function applyLiveryToModel(THREE, root, tex, flipY) {
    tex.flipY = !!flipY;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.needsUpdate = true;
    var byData = root.userData && root.userData.hasLiveryData;
    var glassTex = null;
    var withTint = function (c) {
      if (glassTex) return glassTex;
      var cv = document.createElement("canvas");
      cv.width = tex.image.width; cv.height = tex.image.height;
      var ctx = cv.getContext("2d");
      ctx.fillStyle = "rgba(" + Math.round(c.x * 255) + "," + Math.round(c.y * 255) + "," + Math.round(c.z * 255) + "," + Math.min(c.w, 0.35) + ")";
      ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.drawImage(tex.image, 0, 0);
      glassTex = new THREE.CanvasTexture(cv);
      glassTex.flipY = !!flipY;
      glassTex.colorSpace = THREE.SRGBColorSpace;
      glassTex.wrapS = glassTex.wrapT = THREE.RepeatWrapping;
      return glassTex;
    };
    root.traverse(function (o) {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (!m) return;
        if (byData) {
          if (!m._isLivery) return;
          saveOrigMatState(m);
          m.map = m._isGlass ? withTint(m._tint) : tex;
          if (m.color) m.color.set(0xffffff);
          if (m._isGlass) m.opacity = 1;
          m.needsUpdate = true;
          return;
        }
        var mn = m.name || "", n = (o.name || "") + " " + mn;
        if (/^glass[_\s-]?livery/i.test(mn)) {
          saveOrigMatState(m);
          m.map = tex; m.transparent = true; m.depthWrite = false; m.needsUpdate = true;
        } else if (/^body[_\s-]?livery/i.test(mn) || (/body|bodi|livery|paint|exterior|caros|carpaint|chassis/i.test(n) && !/glass|kaca|window|lamp|light|ban|tyre|tire|wheel|rim|chrome|rain/i.test(n))) {
          saveOrigMatState(m);
          m.map = tex; if (m.color) m.color.set(0xffffff); m.needsUpdate = true;
        }
      });
    });
  }

  // =========================================================
  // 1. STS MASTER GALLERY + 3D VIEW (#stsMasterApp)
  // =========================================================
  function initStsMasterGallery() {
    var mount = document.getElementById("stsMasterApp");
    var data = window.STS_DATA || (typeof window.imageList !== "undefined" ? { items: window.imageList } : null);
    if (!mount || !data || !Array.isArray(data.items) || !data.items.length) return;

    var items = data.items;
    var tags = Array.isArray(data.tags) ? data.tags : [
      "Yudistira HD", "Sadewa SHD", "Nakula SHD", "Srikandi SHD", "Arjuna XHD", "Bimasena SDD"
    ];
    var enable3d = data.enable3d !== false;
    var tocTitle = data.tocTitle || "Daftar Isi Livery & Mod";
    var searchTitle = data.searchTitle || "Pencarian Cepat";
    var currentIndex = 0;

    mount.className = "sts-master-card";
    var tagsHtml = tags.map(function (t) {
      var slug = t.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      return '<a class="bussid-tag" href="#' + slug + '" data-target="' + escHtml(t) + '">' + escHtml(t) + '</a>';
    }).join("");

    mount.innerHTML =
      '<div class="tree-toc">' +
        '<div class="toc-header">' +
          '<div class="toc-header-left" data-act="toc-toggle"><span>' + escHtml(tocTitle) + '</span>' +
            '<span class="toc-help-wrap"><button type="button" class="toc-help-btn" data-act="help-toggle" aria-label="Bantuan">?</button>' +
            '<div class="toc-tooltip" data-el="tooltip"><span class="tooltip-close" data-act="help-close">&times;</span>Klik kategori atau tanda + untuk memilih livery/mod dengan cepat.</div></span>' +
          '</div>' +
          '<span class="toc-icon" data-act="toc-toggle" data-el="tocIcon">-</span>' +
        '</div>' +
        '<div class="toc-content" data-el="tocContent"></div>' +
      '</div>' +
      '<div class="dls-search-header"><span>' + escHtml(searchTitle) + '</span>' +
        (enable3d ? '<label class="sts3d-tg"><input type="checkbox" data-el="tg3d" checked="checked"/><span>3D View</span></label>' : '') +
      '</div>' +
      '<div class="bussid-category-tags">' + tagsHtml + '</div>' +
      '<div class="dls-search-input-wrap"><span class="dls-search-icon">&#128269;</span>' +
        '<input type="text" class="dls-search-input" data-el="search" placeholder="Cari livery, tipe bus (HD, SHD, SDD)..." autocomplete="off"/>' +
        '<div class="dls-search-dropdown" data-el="dropdown"></div>' +
      '</div>' +
      '<div class="sts-slider-wrapper" data-el="preview">' +
        '<button type="button" class="sts-nav-btn left" data-act="prev" aria-label="Sebelumnya">&#10094;</button>' +
        '<div class="sts-mobile-slider" data-el="slider"></div>' +
        '<button type="button" class="sts-nav-btn right" data-act="next" aria-label="Berikutnya">&#10095;</button>' +
      '</div>' +
      '<div class="sts-image-title" data-el="title"></div>' +
      '<div class="sts-thumbnail-bar" data-el="thumbs"></div>' +
      '<div class="sts-download-box" data-el="dlBox"></div>';

    var q = function (name) { return mount.querySelector('[data-el="' + name + '"]'); };
    var slider = q("slider"), thumbsEl = q("thumbs"), titleEl = q("title"), dlBox = q("dlBox");
    var preview = q("preview"), tocContent = q("tocContent"), tocIcon = q("tocIcon"), tooltip = q("tooltip");
    var searchInput = q("search"), dropdown = q("dropdown"), tg3d = q("tg3d");

    items.forEach(function (item, idx) {
      var img = document.createElement("img");
      img.src = resizeBloggerImg(item.img, "s1024");
      img.alt = item.title || "Livery";
      img.decoding = "async";
      if (idx === 0) {
        img.loading = "eager";
        img.setAttribute("fetchpriority", "high");
      } else {
        img.loading = "lazy";
      }
      img.addEventListener("click", function () { openFs(idx); });
      slider.appendChild(img);

      var th = document.createElement("img");
      th.src = resizeBloggerImg(item.img, "w120-h120-p-k-no-nu");
      th.alt = "Thumb " + (item.title || "");
      th.width = 54; th.height = 54;
      th.loading = "lazy"; th.decoding = "async";
      th.addEventListener("click", function () { scrollToIdx(slider, idx, false); });
      thumbsEl.appendChild(th);
    });

    var root = {};
    items.forEach(function (it, idx) {
      var parts = (it.path || it.title || "Item").split("/");
      var cur = root;
      parts.forEach(function (p, i) {
        if (!cur[p]) cur[p] = { _c: {}, _i: i === parts.length - 1 ? idx : null };
        if (i === parts.length - 1) cur[p]._i = idx;
        cur = cur[p]._c;
      });
    });
    function buildTree(obj) {
      var box = document.createElement("div");
      box.className = "tree-children";
      Object.keys(obj).forEach(function (k) {
        var nodeData = obj[k], hasChild = Object.keys(nodeData._c).length > 0;
        var node = document.createElement("div"); node.className = "tree-node";
        if (hasChild) {
          var lbl = document.createElement("div"); lbl.className = "tree-label";
          lbl.innerHTML = '<span class="tree-toggle">+</span><span>' + escHtml(k) + '</span>';
          var ch = buildTree(nodeData._c);
          lbl.addEventListener("click", function () {
            var open = ch.classList.toggle("open");
            lbl.querySelector(".tree-toggle").textContent = open ? "-" : "+";
          });
          node.appendChild(lbl); node.appendChild(ch);
        } else {
          var leaf = document.createElement("div"); leaf.className = "tree-leaf"; leaf.textContent = k;
          leaf.addEventListener("click", function () {
            scrollToIdx(slider, nodeData._i, false);
            preview.scrollIntoView({ behavior: "smooth", block: "center" });
          });
          node.appendChild(leaf);
        }
        box.appendChild(node);
      });
      return box;
    }
    var treeEl = buildTree(root); treeEl.classList.add("open"); tocContent.appendChild(treeEl);

    function renderDl(target, item) {
      target.innerHTML = "";
      var btns = [];
      var mainUrl = (item.link && item.link.trim()) ? item.link.trim() : item.img;
      if (mainUrl) btns.push({ main: true, label: item.linkLabel || "Download PNG HD", url: mainUrl });
      if (Array.isArray(item.extraLinks)) {
        item.extraLinks.forEach(function (ex) {
          if (ex && ex.url) btns.push({ main: false, label: ex.label || "File Mod", url: ex.url });
        });
      }
      if (btns.length) {
        var n = btns.length, cls = n === 2 ? "grid-cols-2" : (n === 3 ? "grid-cols-3" : (n === 4 ? "grid-cols-2" : (n === 5 ? "grid-cols-5" : (n >= 6 ? "grid-cols-3" : "grid-cols-1"))));
        var grp = document.createElement("div"); grp.className = "sts-download-btn-group " + cls;
        btns.forEach(function (b) {
          var a = document.createElement("a");
          a.className = b.main ? "sts-btn-main" : "sts-btn-mod";
          a.href = b.url; a.rel = "nofollow noopener"; a.target = "_blank"; a.textContent = b.label;
          grp.appendChild(a);
        });
        target.appendChild(grp);
      }
      if (item.password) {
        var list = Array.isArray(item.password) ? item.password : [item.password];
        var pGrp = document.createElement("div");
        pGrp.className = "sts-password-group " + (list.length === 2 ? "grid-cols-2" : (list.length >= 3 ? "grid-cols-3" : "grid-cols-1"));
        list.forEach(function (p) {
          var lbl = (p && typeof p === "object" && p.label) ? p.label : "Password";
          var val = (p && typeof p === "object") ? String(p.value || "") : String(p);
          if (!val) return;
          var bd = document.createElement("div"); bd.className = "sts-password-badge";
          bd.innerHTML = '<span class="sts-copy-toast">Tersalin!</span><span>' + escHtml(lbl) + ': <strong>' + escHtml(val) + '</strong></span><span class="sub-text">Ketuk untuk menyalin</span>';
          bd.addEventListener("click", function () { copyText(val, function () { flashCopyToast(bd); }); });
          pGrp.appendChild(bd);
        });
        target.appendChild(pGrp);
      }
    }

    var fsOverlay = null, fsStrip = null, fsThumbs = null, fsDlBox = null, fsBuilt = false;
    function buildFs() {
      if (fsBuilt) return;
      fsBuilt = true;
      fsOverlay = document.createElement("div");
      fsOverlay.className = "sts-fs-overlay";
      fsOverlay.innerHTML =
        '<button type="button" class="close-btn" aria-label="Tutup">&times;</button>' +
        '<div class="fullscreen-download-box"></div>' +
        '<div class="fullscreen-image-wrapper">' +
          '<button type="button" class="sts-nav-btn left" aria-label="Sebelumnya">&#10094;</button>' +
          '<div class="fs-strip"></div>' +
          '<button type="button" class="sts-nav-btn right" aria-label="Berikutnya">&#10095;</button>' +
        '</div>' +
        '<div class="fullscreen-thumbs"></div>';
      document.body.appendChild(fsOverlay);
      fsStrip = fsOverlay.querySelector(".fs-strip");
      fsThumbs = fsOverlay.querySelector(".fullscreen-thumbs");
      fsDlBox = fsOverlay.querySelector(".fullscreen-download-box");

      items.forEach(function (it, i) {
        var fi = document.createElement("img");
        fi.src = resizeBloggerImg(it.img, "s1600");
        fi.alt = it.title || ""; fi.loading = "lazy";
        fsStrip.appendChild(fi);

        var ft = document.createElement("img");
        ft.src = resizeBloggerImg(it.img, "w120-h120-p-k-no-nu");
        ft.alt = ""; ft.loading = "lazy";
        ft.addEventListener("click", function (e) { e.stopPropagation(); scrollToIdx(fsStrip, i, true); });
        fsThumbs.appendChild(ft);
      });

      fsOverlay.querySelector(".close-btn").addEventListener("click", function () { fsOverlay.style.display = "none"; });
      fsOverlay.querySelector(".left").addEventListener("click", function (e) { e.stopPropagation(); scrollToIdx(fsStrip, (currentIndex - 1 + items.length) % items.length, true); });
      fsOverlay.querySelector(".right").addEventListener("click", function (e) { e.stopPropagation(); scrollToIdx(fsStrip, (currentIndex + 1) % items.length, true); });
      syncScroll(fsStrip, true);
    }

    function openFs(idx) {
      buildFs();
      fsOverlay.style.display = "flex";
      scrollToIdx(fsStrip, idx, true);
    }

    var progMain = false, progFs = false, tMain = 0, tFs = 0;
    function scrollToIdx(el, idx, isFs) {
      if (isFs) progFs = true; else progMain = true;
      el.classList.add("no-snap");
      var ch = el.children[idx];
      if (ch) el.scrollTo({ left: ch.offsetLeft, behavior: "smooth" });
      var done = function () {
        if (isFs) progFs = false; else progMain = false;
        el.classList.remove("no-snap");
        setActive(idx);
      };
      if (isFs) { clearTimeout(tFs); tFs = setTimeout(done, 280); }
      else { clearTimeout(tMain); tMain = setTimeout(done, 280); }
    }

    function syncScroll(el, isFs) {
      var tick = false;
      el.addEventListener("scroll", function () {
        if ((isFs ? progFs : progMain) || tick) return;
        tick = true;
        requestAnimationFrame(function () {
          var imgs = el.querySelectorAll("img"), cr = el.getBoundingClientRect();
          var best = 0, minD = Infinity;
          imgs.forEach(function (im, i) {
            var d = Math.abs(im.getBoundingClientRect().left - cr.left);
            if (d < minD) { minD = d; best = i; }
          });
          if (best !== currentIndex) setActive(best);
          tick = false;
        });
      }, { passive: true });
    }
    syncScroll(slider, false);

    var onActiveHook = null;
    function setActive(idx) {
      currentIndex = idx;
      var item = items[idx];
      titleEl.textContent = "(" + (idx + 1) + "/" + items.length + ") " + (item.title || "");
      renderDl(dlBox, item);
      if (fsBuilt && fsOverlay.style.display === "flex") renderDl(fsDlBox, item);
      thumbsEl.querySelectorAll("img").forEach(function (im, i) {
        im.classList.toggle("active", i === idx);
        if (i === idx) thumbsEl.scrollTo({ left: im.offsetLeft - thumbsEl.clientWidth / 2 + im.clientWidth / 2, behavior: "smooth" });
      });
      if (fsBuilt) {
        fsThumbs.querySelectorAll("img").forEach(function (im, i) {
          im.classList.toggle("active", i === idx);
          if (i === idx && fsOverlay.style.display === "flex") fsThumbs.scrollTo({ left: im.offsetLeft - fsThumbs.clientWidth / 2 + im.clientWidth / 2, behavior: "smooth" });
        });
      }
      if (onActiveHook) onActiveHook(idx);
    }

    mount.addEventListener("click", function (e) {
      var actEl = e.target.closest ? e.target.closest("[data-act]") : null;
      if (actEl) {
        var act = actEl.getAttribute("data-act");
        if (act === "toc-toggle") {
          var hidden = tocContent.style.display === "none";
          tocContent.style.display = hidden ? "block" : "none";
          tocIcon.textContent = hidden ? "-" : "+";
        } else if (act === "help-toggle") {
          e.stopPropagation(); tooltip.classList.toggle("show");
        } else if (act === "help-close") {
          e.stopPropagation(); tooltip.classList.remove("show");
        } else if (act === "prev") {
          scrollToIdx(slider, (currentIndex - 1 + items.length) % items.length, false);
        } else if (act === "next") {
          scrollToIdx(slider, (currentIndex + 1) % items.length, false);
        }
        return;
      }
      var tag = e.target.closest ? e.target.closest(".bussid-tag") : null;
      if (tag) {
        e.preventDefault();
        if (tag.classList.contains("disabled")) return;
        var tgt = (tag.getAttribute("data-target") || "").toLowerCase();
        var fIdx = items.findIndex(function (it) {
          return (it.title || "").toLowerCase().indexOf(tgt) !== -1 || (it.path || "").toLowerCase().indexOf(tgt) !== -1;
        });
        if (fIdx !== -1) {
          scrollToIdx(slider, fIdx, false);
          preview.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      }
    });

    mount.querySelectorAll(".bussid-tag").forEach(function (tag) {
      var tgt = (tag.getAttribute("data-target") || "").toLowerCase();
      var ok = items.some(function (it) {
        return (it.title || "").toLowerCase().indexOf(tgt) !== -1 || (it.path || "").toLowerCase().indexOf(tgt) !== -1;
      });
      if (!ok) tag.classList.add("disabled");
    });

    searchInput.addEventListener("input", function () {
      var kw = searchInput.value.toLowerCase().trim();
      dropdown.innerHTML = "";
      if (!kw) { dropdown.style.display = "none"; return; }
      var matches = items.map(function (it, i) { return { it: it, i: i }; }).filter(function (x) {
        return (x.it.title || "").toLowerCase().indexOf(kw) !== -1 || (x.it.path || "").toLowerCase().indexOf(kw) !== -1;
      });
      if (!matches.length) {
        dropdown.innerHTML = '<div class="dls-dropdown-item" style="color:#94a3b8;">Livery tidak ditemukan...</div>';
      } else {
        matches.forEach(function (m) {
          var d = document.createElement("div"); d.className = "dls-dropdown-item";
          var sub = m.it.path ? (m.it.path.split("/")[1] || "Livery") : "Livery";
          d.innerHTML = '<img class="dls-item-thumb" src="' + escHtml(resizeBloggerImg(m.it.img, "w120-h120-p-k-no-nu")) + '" alt="" loading="lazy"/>' +
            '<div class="dls-item-info"><span class="dls-item-title">' + escHtml(m.it.title) + '</span><span class="dls-item-path">' + escHtml(sub) + '</span></div>';
          d.addEventListener("click", function () {
            scrollToIdx(slider, m.i, false);
            dropdown.style.display = "none"; searchInput.value = "";
            preview.scrollIntoView({ behavior: "smooth", block: "center" });
          });
          dropdown.appendChild(d);
        });
      }
      dropdown.style.display = "block";
    });
    document.addEventListener("click", function (e) {
      if (!mount.contains(e.target)) dropdown.style.display = "none";
    });

    window.addEventListener("keydown", function (e) {
      if (document.activeElement === searchInput) return;
      var fsOpen = fsBuilt && fsOverlay.style.display === "flex";
      if (e.key === "ArrowLeft") fsOpen ? scrollToIdx(fsStrip, (currentIndex - 1 + items.length) % items.length, true) : scrollToIdx(slider, (currentIndex - 1 + items.length) % items.length, false);
      if (e.key === "ArrowRight") fsOpen ? scrollToIdx(fsStrip, (currentIndex + 1) % items.length, true) : scrollToIdx(slider, (currentIndex + 1) % items.length, false);
      if (e.key === "Escape" && fsOpen) fsOverlay.style.display = "none";
    });

    if (enable3d) {
      var BASE = "https://bussid3d.netlify.app/";
      var MODELS = {
        "yudistira-hd": BASE + "yudistira-hd.glb",
        "sadewa-shd": BASE + "sadewa-shd.glb",
        "nakula-shd": BASE + "nakula-shd.glb",
        "srikandi-shd": BASE + "srikandi-shd.glb",
        "arjuna-xhd": BASE + "arjuna-xhd.glb",
        "bimasena-sdd": BASE + "bimasena-sdd.glb"
      };
      var modelKeyFor = function (it) {
        var s = ((it && it.path) || "") + " " + ((it && it.title) || "");
        if (/yudistira/i.test(s)) return "yudistira-hd";
        if (/sadewa/i.test(s)) return "sadewa-shd";
        if (/nakula|tronton/i.test(s)) return "nakula-shd";
        if (/srikandi/i.test(s)) return "srikandi-shd";
        if (/arjuna/i.test(s)) return "arjuna-xhd";
        if (/bimasena/i.test(s)) return "bimasena-sdd";
        return null;
      };
      var ctrl = document.createElement("div"); ctrl.className = "sts3d-ctrl";
      ctrl.innerHTML = '<button type="button" class="sts3d-btn">3D View</button><button type="button" class="sts3d-reload">Reload 3D</button>';
      preview.appendChild(ctrl);
      var btn3d = ctrl.querySelector(".sts3d-btn"), reload3d = ctrl.querySelector(".sts3d-reload");
      var stage = document.createElement("div"); stage.className = "sts3d-stage";
      stage.innerHTML = '<canvas class="sts3d-canvas" tabindex="0"></canvas><div class="sts3d-msg hide"><span class="sts3d-msg-t"></span><button type="button" class="sts3d-msg-rl">Reload 3D</button></div><div class="sts3d-hint">Geser: putar | Cubit/scroll: zoom</div>';
      preview.appendChild(stage);
      var canvas = stage.querySelector(".sts3d-canvas"), msgEl = stage.querySelector(".sts3d-msg"), msgTxt = stage.querySelector(".sts3d-msg-t"), msgRl = stage.querySelector(".sts3d-msg-rl");

      var T = null, initP = null, renderer, scene, camera, controls, sun, curM = null, mode3d = false, shownIdx = -1, runId = 0, livTex = null;
      var showMsg = function (t, err) { msgTxt.textContent = t; msgEl.className = "sts3d-msg" + (err ? " err" : ""); };
      var hideMsg = function () { msgEl.className = "sts3d-msg hide"; };
      var ensureRenderer = function () {
        if (initP) return initP;
        initP = loadThreeModules().then(function (m) {
          T = m;
          renderer = new T.THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
          renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
          renderer.outputColorSpace = T.THREE.SRGBColorSpace;
          renderer.toneMapping = T.THREE.ACESFilmicToneMapping;
          renderer.setClearColor(0x252a30, 1);
          scene = new T.THREE.Scene();
          scene.environment = new T.THREE.PMREMGenerator(renderer).fromScene(new T.RoomEnvironment(), 0.04).texture;
          camera = new T.THREE.PerspectiveCamera(42, 1, 0.01, 2000);
          scene.add(new T.THREE.HemisphereLight(0xdfe8ff, 0x3a3f48, 0.7));
          sun = new T.THREE.DirectionalLight(0xffffff, 2.2); scene.add(sun);
          controls = new T.OrbitControls(camera, canvas); controls.enableDamping = true;
          if ("ResizeObserver" in window) new ResizeObserver(function () {
            if (!renderer || !stage.clientWidth) return;
            renderer.setSize(stage.clientWidth, stage.clientHeight, false);
            camera.aspect = stage.clientWidth / stage.clientHeight; camera.updateProjectionMatrix();
          }).observe(stage);
        }).catch(function (e) { initP = null; throw e; });
        return initP;
      };

      var show3d = function () {
        var idx = currentIndex, it = items[idx], key = modelKeyFor(it), id = ++runId;
        shownIdx = idx;
        if (!key) { showMsg("Model 3D belum tersedia untuk tipe ini."); return; }
        showMsg("Memuat preview 3D...");
        ensureRenderer().then(function () {
          if (id !== runId) return;
          if (curM && curM.key === key) return;
          return fetchBuf(MODELS[key]).then(function (b) { return new T.GLTFLoader().parseAsync(b, ""); }).then(function (g) {
            if (id !== runId) return;
            if (curM) scene.remove(curM.root);
            scene.add(g.scene); curM = { key: key, root: g.scene };
            var box = new T.THREE.Box3().setFromObject(g.scene), size = box.getSize(new T.THREE.Vector3()), ctr = box.getCenter(new T.THREE.Vector3());
            g.scene.position.y -= box.min.y; g.scene.position.x -= ctr.x; g.scene.position.z -= ctr.z;
            var r = Math.max(size.x, size.y, size.z) || 1;
            camera.position.set(r * 1.1, r * 0.55, r * 1.25); controls.target.set(0, size.y * 0.4, 0); controls.update();
            sun.position.set(r * 1.4, r * 2.5, r * 1.1);
          });
        }).then(function () {
          if (id !== runId || !curM) return;
          return fetchImageTexture(T.THREE, it.img, false);
        }).then(function (tex) {
          if (!tex || id !== runId) return;
          applyLiveryToModel(T.THREE, curM.root, tex, false);
          if (livTex && livTex !== tex) livTex.dispose();
          livTex = tex;
          hideMsg();
          renderer.setSize(stage.clientWidth || 320, stage.clientHeight || 320, false);
          camera.aspect = (stage.clientWidth || 320) / (stage.clientHeight || 320); camera.updateProjectionMatrix();
          renderer.setAnimationLoop(function () { controls.update(); renderer.render(scene, camera); });
        }).catch(function (err) {
          if (id === runId) showMsg("Gagal memuat 3D: " + err.message, true);
        });
      };

      var refresh3dBtn = function () {
        var key = modelKeyFor(items[currentIndex]);
        btn3d.disabled = !key && !mode3d;
        btn3d.textContent = mode3d ? "Kembali ke 2D" : "3D View";
      };
      btn3d.addEventListener("click", function (e) {
        e.stopPropagation();
        if (mode3d) {
          mode3d = false; runId++; stage.classList.remove("show"); ctrl.classList.remove("on"); btn3d.classList.remove("on"); preview.classList.remove("sts3d-active");
          if (renderer) renderer.setAnimationLoop(null); hideMsg(); refresh3dBtn();
        } else if (modelKeyFor(items[currentIndex])) {
          mode3d = true; stage.classList.add("show"); ctrl.classList.add("on"); btn3d.classList.add("on"); preview.classList.add("sts3d-active");
          show3d(); refresh3dBtn();
        }
      });
      reload3d.addEventListener("click", function (e) { e.stopPropagation(); if (mode3d) show3d(); });
      msgRl.addEventListener("click", function (e) { e.stopPropagation(); if (mode3d) show3d(); });
      if (tg3d) tg3d.addEventListener("change", function () {
        ctrl.style.display = tg3d.checked ? "" : "none";
        if (!tg3d.checked && mode3d) btn3d.click();
      });
      onActiveHook = function () { if (mode3d && currentIndex !== shownIdx) show3d(); refresh3dBtn(); };
      refresh3dBtn();
    }

    setActive(0);
  }

  // =========================================================
  // 2. MOD BUSSID 3D VIEWER CARD (#mod3dApp)
  // =========================================================
  function initMod3dCard() {
    var mount = document.getElementById("mod3dApp");
    var d = window.MOD3D_DATA;
    if (!mount || !d) return;

    var liveries = Array.isArray(d.liveries) ? d.liveries : [];
    var specs = Array.isArray(d.specs) ? d.specs : [];
    var dlLinks = Array.isArray(d.downloads) ? d.downloads : [];
    var poster = d.poster || (liveries[0] ? liveries[0].img : "");
    var activeLiv = 0;

    mount.className = "mod3d-card";

    var specsHtml = specs.length
      ? '<table class="mod3d-specs"><tbody>' + specs.map(function (s) {
          return '<tr><th>' + escHtml(s.label) + '</th><td>' + escHtml(s.value) + '</td></tr>';
        }).join("") + '</tbody></table>'
      : "";

    var dlHtml = "";
    if (d.downloadUrl || dlLinks.length) {
      dlHtml += '<div class="mod3d-dl-grid">';
      if (d.downloadUrl) {
        dlHtml += '<a class="mod3d-dl-btn" href="' + escHtml(d.downloadUrl) + '" rel="nofollow noopener" target="_blank">' + escHtml(d.downloadLabel || "Download Mod BUSSID") + '</a>';
      }
      dlLinks.forEach(function (lk) {
        if (lk && lk.url) {
          dlHtml += '<a class="mod3d-dl-btn alt" href="' + escHtml(lk.url) + '" rel="nofollow noopener" target="_blank">' + escHtml(lk.label || "Download") + '</a>';
        }
      });
      dlHtml += '</div>';
    }

    var passHtml = d.password
      ? '<div class="mod3d-pass" data-el="passBox"><span class="sts-copy-toast">Tersalin!</span>Password: <strong>' + escHtml(d.password) + '</strong> (ketuk untuk menyalin)</div>'
      : "";

    var livHtml = liveries.length
      ? '<div class="mod3d-livery-bar">' +
          '<div class="mod3d-bar-head">' +
            '<span>Pilih Livery Preview (' + liveries.length + ')</span>' +
            '<span class="mod3d-nav-pair">' +
              '<button type="button" data-act="liv-prev" aria-label="Livery sebelumnya">&#10094;</button>' +
              '<button type="button" data-act="liv-next" aria-label="Livery berikutnya">&#10095;</button>' +
            '</span>' +
          '</div>' +
          '<div class="mod3d-strip" data-el="livStrip">' +
            liveries.map(function (lv, i) {
              return '<button type="button" class="mod3d-chip' + (i === 0 ? ' active' : '') + '" data-liv-idx="' + i + '">' +
                '<img src="' + escHtml(resizeBloggerImg(lv.img, "w240-h140-p-k-no-nu")) + '" alt="' + escHtml(lv.name || "Livery") + '" loading="lazy"/>' +
                '<span>' + escHtml(lv.name || ("Livery " + (i + 1))) + '</span>' +
              '</button>';
            }).join("") +
          '</div>' +
        '</div>'
      : "";

    mount.innerHTML =
      '<div class="mod3d-head">' +
        '<h3 class="mod3d-title">' + escHtml(d.title || "3D Preview Mod BUSSID") + '</h3>' +
        '<span class="mod3d-badge">3D PREVIEW</span>' +
      '</div>' +
      '<div class="mod3d-stage-wrap" data-el="stageWrap">' +
        (poster ? '<img class="mod3d-poster" data-el="poster" src="' + escHtml(resizeBloggerImg(poster, "s1024")) + '" alt="' + escHtml(d.title || "Preview Mod") + '" fetchpriority="high"/>' : '') +
        '<canvas class="mod3d-canvas" data-el="canvas" tabindex="0" aria-label="Preview 3D Mod BUSSID"></canvas>' +
        '<div class="mod3d-overlay-cta">' +
          '<button type="button" class="mod3d-start-btn" data-act="start-3d">Lihat Preview 3D</button>' +
          '<span class="mod3d-overlay-sub">Putar 360&#176;, pinch zoom, geser kanan/kiri, dan uji livery sebelum download.</span>' +
        '</div>' +
        '<div class="mod3d-top-ctrl">' +
          '<button type="button" data-act="reset-cam">Reset Kamera</button>' +
          '<button type="button" data-act="close-3d">Tutup 3D</button>' +
        '</div>' +
        '<div class="mod3d-msg" data-el="msg"></div>' +
        '<div class="mod3d-hint">Geser: putar | Cubit/scroll: zoom | 2 jari: geser kanan/kiri</div>' +
      '</div>' +
      livHtml +
      '<div class="mod3d-custom-box" data-el="customBox">' +
        '<label class="mod3d-custom-toggle">' +
          '<span>Custom Livery (Uji Livery Milikmu)<small>Aktifkan untuk upload &amp; cek file PNG/JPG milik sendiri di model 3D</small></span>' +
          '<span class="mod3d-switch"><input type="checkbox" data-el="customToggle"/><span class="mod3d-slider-ui"></span></span>' +
        '</label>' +
        '<div class="mod3d-custom-body">' +
          '<label class="mod3d-file-lbl">Pilih Livery PNG/JPG<input type="file" accept="image/png,image/jpeg,image/webp" data-el="customFile" style="display:none;" disabled="disabled"/></label>' +
          '<span class="mod3d-custom-note" data-el="customNote">Status: Nonaktif</span>' +
        '</div>' +
      '</div>' +
      specsHtml +
      dlHtml +
      passHtml;

    var el = function (k) { return mount.querySelector('[data-el="' + k + '"]'); };
    var stageWrap = el("stageWrap"), canvas = el("canvas"), msgEl = el("msg"), posterEl = el("poster");
    var livStrip = el("livStrip"), customBox = el("customBox"), customToggle = el("customToggle");
    var customFile = el("customFile"), customNote = el("customNote"), passBox = el("passBox");

    var showMsg = function (txt, isErr) { msgEl.textContent = txt; msgEl.className = "mod3d-msg show" + (isErr ? " err" : ""); };
    var hideMsg = function () { msgEl.className = "mod3d-msg"; };

    if (passBox) {
      passBox.addEventListener("click", function () {
        copyText(String(d.password || ""), function () { flashCopyToast(passBox); });
      });
    }

    var customBlobUrl = null;
    customToggle.addEventListener("change", function () {
      var on = customToggle.checked;
      customBox.classList.toggle("is-on", on);
      customFile.disabled = !on;
      customNote.textContent = on ? "Aktif — silakan pilih file PNG/JPG milikmu." : "Status: Nonaktif";
      if (!on && isLive && liveries[activeLiv]) applyTextureUrl(liveries[activeLiv].img, false);
    });

    customFile.addEventListener("change", function () {
      var f = customFile.files && customFile.files[0];
      if (!f || !customToggle.checked) return;
      if (customBlobUrl) URL.revokeObjectURL(customBlobUrl);
      customBlobUrl = URL.createObjectURL(f);
      customNote.textContent = "Dipakai: " + f.name;
      if (isLive) applyTextureUrl(customBlobUrl, true);
      else start3d(function () { applyTextureUrl(customBlobUrl, true); });
    });

    var T = null, initP = null, renderer, scene, camera, controls, modelRoot = null, livTex = null, isLive = false, isBussid = false, homeCam = null;

    function resize3d() {
      if (!renderer || !stageWrap.clientWidth || !stageWrap.clientHeight) return;
      renderer.setSize(stageWrap.clientWidth, stageWrap.clientHeight, false);
      camera.aspect = stageWrap.clientWidth / stageWrap.clientHeight;
      camera.updateProjectionMatrix();
    }

    function ensureRenderer() {
      if (initP) return initP;
      initP = loadThreeModules().then(function (m) {
        T = m;
        renderer = new T.THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, /Android/i.test(navigator.userAgent) ? 1.5 : 2));
        renderer.outputColorSpace = T.THREE.SRGBColorSpace;
        renderer.toneMapping = T.THREE.ACESFilmicToneMapping;
        renderer.setClearColor(0x1e242b, 1);
        scene = new T.THREE.Scene();
        scene.environment = new T.THREE.PMREMGenerator(renderer).fromScene(new T.RoomEnvironment(), 0.04).texture;
        camera = new T.THREE.PerspectiveCamera(42, 1, 0.01, 2000);
        scene.add(new T.THREE.HemisphereLight(0xdfe8ff, 0x3a3f48, 0.8));
        var sun = new T.THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(5, 8, 6); scene.add(sun);
        controls = new T.OrbitControls(camera, canvas);
        controls.enableDamping = true; controls.dampingFactor = 0.08; controls.screenSpacePanning = true;
        controls.touches = { ONE: T.THREE.TOUCH.ROTATE, TWO: T.THREE.TOUCH.DOLLY_PAN };
        controls.mouseButtons = { LEFT: T.THREE.MOUSE.ROTATE, MIDDLE: T.THREE.MOUSE.DOLLY, RIGHT: T.THREE.MOUSE.PAN };
        if ("ResizeObserver" in window) new ResizeObserver(resize3d).observe(stageWrap);
      }).catch(function (e) { initP = null; throw e; });
      return initP;
    }

    function fitAndPlace(root) {
      if (modelRoot) scene.remove(modelRoot);
      modelRoot = root; scene.add(root);
      root.updateMatrixWorld(true);
      var box = new T.THREE.Box3().setFromObject(root), sz = box.getSize(new T.THREE.Vector3()), ct = box.getCenter(new T.THREE.Vector3());
      root.position.y -= box.min.y; root.position.x -= ct.x; root.position.z -= ct.z;
      root.updateMatrixWorld(true);
      var r = Math.max(sz.x, sz.y, sz.z) || 1;
      var c2 = new T.THREE.Box3().setFromObject(root).getCenter(new T.THREE.Vector3());
      camera.near = Math.max(r / 1000, 0.001); camera.far = Math.max(r * 200, 1000); camera.updateProjectionMatrix();
      homeCam = { p: new T.THREE.Vector3(c2.x + r * 0.95, c2.y + r * 0.45, c2.z + r * 1.15), t: c2.clone() };
      camera.position.copy(homeCam.p); controls.target.copy(homeCam.t); controls.update();
    }

    function applyTextureUrl(url, isLocalBlob) {
      if (!modelRoot || !url) return;
      showMsg("Memasang livery...");
      fetchImageTexture(T.THREE, url, isLocalBlob).then(function (tex) {
        applyLiveryToModel(T.THREE, modelRoot, tex, isBussid);
        if (livTex && livTex !== tex) livTex.dispose();
        livTex = tex;
        hideMsg();
      }).catch(function (err) {
        showMsg("Gagal pasang livery: " + err.message, true);
      });
    }

    function start3d(onReady) {
      if (!d.modelUrl) { showMsg("URL file model 3D belum diisi.", true); return; }
      stageWrap.classList.add("is-live"); isLive = true;
      showMsg("Memuat engine 3D...");
      ensureRenderer().then(function () {
        resize3d();
        if (modelRoot) return;
        showMsg("Mengunduh file model...");
        return fetchBuf(d.modelUrl).then(function (buf) {
          var u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
          var isGlb = String.fromCharCode(u[0], u[1], u[2], u[3]) === "glTF";
          isBussid = !isGlb;
          if (isGlb) return new T.GLTFLoader().parseAsync(buf, "").then(function (g) { fitAndPlace(g.scene); });
          fitAndPlace(buildBussidGroup(T.THREE, buf));
        });
      }).then(function () {
        hideMsg();
        renderer.setAnimationLoop(function () { controls.update(); renderer.render(scene, camera); });
        if (onReady) onReady();
        else if (customToggle.checked && customBlobUrl) applyTextureUrl(customBlobUrl, true);
        else if (liveries[activeLiv]) applyTextureUrl(liveries[activeLiv].img, false);
      }).catch(function (err) {
        showMsg("Gagal memuat model 3D: " + err.message, true);
      });
    }

    function selectLivery(idx) {
      if (!liveries.length) return;
      activeLiv = (idx + liveries.length) % liveries.length;
      mount.querySelectorAll(".mod3d-chip").forEach(function (c, i) { c.classList.toggle("active", i === activeLiv); });
      var actChip = mount.querySelector('.mod3d-chip[data-liv-idx="' + activeLiv + '"]');
      if (actChip && livStrip) livStrip.scrollTo({ left: actChip.offsetLeft - livStrip.clientWidth / 2 + actChip.clientWidth / 2, behavior: "smooth" });
      if (posterEl && liveries[activeLiv].img) posterEl.src = resizeBloggerImg(liveries[activeLiv].img, "s1024");
      if (isLive) {
        if (customToggle.checked) { customToggle.checked = false; customBox.classList.remove("is-on"); customFile.disabled = true; customNote.textContent = "Status: Nonaktif"; }
        applyTextureUrl(liveries[activeLiv].img, false);
      }
    }

    mount.addEventListener("click", function (e) {
      var act = e.target.closest ? e.target.closest("[data-act]") : null;
      if (act) {
        var a = act.getAttribute("data-act");
        if (a === "start-3d") start3d();
        else if (a === "close-3d") { isLive = false; stageWrap.classList.remove("is-live"); if (renderer) renderer.setAnimationLoop(null); hideMsg(); }
        else if (a === "reset-cam" && homeCam) { camera.position.copy(homeCam.p); controls.target.copy(homeCam.t); controls.update(); }
        else if (a === "liv-prev") selectLivery(activeLiv - 1);
        else if (a === "liv-next") selectLivery(activeLiv + 1);
        return;
      }
      var chip = e.target.closest ? e.target.closest(".mod3d-chip") : null;
      if (chip) selectLivery(parseInt(chip.getAttribute("data-liv-idx"), 10));
    });
  }

  // =========================================================
  // 3. SR MOD VIEWER (#srMasterApp) — Support .bussidmod & .glb
  //    LCP-friendly: 2D tetap tampil saat 3D sedang dimuat
  // =========================================================
  function initSrModViewer() {
    var mount = document.getElementById("srMasterApp");
    var data = window.MOD_VIEW_DATA;
    if (!mount || !data || !Array.isArray(data.mods) || !data.mods.length) return;

    var mods = data.mods;
    var modIdx = 0;
    var livIdx = 0;
    var mode3d = data.default3d !== false;
    var useLivery = false;
    var hideModeBtn = false;
    var customLiv = null;
    var customFileUrl = "";
    var lastCustomSrc = "";

    if (!document.getElementById("srLivExtraCss")) {
      var st = document.createElement("style");
      st.id = "srLivExtraCss";
      st.textContent =
        ".sr-card .sr-liv-opts{display:grid;grid-template-columns:1fr 1fr;gap:6px;width:100%;margin-top:8px;}" +
        ".sr-card .sr-chk-btn{display:flex;align-items:center;justify-content:center;gap:6px;padding:7px 8px;border-radius:6px;background:#1e293b;border:1px solid #334155;color:#e2e8f0;font-size:12px;font-weight:600;cursor:pointer;user-select:none;}" +
        ".sr-card .sr-chk-btn input{margin:0;width:14px;height:14px;accent-color:#0284c7;cursor:pointer;}" +
        ".sr-card .sr-try-bar{display:grid;grid-template-columns:1fr 1fr 1fr;width:100%;margin-top:8px;border-radius:6px;overflow:hidden;border:1px solid #8b5cf6;background:#1e1b4b;}" +
        ".sr-card .sr-try-url{width:100%;height:36px;padding:0 8px;background:#1e1b4b;color:#fff;border:0;border-right:1px solid rgba(255,255,255,.2);font-size:11.5px;min-width:0;outline:none;}" +
        ".sr-card .sr-try-url::placeholder{color:#c4b5fd;opacity:.85;}" +
        ".sr-card .sr-try-file{height:36px;padding:0 8px;background:#2e1065;color:#ede9fe;border-right:1px solid rgba(255,255,255,.2);font-size:11.5px;font-weight:600;display:flex;align-items:center;justify-content:center;cursor:pointer;min-width:0;}" +
        ".sr-card .sr-try-file span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
        ".sr-card .sr-try-go{height:36px;padding:0 8px;background:#7c3aed;color:#fff;border:0;font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;text-align:center;}" +
        ".sr-card .sr-try-go:hover{background:#6d28d9;}";
      document.head.appendChild(st);
    }

    mount.className = "sr-card";
    mount.innerHTML =
      '<div class="sts-slider-wrapper" data-el="preview">' +
        (mods.length > 1 ? '<button type="button" class="sts-nav-btn left" data-el="modPrev" aria-label="Mod sebelumnya">&#10094;</button>' : '') +
        '<div class="sts-mobile-slider" data-el="slider"><img data-el="img2d" alt="Livery" fetchpriority="high"/></div>' +
        (mods.length > 1 ? '<button type="button" class="sts-nav-btn right" data-el="modNext" aria-label="Mod berikutnya">&#10095;</button>' : '') +
        '<div class="sts3d-ctrl"><button type="button" class="sts3d-btn" data-el="modeBtn" style="display:none;">2D Livery View</button></div>' +
        '<div class="sts3d-stage" data-el="stage">' +
          '<canvas class="sts3d-canvas" data-el="canvas" tabindex="0"></canvas>' +
          '<div class="sts3d-hint">Geser: putar | Cubit/scroll: zoom</div>' +
        '</div>' +
        '<div class="sts3d-msg hide" data-el="msg"><span data-el="msgTxt"></span><button type="button" class="sts3d-msg-rl" data-el="msgRl">Reload 3D</button></div>' +
      '</div>' +
      '<div class="sts-download-box" data-el="dlBox"></div>' +
      '<div class="sts-image-title" data-el="modTitle"></div>' +
      '<div class="sts-thumbnail-bar" data-el="thumbs"></div>' +
      '<div class="sts-image-title" data-el="livTitle"></div>' +
      '<div class="sts-download-box" data-el="livDlBox"></div>' +
      '<div class="sr-liv-opts" data-el="livOpts" style="display:none;">' +
        '<label class="sr-chk-btn"><input type="checkbox" data-el="chkUseLiv" /><span>Pakai Livery</span></label>' +
        '<label class="sr-chk-btn"><input type="checkbox" data-el="chkHideBtn" /><span>Hide Button</span></label>' +
      '</div>' +
      '<div class="sr-try-bar" data-el="tryBar">' +
        '<input type="url" class="sr-try-url" data-el="tryUrl" placeholder="URL PNG/JPEG..." />' +
        '<label class="sr-try-file"><input type="file" data-el="tryFile" accept="image/png,image/jpeg,.png,.jpg,.jpeg" style="display:none;" /><span data-el="tryFileTxt">Upload PNG/JPG</span></label>' +
        '<button type="button" class="sr-try-go" data-el="tryGo">Coba Livery</button>' +
      '</div>';

    var q = function (k) { return mount.querySelector('[data-el="' + k + '"]'); };
    var preview = q("preview"), img2d = q("img2d"), modeBtn = q("modeBtn");
    var modPrev = q("modPrev"), modNext = q("modNext");
    var stage = q("stage"), canvas = q("canvas"), msgEl = q("msg"), msgTxt = q("msgTxt"), msgRl = q("msgRl");
    var dlBox = q("dlBox"), livDlBox = q("livDlBox"), modTitleEl = q("modTitle"), livTitleEl = q("livTitle"), thumbsEl = q("thumbs");
    var livOptsEl = q("livOpts"), chkUseLiv = q("chkUseLiv"), chkHideBtn = q("chkHideBtn");
    var tryUrlIn = q("tryUrl"), tryFileIn = q("tryFile"), tryFileTxt = q("tryFileTxt"), tryGoBtn = q("tryGo");

    function curMod() { return mods[modIdx]; }
    function curLivs() { var m = curMod(); return Array.isArray(m.liveries) ? m.liveries : []; }
    function showMsg(t, isErr) { msgTxt.textContent = t; msgEl.className = "sts3d-msg" + (isErr ? " err" : ""); }
    function hideMsg() { msgEl.className = "sts3d-msg hide"; }

    function renderDl() {
      dlBox.innerHTML = "";
      livDlBox.innerHTML = "";
      var m = curMod(), livs = curLivs(), lv = livs[livIdx];

      if (m.modelUrl) {
        var modGrp = document.createElement("div"); modGrp.className = "sts-download-btn-group grid-cols-1";
        var modA = document.createElement("a");
        modA.className = "sts-btn-main";
        modA.href = m.modelUrl; modA.rel = "nofollow noopener"; modA.target = "_blank";
        modA.textContent = m.downloadLabel || "Download Mod";
        modGrp.appendChild(modA);
        dlBox.appendChild(modGrp);
      }

      var livBtns = [];
      if (lv && (lv.downloadUrl || lv.img)) {
        livBtns.push({ mod: false, label: "Download Livery", url: lv.downloadUrl || lv.img });
      }
      if (lv && Array.isArray(lv.extraLinks)) {
        lv.extraLinks.forEach(function (ex) {
          if (ex && ex.url) livBtns.push({ mod: true, label: ex.label || "Download Mod", url: ex.url });
        });
      }
      if (livBtns.length) {
        var n = livBtns.length;
        var cls = n === 1 ? "grid-cols-1" : (n === 2 || n === 4 ? "grid-cols-2" : "grid-cols-3");
        var grp = document.createElement("div"); grp.className = "sts-download-btn-group " + cls;
        livBtns.forEach(function (b) {
          var a = document.createElement("a");
          a.className = b.mod ? "sts-btn-main" : "sts-btn-mod";
          a.href = b.url; a.rel = "nofollow noopener"; a.target = "_blank"; a.textContent = b.label;
          grp.appendChild(a);
        });
        livDlBox.appendChild(grp);
      }
    }

    function renderThumbs() {
      thumbsEl.innerHTML = "";
      var livs = curLivs();
      if (!livs.length) { thumbsEl.style.display = "none"; return; }
      thumbsEl.style.display = "flex";
      livs.forEach(function (lv, i) {
        var th = document.createElement("img");
        th.src = resizeBloggerImg(lv.img, "w120-h120-p-k-no-nu");
        th.alt = lv.name || "Livery";
        th.width = 54; th.height = 54; th.loading = "lazy"; th.decoding = "async";
        if (i === livIdx) th.classList.add("active");
        th.addEventListener("click", function () {
          livIdx = i;
          customLiv = null;
          useLivery = true;
          if (chkUseLiv) chkUseLiv.checked = true;
          updateUI();
          if (mode3d) show3d();
        });
        thumbsEl.appendChild(th);
      });
    }

    function syncSize(bytes) {
      if (!bytes || isNaN(bytes)) return;
      var txt = bytes >= 1048576
        ? (bytes / 1048576).toFixed(1).replace(/\.0$/, "") + " MB"
        : (bytes >= 1024 ? Math.round(bytes / 1024) + " KB" : bytes + " B");
      document.querySelectorAll('[data-sync="size"]').forEach(function (el) { el.textContent = txt; });
    }

    function syncLiveryCount() {
      var mMatch = (livTitleEl.textContent || "").match(/^\(\d+\/(\d+)\)/);
      var totalLiv = mMatch ? parseInt(mMatch[1], 10) : curLivs().length;
      var livRow = document.querySelector('[data-sync-row="livery"]');
      var livSent = document.querySelector('[data-sync="liverySentence"]');
      if (totalLiv > 0) {
        if (livRow) livRow.style.display = "";
        if (livSent) livSent.style.display = "";
        document.querySelectorAll('[data-sync="liveryCount"]').forEach(function (el) {
          el.textContent = el.tagName === "TD" ? totalLiv + " Livery" : String(totalLiv);
        });
      } else {
        if (livRow) livRow.style.display = "none";
        if (livSent) livSent.style.display = "none";
      }
    }

    function syncAuthor() {
      var authorCell = document.querySelector('[data-field="author"]');
      if (!authorCell) return;
      var val = (authorCell.textContent || "").trim();
      var isEmpty = !val || val === "-" || val.toLowerCase() === "tidak diketahui";
      document.querySelectorAll('[data-sync="author"]').forEach(function (el) {
        el.textContent = isEmpty ? "seseorang yang tidak diketahui" : val;
      });
    }

    var stageReady = false;
    function updateUI() {
      var m = curMod(), livs = curLivs(), lv = livs[livIdx];
      var showStageNow = mode3d && (stageReady || !livs.length);
      preview.classList.toggle("sts3d-ready", showStageNow);
      stage.classList.toggle("show", showStageNow);
      modTitleEl.textContent = (mods.length > 1 ? "(" + (modIdx + 1) + "/" + mods.length + ") " : "") + (m.name || "");
      if (!livs.length) {
        modeBtn.style.display = "none";
        livTitleEl.textContent = "";
        livTitleEl.style.display = "none";
        if (livOptsEl) livOptsEl.style.display = "none";
      } else {
        modeBtn.style.display = hideModeBtn ? "none" : "inline-flex";
        modeBtn.classList.toggle("on", mode3d);
        modeBtn.textContent = mode3d ? "2D Livery View" : "3D View";
        img2d.src = resizeBloggerImg(lv.img, "s1024");
        img2d.alt = lv.name || "Livery";
        livTitleEl.style.display = "";
        livTitleEl.textContent = "(" + (livIdx + 1) + "/" + livs.length + ") " + (lv.name || "");
        if (livOptsEl) livOptsEl.style.display = "grid";
        thumbsEl.querySelectorAll("img").forEach(function (im, i) {
          im.classList.toggle("active", i === livIdx);
          if (i === livIdx) thumbsEl.scrollTo({ left: im.offsetLeft - thumbsEl.clientWidth / 2 + im.clientWidth / 2, behavior: "smooth" });
        });
      }
      syncLiveryCount();
      renderDl();
    }

    var T = null, initP = null, renderer, scene, camera, controls, sun, curM = null, loadedUrl = "", isBussid = true, livTex = null, runId = 0, sizeByUrl = {};
    function ensureRenderer() {
      if (initP) return initP;
      initP = loadThreeModules().then(function (m) {
        T = m;
        renderer = new T.THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.outputColorSpace = T.THREE.SRGBColorSpace;
        renderer.toneMapping = T.THREE.ACESFilmicToneMapping;
        renderer.setClearColor(0x252a30, 1);
        scene = new T.THREE.Scene();
        scene.environment = new T.THREE.PMREMGenerator(renderer).fromScene(new T.RoomEnvironment(), 0.04).texture;
        camera = new T.THREE.PerspectiveCamera(42, 1, 0.01, 2000);
        scene.add(new T.THREE.HemisphereLight(0xdfe8ff, 0x3a3f48, 0.8));
        sun = new T.THREE.DirectionalLight(0xffffff, 2.2); scene.add(sun);
        controls = new T.OrbitControls(camera, canvas); controls.enableDamping = true;
        if ("ResizeObserver" in window) new ResizeObserver(function () {
          if (!renderer || !stage.clientWidth) return;
          renderer.setSize(stage.clientWidth, stage.clientHeight, false);
          camera.aspect = stage.clientWidth / stage.clientHeight; camera.updateProjectionMatrix();
        }).observe(stage);
      }).catch(function (e) { initP = null; throw e; });
      return initP;
    }

    function fitModel(root) {
      if (curM) scene.remove(curM);
      curM = root; scene.add(root);
      var box = new T.THREE.Box3().setFromObject(root), sz = box.getSize(new T.THREE.Vector3()), ct = box.getCenter(new T.THREE.Vector3());
      root.position.y -= box.min.y; root.position.x -= ct.x; root.position.z -= ct.z;
      var r = Math.max(sz.x, sz.y, sz.z) || 1;
      camera.near = Math.max(r / 150, 0.15);
      camera.far = Math.max(r * 20, 120);
      camera.updateProjectionMatrix();
      camera.position.set(r * 1.1, r * 0.55, r * 1.25); controls.target.set(0, sz.y * 0.4, 0); controls.update();
      sun.position.set(r * 1.4, r * 2.5, r * 1.1);
    }

    function show3d(force) {
      var m = curMod(), lv = curLivs()[livIdx], id = ++runId;
      if (!m.modelUrl) { showMsg("URL model 3D belum diisi.", true); return; }
      showMsg("Memuat preview 3D...");
      ensureRenderer().then(function () {
        if (id !== runId) return;
        if (curM && loadedUrl === m.modelUrl && !force) {
          if (sizeByUrl[m.modelUrl]) syncSize(sizeByUrl[m.modelUrl]);
          return;
        }
        return fetchBuf(m.modelUrl, { cache: force ? "no-store" : "default" }).then(function (buf) {
          if (id !== runId) return;
          sizeByUrl[m.modelUrl] = buf.byteLength;
          syncSize(buf.byteLength);
          var u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
          var isGlb = String.fromCharCode(u[0], u[1], u[2], u[3]) === "glTF";
          isBussid = !isGlb;
          loadedUrl = m.modelUrl;
          if (isGlb) {
            return new T.GLTFLoader().parseAsync(buf, "").then(function (g) {
              if (id !== runId) return;
              fitModel(g.scene);
            });
          }
          fitModel(buildBussidGroup(T.THREE, buf));
        });
      }).then(function () {
        if (id !== runId) return;
        if (customLiv && customLiv.url) {
          return fetchImageTexture(T.THREE, customLiv.url, !!customLiv.isBlob).then(function (tex) {
            if (id !== runId) return;
            applyLiveryToModel(T.THREE, curM, tex, isBussid);
            if (livTex && livTex !== tex) livTex.dispose();
            livTex = tex;
          });
        }
        if (useLivery && lv && lv.img) {
          return fetchImageTexture(T.THREE, lv.img, false).then(function (tex) {
            if (id !== runId) return;
            applyLiveryToModel(T.THREE, curM, tex, isBussid);
            if (livTex && livTex !== tex) livTex.dispose();
            livTex = tex;
          });
        }
        restoreDefaultLivery(curM);
      }).then(function () {
        if (id !== runId) return;
        stageReady = true;
        preview.classList.add("sts3d-ready");
        stage.classList.add("show");
        renderer.setSize(stage.clientWidth || 320, stage.clientHeight || 320, false);
        camera.aspect = (stage.clientWidth || 320) / (stage.clientHeight || 320); camera.updateProjectionMatrix();
        renderer.setAnimationLoop(function () { controls.update(); renderer.render(scene, camera); });
        hideMsg();
      }).catch(function (err) {
        if (id === runId) showMsg("Gagal memuat 3D: " + err.message, true);
      });
    }

    function switchMod(delta) {
      if (mods.length <= 1) return;
      modIdx = (modIdx + delta + mods.length) % mods.length;
      livIdx = 0;
      useLivery = false;
      customLiv = null;
      if (chkUseLiv) chkUseLiv.checked = false;
      stageReady = false;
      mode3d = true;
      renderThumbs();
      updateUI();
      show3d();
    }
    if (modPrev) modPrev.addEventListener("click", function () { switchMod(-1); });
    if (modNext) modNext.addEventListener("click", function () { switchMod(1); });

    if (chkUseLiv) {
      chkUseLiv.addEventListener("change", function () {
        useLivery = chkUseLiv.checked;
        customLiv = null;
        if (!mode3d) {
          mode3d = true;
          updateUI();
        }
        if (curM && loadedUrl === curMod().modelUrl && !useLivery) {
          restoreDefaultLivery(curM);
          hideMsg();
        } else {
          show3d();
        }
      });
    }
    if (chkHideBtn) {
      chkHideBtn.addEventListener("change", function () {
        hideModeBtn = chkHideBtn.checked;
        updateUI();
      });
    }
    if (tryUrlIn) {
      tryUrlIn.addEventListener("input", function () {
        if ((tryUrlIn.value || "").trim()) lastCustomSrc = "url";
      });
    }
    if (tryFileIn) {
      tryFileIn.addEventListener("change", function () {
        var f = tryFileIn.files && tryFileIn.files[0];
        if (!f) return;
        var okType = f.type === "image/png" || f.type === "image/jpeg" || /\.(png|jpe?g)$/i.test(f.name || "");
        if (!okType) {
          showMsg("Format file harus PNG atau JPEG.", true);
          tryFileIn.value = "";
          return;
        }
        if (customFileUrl) URL.revokeObjectURL(customFileUrl);
        customFileUrl = URL.createObjectURL(f);
        lastCustomSrc = "file";
        if (tryFileTxt) tryFileTxt.textContent = f.name;
        hideMsg();
      });
    }
    if (tryGoBtn) {
      tryGoBtn.addEventListener("click", function () {
        var urlVal = tryUrlIn ? (tryUrlIn.value || "").trim() : "";
        var chosen = null;
        if (lastCustomSrc === "file" && customFileUrl) {
          chosen = { url: customFileUrl, isBlob: true };
        } else if (urlVal) {
          if (!/^https?:\/\//i.test(urlVal)) {
            showMsg("URL livery harus diawali http:// atau https://", true);
            return;
          }
          chosen = { url: urlVal, isBlob: false };
        } else if (customFileUrl) {
          chosen = { url: customFileUrl, isBlob: true };
        } else {
          showMsg("Masukkan URL atau upload file PNG/JPEG terlebih dahulu.", true);
          return;
        }
        customLiv = chosen;
        mode3d = true;
        updateUI();
        show3d();
      });
    }

    modeBtn.addEventListener("click", function () {
      if (!curLivs().length) return;
      mode3d = !mode3d;
      updateUI();
      if (mode3d) show3d();
      else { runId++; if (renderer) renderer.setAnimationLoop(null); hideMsg(); }
    });
    msgRl.addEventListener("click", function () { mode3d = true; updateUI(); show3d(true); });

    renderThumbs();
    updateUI();
    syncAuthor();

    // Tunda auto-load 3D sampai elemen terlihat di layar + browser idle (agar LCP tidak terganggu)
    if (mode3d) {
      var triggerAuto3d = function () {
        var run = function () { if (mode3d) show3d(); };
        if (typeof window.requestIdleCallback === "function") {
          window.requestIdleCallback(run, { timeout: 1200 });
        } else {
          setTimeout(run, 150);
        }
      };
      if ("IntersectionObserver" in window) {
        var io = new IntersectionObserver(function (entries) {
          if (entries.some(function (e) { return e.isIntersecting; })) {
            io.disconnect();
            triggerAuto3d();
          }
        }, { rootMargin: "150px 0px" });
        io.observe(mount);
      } else {
        triggerAuto3d();
      }
    }
  }

  // =========================================================
  // 4. STATIC SEO MOD GALLERY (#modGalStatic)
  // =========================================================
  function initModGalStatic() {
    var wrap = document.getElementById("modGalStatic");
    if (!wrap) return;
    var slider = wrap.querySelector('[data-el="slider"]');
    var thumbBar = wrap.querySelector('[data-el="thumbs"]');
    if (!slider || !thumbBar) return;
    var slides = slider.querySelectorAll("img");
    var total = slides.length;
    if (!total) return;

    var cur = 0;
    var thumbs = [];

    slides.forEach(function (sl, i) {
      var th = document.createElement("img");
      th.src = resizeBloggerImg(sl.getAttribute("src"), "w120-h120-p-k-no-nu");
      th.alt = sl.getAttribute("alt") || ("Thumbnail " + (i + 1));
      th.width = 54; th.height = 54; th.loading = "lazy"; th.decoding = "async";
      if (i === 0) th.classList.add("active");
      th.addEventListener("click", function () { go(i); });
      thumbBar.appendChild(th);
      thumbs.push(th);
    });

    function setActiveThumb(idx) {
      cur = idx;
      thumbs.forEach(function (im, i) {
        im.classList.toggle("active", i === cur);
        if (i === cur) thumbBar.scrollTo({ left: im.offsetLeft - thumbBar.clientWidth / 2 + im.clientWidth / 2, behavior: "smooth" });
      });
    }

    function go(idx) {
      var next = (idx + total) % total;
      var slide = slides[next];
      if (slide) slider.scrollTo({ left: slide.offsetLeft, behavior: "smooth" });
      setActiveThumb(next);
    }

    var tick = false;
    slider.addEventListener("scroll", function () {
      if (tick) return;
      tick = true;
      requestAnimationFrame(function () {
        var cr = slider.getBoundingClientRect();
        var best = cur, minD = Infinity;
        slides.forEach(function (sl, i) {
          var d = Math.abs(sl.getBoundingClientRect().left - cr.left);
          if (d < minD) { minD = d; best = i; }
        });
        if (best !== cur) setActiveThumb(best);
        tick = false;
      });
    }, { passive: true });

    wrap.querySelectorAll(".sts-nav-btn").forEach(function (btn) {
      btn.addEventListener("click", function () { go(cur + parseInt(btn.getAttribute("data-dir"), 10)); });
    });
  }

  function boot() {
    initStsMasterGallery();
    initMod3dCard();
    initSrModViewer();
    initModGalStatic();
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();
