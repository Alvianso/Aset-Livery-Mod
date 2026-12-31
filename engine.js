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

  var THREE_CDN_BASE = "https://esm.sh/three@0.169.0";

  // --- SHARED UTILITIES ---
  function escHtml(s) {
    return String(s || "").replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function clamp8(v) {
    return v < 0 ? 0 : (v > 255 ? 255 : v);
  }

  function formatBytes(b) {
    if (!b || isNaN(b)) return "0 B";
    return b >= 1048576
      ? (b / 1048576).toFixed(1).replace(/\.0$/, "") + " MB"
      : (b >= 1024 ? Math.round(b / 1024) + " KB" : b + " B");
  }

  function formatProgressMsg(prefix, loaded, total) {
    if (total > 0) {
      var pct = Math.min(100, Math.round((loaded / total) * 100));
      return prefix + " " + pct + "% (" + formatBytes(loaded) + " / " + formatBytes(total) + ")";
    }
    return loaded > 0 ? (prefix + " " + formatBytes(loaded)) : prefix;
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

  function fetchBuf(u, opt, onProgress) {
    var o = { mode: "cors", credentials: "omit" };
    if (opt) for (var k in opt) o[k] = opt[k];
    var maxTries = (opt && opt._retries !== undefined) ? opt._retries : 1;
    delete o._retries;

    function attempt(tryNum) {
      return fetch(u, o).then(function (r) {
        if (!r.ok) throw new Error("HTTP " + r.status);
        if (typeof onProgress !== "function" || !r.body || !r.body.getReader) {
          return r.arrayBuffer();
        }
        var total = parseInt(r.headers.get("content-length"), 10) || 0;
        var reader = r.body.getReader();
        var chunks = [];
        var loaded = 0;
        var lastTick = 0;
        onProgress(0, total);
        function pump() {
          return reader.read().then(function (res) {
            if (res.done) {
              onProgress(loaded, total || loaded);
              var out = new Uint8Array(loaded);
              var off = 0;
              for (var i = 0; i < chunks.length; i++) {
                out.set(chunks[i], off);
                off += chunks[i].byteLength;
              }
              return out.buffer;
            }
            chunks.push(res.value);
            loaded += res.value.byteLength;
            var now = Date.now();
            if (now - lastTick >= 60) {
              lastTick = now;
              onProgress(loaded, total);
            }
            return pump();
          });
        }
        return pump();
      }).catch(function (err) {
        if (tryNum < maxTries) {
          return new Promise(function (resolve) { setTimeout(resolve, 1000); }).then(function () {
            return attempt(tryNum + 1);
          });
        }
        throw err;
      });
    }
    return attempt(0);
  }

  function fetchImageTexture(THREE, url, isLocalBlob) {
    if (isLocalBlob) {
      return new Promise(function (res, rej) {
        new THREE.TextureLoader().load(url, res, undefined, rej);
      });
    }
    return fetchBuf(resizeBloggerImg(url, "s2048"), { cache: "no-store" })
      .catch(function () {
        return fetchBuf("https://images.weserv.nl/?url=" + encodeURIComponent(url.replace(/^https?:\/\//, "")) + "&w=2048&output=png");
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

  // Shared lazy Three.js module cache (diunduh 1x saja per halaman; cache-bust otomatis jika sebelumnya gagal)
  var threeLibPromise = null;
  var threeRetryCount = 0;
  function loadThreeModules() {
    if (threeLibPromise) return threeLibPromise;
    var base = THREE_CDN_BASE;
    var q = threeRetryCount > 0 ? ("?r=" + threeRetryCount) : "";
    threeLibPromise = Promise.all([
      import(base + q),
      import(base + "/examples/jsm/controls/OrbitControls.js" + q),
      import(base + "/examples/jsm/loaders/GLTFLoader.js" + q),
      import(base + "/examples/jsm/environments/RoomEnvironment.js" + q)
    ]).then(function (m) {
      return {
        THREE: m[0],
        OrbitControls: m[1].OrbitControls,
        GLTFLoader: m[2].GLTFLoader,
        RoomEnvironment: m[3].RoomEnvironment
      };
    }).catch(function (e) {
      threeLibPromise = null;
      threeRetryCount++;
      throw e;
    });
    return threeLibPromise;
  }

  // Lazy-loaded Panorama HDRI + 11-Stage PBR addons (hanya diunduh saat Panorama diaktifkan)
  var threePanoPromise = null;
  var panoRetryCount = 0;
  function loadThreePanoModules() {
    if (threePanoPromise) return threePanoPromise;
    var base = THREE_CDN_BASE;
    var q = panoRetryCount > 0 ? ("?r=" + panoRetryCount) : "";
    threePanoPromise = Promise.all([
      loadThreeModules(),
      import(base + "/examples/jsm/loaders/RGBELoader.js" + q),
      import(base + "/examples/jsm/objects/GroundedSkybox.js" + q),
      import(base + "/examples/jsm/objects/Reflector.js" + q),
      import(base + "/examples/jsm/postprocessing/EffectComposer.js" + q),
      import(base + "/examples/jsm/postprocessing/RenderPass.js" + q),
      import(base + "/examples/jsm/postprocessing/UnrealBloomPass.js" + q),
      import(base + "/examples/jsm/postprocessing/OutputPass.js" + q)
    ]).then(function (m) {
      return {
        THREE: m[0].THREE,
        RGBELoader: m[1].RGBELoader,
        GroundedSkybox: m[2].GroundedSkybox,
        Reflector: m[3].Reflector,
        EffectComposer: m[4].EffectComposer,
        RenderPass: m[5].RenderPass,
        UnrealBloomPass: m[6].UnrealBloomPass,
        OutputPass: m[7].OutputPass
      };
    }).catch(function (e) {
      threePanoPromise = null;
      panoRetryCount++;
      throw e;
    });
    return threePanoPromise;
  }

  // --- PROCEDURAL NOISE (MICRO-AGGREGATE fBm UNTUK ASPAL PANORAMA) ---
  function hash2(x, y, seed) {
    var s = seed === undefined ? 1337 : seed;
    var n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041);
    n = (n ^ (n >>> 13)) * 1274126177;
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function valueNoise2D(x, y, seed) {
    var xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    var u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    var a = hash2(xi, yi, seed), b = hash2(xi + 1, yi, seed);
    var c = hash2(xi, yi + 1, seed), d = hash2(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function fbm2D(x, y, octaves, seed) {
    var oct = octaves || 4, s = seed === undefined ? 1337 : seed;
    var val = 0, amp = 0.5, freq = 1, norm = 0;
    for (var i = 0; i < oct; i++) {
      val += valueNoise2D(x * freq, y * freq, s + i * 97) * amp;
      norm += amp; amp *= 0.5; freq *= 2.0;
    }
    return val / norm;
  }

  // --- SHARED MS-NRBF (.bussidmod) + KTX/ETC1 DECODER ---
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

  var ETC_TBL = [[2, 8], [5, 17], [9, 29], [13, 42], [18, 60], [24, 80], [33, 106], [47, 183]];
  function decodeETC1(data, off, w, h) {
    var out = new Uint8Array(w * h * 4), bw = (w + 3) >> 2, bh = (h + 3) >> 2, c = new Int32Array(6), p = off;
    for (var by = 0; by < bh; by++) {
      for (var bx = 0; bx < bw; bx++, p += 8) {
        var b3 = data[p + 3], diff = (b3 >> 1) & 1, flip = b3 & 1;
        var t1 = ETC_TBL[(b3 >> 5) & 7], t2 = ETC_TBL[(b3 >> 2) & 7];
        if (diff) {
          var r = data[p] >> 3, g = data[p + 1] >> 3, b = data[p + 2] >> 3;
          var dr = ((data[p] & 7) ^ 4) - 4, dg = ((data[p + 1] & 7) ^ 4) - 4, db = ((data[p + 2] & 7) ^ 4) - 4;
          c[0] = (r << 3) | (r >> 2); c[1] = (g << 3) | (g >> 2); c[2] = (b << 3) | (b >> 2);
          r += dr; g += dg; b += db;
          c[3] = (r << 3) | (r >> 2); c[4] = (g << 3) | (g >> 2); c[5] = (b << 3) | (b >> 2);
        } else {
          c[0] = (data[p] >> 4) * 17; c[1] = (data[p + 1] >> 4) * 17; c[2] = (data[p + 2] >> 4) * 17;
          c[3] = (data[p] & 15) * 17; c[4] = (data[p + 1] & 15) * 17; c[5] = (data[p + 2] & 15) * 17;
        }
        var msb = (data[p + 4] << 8) | data[p + 5], lsb = (data[p + 6] << 8) | data[p + 7];
        for (var x = 0; x < 4; x++) {
          var gx = bx * 4 + x; if (gx >= w) continue;
          for (var y = 0; y < 4; y++) {
            var gy = by * 4 + y; if (gy >= h) continue;
            var i = x * 4 + y, sub = flip ? (y >> 1) : (x >> 1), t = sub ? t2 : t1, o = sub * 3;
            var idx = (((msb >> i) & 1) << 1) | ((lsb >> i) & 1);
            var m = idx === 0 ? t[0] : idx === 1 ? t[1] : idx === 2 ? -t[0] : -t[1];
            var q = (gy * w + gx) * 4;
            out[q] = clamp8(c[o] + m);
            out[q + 1] = clamp8(c[o + 1] + m);
            out[q + 2] = clamp8(c[o + 2] + m);
            out[q + 3] = 255;
          }
        }
      }
    }
    return out;
  }

  function flipRows(img) {
    var rb = img.w * 4, a = img.rgba, tmp = new Uint8Array(rb);
    for (var y = 0, y2 = img.h - 1; y < y2; y++, y2--) {
      tmp.set(a.subarray(y * rb, y * rb + rb));
      a.copyWithin(y * rb, y2 * rb, y2 * rb + rb);
      a.set(tmp, y2 * rb);
    }
    return img;
  }

  function decodeKTX(bytes) {
    if (!bytes || bytes.length < 64) return null;
    if (bytes[0] !== 0xAB || bytes[1] !== 0x4B || bytes[2] !== 0x54 || bytes[3] !== 0x58) return null;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var le = dv.getUint32(12, true) === 0x04030201;
    var g = function (i) { return dv.getUint32(16 + i * 4, le); };
    var gl = g(3), w = g(5), h = g(6), kvLen = g(11), imgOff = 64 + kvLen + 4;
    var topDown = false;
    if (kvLen > 0) {
      var kvStr = new TextDecoder().decode(bytes.subarray(64, 64 + kvLen));
      if (/KTXorientation[\s\S]*?T=d/i.test(kvStr)) topDown = true;
    }
    var img = null;
    if (gl === 0x8D64 || gl === 0x9274) img = { w: w, h: h, rgba: decodeETC1(bytes, imgOff, w, h) };
    else if (gl === 0x1908) img = { w: w, h: h, rgba: bytes.slice(imgOff, imgOff + w * h * 4) };
    else if (gl === 0x1907) {
      var o = new Uint8Array(w * h * 4);
      for (var i = 0, s = imgOff; i < w * h; i++, s += 3) {
        o[i * 4] = bytes[s]; o[i * 4 + 1] = bytes[s + 1]; o[i * 4 + 2] = bytes[s + 2]; o[i * 4 + 3] = 255;
      }
      img = { w: w, h: h, rgba: o };
    } else {
      return null;
    }
    return topDown ? flipRows(img) : img;
  }

  function decodeBlobToRGBA(blob) {
    if (typeof createImageBitmap === "function") {
      return createImageBitmap(blob, { imageOrientation: "none" }).then(function (bmp) {
        var cv = document.createElement("canvas"); cv.width = bmp.width; cv.height = bmp.height;
        var cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(bmp, 0, 0);
        return { w: bmp.width, h: bmp.height, rgba: new Uint8Array(cx.getImageData(0, 0, bmp.width, bmp.height).data.buffer) };
      }).catch(function () {
        return decodeBlobViaImg(blob);
      });
    }
    return decodeBlobViaImg(blob);
  }

  function decodeBlobViaImg(blob) {
    return new Promise(function (resolve, reject) {
      var img = new Image(), u = URL.createObjectURL(blob);
      img.onload = function () {
        URL.revokeObjectURL(u);
        var cv = document.createElement("canvas");
        cv.width = img.naturalWidth || img.width; cv.height = img.naturalHeight || img.height;
        var cx = cv.getContext("2d", { willReadFrequently: true }); cx.drawImage(img, 0, 0);
        resolve({ w: cv.width, h: cv.height, rgba: new Uint8Array(cx.getImageData(0, 0, cv.width, cv.height).data.buffer) });
      };
      img.onerror = function (e) { URL.revokeObjectURL(u); reject(e); };
      img.src = u;
    });
  }

  function decodeAnyTexture(bytes) {
    var k = decodeKTX(bytes);
    if (k) return Promise.resolve(k);
    return decodeBlobToRGBA(new Blob([bytes])).then(function (res) {
      return flipRows(res);
    });
  }

  function makeCompositeGlassDataTex(THREE, renderer, img, c, flipV) {
    var tr = Math.round(c.x * 255), tg = Math.round(c.y * 255), tb = Math.round(c.z * 255);
    var baseA = Math.min(Math.max(typeof c.w === "number" ? c.w : 0.36, 0.24), 0.42);
    var out = new Uint8Array(img.w * img.h * 4), src = img.rgba;
    for (var i = 0; i < out.length; i += 4) {
      var sr = src[i], sg = src[i + 1], sb = src[i + 2];
      var sa = src[i + 3] / 255;
      if (sa < 0.96 && sr < 22 && sg < 22 && sb < 22) sa *= 0.35;
      var outA = sa + baseA * (1 - sa);
      var inv = outA > 1e-5 ? 1 / outA : 0;
      out[i]     = clamp8((sr * sa + tr * baseA * (1 - sa)) * inv);
      out[i + 1] = clamp8((sg * sa + tg * baseA * (1 - sa)) * inv);
      out[i + 2] = clamp8((sb * sa + tb * baseA * (1 - sa)) * inv);
      out[i + 3] = clamp8(outA * 255);
    }
    var tex = new THREE.DataTexture(out, img.w, img.h, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    if (renderer && renderer.capabilities) tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    tex.flipY = false;
    if (flipV) { tex.repeat.y = -1; tex.offset.y = 1; }
    tex.needsUpdate = true;
    return tex;
  }

  function sanitizeGeometry(g) {
    if (!g || !g.attributes) return g;
    var pos = g.attributes.position;
    if (pos) {
      var pa = pos.array;
      for (var i = 0; i < pa.length; i++) if (!Number.isFinite(pa[i])) pa[i] = 0;
    }
    ["uv", "uv1"].forEach(function (uvName) {
      var uv = g.attributes[uvName];
      if (uv) {
        var ua = uv.array;
        for (var j = 0; j < ua.length; j++) if (!Number.isFinite(ua[j])) ua[j] = 0;
      }
    });
    var nrm = g.attributes.normal;
    if (!nrm) {
      g.computeVertexNormals();
      nrm = g.attributes.normal;
    }
    if (nrm) {
      var arr = nrm.array, hasBad = false;
      for (var k = 0; k < arr.length; k += 3) {
        var nx = arr[k], ny = arr[k + 1], nz = arr[k + 2];
        var l2 = nx * nx + ny * ny + nz * nz;
        if (!(l2 > 1e-10) || !Number.isFinite(l2)) { hasBad = true; break; }
      }
      if (hasBad) {
        var orig = new Float32Array(arr);
        g.computeVertexNormals();
        var comp = g.attributes.normal.array;
        for (var m = 0; m < orig.length; m += 3) {
          var ox = orig[m], oy = orig[m + 1], oz = orig[m + 2];
          var ol2 = ox * ox + oy * oy + oz * oz;
          if (!(ol2 > 1e-10) || !Number.isFinite(ol2)) {
            ox = comp[m]; oy = comp[m + 1]; oz = comp[m + 2];
            ol2 = ox * ox + oy * oy + oz * oz;
          }
          if (ol2 > 1e-10 && Number.isFinite(ol2)) {
            var inv = 1 / Math.sqrt(ol2);
            comp[m] = ox * inv; comp[m + 1] = oy * inv; comp[m + 2] = oz * inv;
          } else {
            comp[m] = 0; comp[m + 1] = 1; comp[m + 2] = 0;
          }
        }
        g.attributes.normal.needsUpdate = true;
      }
    }
    return g;
  }

  function isMeshShown(o) {
    for (var cur = o; cur; cur = cur.parent) if (!cur.visible) return false;
    if (o.isMesh && o.material) {
      var mats = Array.isArray(o.material) ? o.material : [o.material];
      if (mats.length && mats.every(function (m) { return m && m.visible === false; })) return false;
    }
    return true;
  }

  function visibleBox(THREE, root) {
    var box = new THREE.Box3(), b = new THREE.Box3();
    root.updateMatrixWorld(true);
    root.traverse(function (o) {
      if (o.isMesh && isMeshShown(o)) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        if (o.geometry.boundingBox && !o.geometry.boundingBox.isEmpty()) {
          b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
          box.union(b);
        }
      }
    });
    return box;
  }

  function wheelBottomY(THREE, root) {
    var minY = Infinity, count = 0, b = new THREE.Box3();
    root.updateMatrixWorld(true);
    root.traverse(function (o) {
      if (o.isMesh && isMeshShown(o) && o.userData && o.userData.isWheel) {
        if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
        if (o.geometry.boundingBox && !o.geometry.boundingBox.isEmpty()) {
          b.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
          if (b.min.y < minY) minY = b.min.y;
          count++;
        }
      }
    });
    return count >= 2 ? minY : null;
  }

  // Sembunyikan part animasi/lampu yang diparkir di bawah tanah (misal "LAMP JB5 MALAM" di y < -0.35 di bawah ban)
  // lalu ratakan posisi ban tepat di y = 0 dan center X/Z.
  function prepareModelBounds(THREE, root) {
    root.position.set(0, 0, 0);
    root.updateMatrixWorld(true);
    var box = visibleBox(THREE, root);
    if (box.isEmpty()) {
      root.traverse(function (o) { o.visible = true; });
      box = visibleBox(THREE, root);
    }

    var wMinPre = wheelBottomY(THREE, root);
    if (wMinPre !== null) {
      var tmpB = new THREE.Box3();
      root.traverse(function (o) {
        if (o.isMesh && isMeshShown(o) && !(o.userData && o.userData.isWheel)) {
          if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
          if (o.geometry.boundingBox && !o.geometry.boundingBox.isEmpty()) {
            tmpB.copy(o.geometry.boundingBox).applyMatrix4(o.matrixWorld);
            if (tmpB.max.y < wMinPre - 0.05) {
              (o.parent && o.parent !== root ? o.parent : o).visible = false;
            }
          }
        }
      });
      box = visibleBox(THREE, root);
    }

    var size = box.getSize(new THREE.Vector3());
    var ctr = box.getCenter(new THREE.Vector3());
    var wMinY = wheelBottomY(THREE, root);
    var floorY = (wMinY !== null && Math.abs(wMinY - box.min.y) < size.y * 0.35) ? wMinY : box.min.y;
    var baseY = -floorY;
    root.position.set(-ctr.x, baseY, -ctr.z);
    root.updateMatrixWorld(true);

    var finalBox = visibleBox(THREE, root);
    var finalCenter = finalBox.getCenter(new THREE.Vector3());
    var radius = Math.max(size.x, size.y, size.z) || 4.5;
    return {
      box: finalBox,
      size: size,
      center: finalCenter,
      radius: radius,
      baseY: baseY,
      baseX: -ctr.x,
      baseZ: -ctr.z
    };
  }

  function disposeObject3D(root, keepTex) {
    if (!root) return;
    var mats = new Set(), texs = new Set();
    root.traverse(function (o) {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
          if (m) mats.add(m);
        });
      }
    });
    if (root.userData && root.userData.texCache) {
      root.userData.texCache.forEach(function (t) { if (t && t.isTexture) texs.add(t); });
    }
    mats.forEach(function (m) {
      if (m._origState && m._origState.map) texs.add(m._origState.map);
      if (m._glassLivTex) texs.add(m._glassLivTex);
      ["map", "emissiveMap", "alphaMap", "bumpMap", "roughnessMap", "normalMap"].forEach(function (k) {
        if (m[k] && m[k].isTexture) texs.add(m[k]);
      });
      m.dispose();
    });
    texs.forEach(function (t) { if (t !== keepTex) t.dispose(); });
  }

  var BODY_RE = /body|bodi|livery|paint|caros|exterior|carpaint|chassis.?skin/i;
  var NOT_BODY_RE = /glass|kaca|window|windscreen|windshield|lamp|light|glow|mirror|ban|tyre|tire|wheel|rim|chrome/i;

  function buildBussidGroupAsync(THREE, renderer, buf, opts) {
    var options = opts || {};
    var flipV = !!options.flipV;
    var sssOn = options.sssOn !== false;

    return new Promise(function (resolve, reject) {
      try {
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
        var kvOf = function (d) {
          var o = {}, list = dict(d);
          for (var i = 0; i < list.length; i++) o[list[i].key] = list[i].value;
          return o;
        };

        var partByName = new Map(dict(vdata && vdata.parts).map(function (e) { return [e.key, e.value]; }));
        var isHiddenPart = function (name) {
          var part = partByName.get(name);
          if (!part) return /^(cube|plane|collider|hitbox|rg)(\.\d+)?$/i.test(name);
          var type = getDictVal(part.enums, "partType");
          return type === "RainGlass" || type === "Collider" || getDictVal(part.enums, "lodType") === "AlwaysHidden";
        };
        var isWheelPart = function (name) {
          var part = partByName.get(name);
          if (part && getDictVal(part.enums, "partType") === "Wheel") return true;
          return /^(wheel|wfl|wfr|wrl|wrr|wml|wmr|roda|ban)/i.test(name || "");
        };

        var meshById = new Map(dict(model.meshes).map(function (e) { return [e.key, e.value]; }));
        var matById = new Map(dict(model.materials).map(function (e) { return [e.key, e.value]; }));
        var texById = new Map(dict(model.textures).map(function (e) { return [e.key, e.value]; }));
        var alphaById = new Map(dict(model.alphaTextures).map(function (e) { return [e.key, e.value]; }));
        var infoByName = new Map(dict(vdata && vdata.materials).map(function (e) { return [e.key, e.value]; }));

        var fileName = function (x) { return String(x || "").split(/[\\/]/).pop().trim().toLowerCase(); };
        var livPart = partByName.get("_LiveryTexture");
        var livRaw = (livPart && getDictVal(livPart.strings, "liveryTextureName")) || "";
        var declaredLivLower = livRaw.trim().toLowerCase();
        var declaredLivFile = fileName(livRaw);
        var hasLiveryData = false;

        var rawImgCache = new Map();
        var texCache = new Map();
        var allMaterials = new Set();

        var decodeMergedRGBA = function (id) {
          if (rawImgCache.has(id)) return rawImgCache.get(id);
          var t = texById.get(id);
          if (!t || !t.bytes || !t.bytes.length) {
            rawImgCache.set(id, Promise.resolve(null));
            return rawImgCache.get(id);
          }
          var bytes = t.bytes instanceof Uint8Array ? t.bytes : new Uint8Array(t.bytes);
          var p = decodeAnyTexture(bytes).then(function (img) {
            if (!img) return null;
            var a = alphaById.get(id);
            if (a && a.bytes && a.bytes.length) {
              var abytes = a.bytes instanceof Uint8Array ? a.bytes : new Uint8Array(a.bytes);
              return decodeAnyTexture(abytes).then(function (al) {
                var hasAlpha = false;
                if (al && al.w === img.w && al.h === img.h) {
                  for (var i = 0; i < img.w * img.h; i++) img.rgba[i * 4 + 3] = al.rgba[i * 4];
                  hasAlpha = true;
                }
                return { w: img.w, h: img.h, rgba: img.rgba, hasAlpha: hasAlpha, name: (t.nameLCase || "").toLowerCase() };
              }).catch(function () {
                return { w: img.w, h: img.h, rgba: img.rgba, hasAlpha: false, name: (t.nameLCase || "").toLowerCase() };
              });
            }
            var hasA = false;
            for (var j = 3; j < img.rgba.length; j += 64) {
              if (img.rgba[j] < 250) { hasA = true; break; }
            }
            return { w: img.w, h: img.h, rgba: img.rgba, hasAlpha: hasA, name: (t.nameLCase || "").toLowerCase() };
          }).catch(function () { return null; });
          rawImgCache.set(id, p);
          return p;
        };

        var getTexture = function (id) {
          if (id === null || id === undefined || !texById.has(id)) return Promise.resolve(null);
          if (texCache.has(id)) return Promise.resolve(texCache.get(id));
          return decodeMergedRGBA(id).then(function (img) {
            if (!img) return null;
            if (texCache.has(id)) return texCache.get(id);
            var tex = new THREE.DataTexture(img.rgba, img.w, img.h, THREE.RGBAFormat);
            tex.colorSpace = THREE.SRGBColorSpace;
            tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
            tex.magFilter = THREE.LinearFilter;
            tex.minFilter = THREE.LinearMipmapLinearFilter;
            tex.generateMipmaps = true;
            if (renderer && renderer.capabilities) tex.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
            tex.flipY = false;
            tex.userData = { hasAlpha: img.hasAlpha, name: img.name };
            if (flipV) { tex.repeat.y = -1; tex.offset.y = 1; }
            tex.needsUpdate = true;
            texCache.set(id, tex);
            return tex;
          });
        };

        var matPromiseCache = new Map();
        var getMat = function (id) {
          if (matPromiseCache.has(id)) return matPromiseCache.get(id);
          var md = matById.get(id);
          if (!md) {
            var fb = new THREE.MeshStandardMaterial({ color: 0xbbbbbb, roughness: 0.6 });
            allMaterials.add(fb);
            var fbp = Promise.resolve(fb);
            matPromiseCache.set(id, fbp);
            return fbp;
          }

          var nm = md.name || ("mat" + id), sh = md.shaderName || "";
          var cols = kvOf(md.colors), fl = kvOf(md.floats), tx = kvOf(md.textures);
          var c = cols._Color || { x: 1, y: 1, z: 1, w: 1 };
          var alpha = typeof c.w === "number" ? c.w : 1;
          var refl = fl._ReflStrength !== undefined ? fl._ReflStrength : 0.12;
          var smooth = fl._ReflSmoothness !== undefined ? fl._ReflSmoothness : 0.5;
          var mainTexId = tx._MainTex !== undefined ? tx._MainTex : null;

          var info = infoByName.get(nm);
          var infoRefl = info ? getDictVal(info.floats, "Reflections") : null;
          var infoDiff = info ? fileName(getDictVal(info.strings, "DiffuseTexture")) : "";

          var mainTexMeta = mainTexId !== null ? texById.get(mainTexId) : null;
          var mainTexName = ((mainTexMeta && mainTexMeta.nameLCase) || "").trim().toLowerCase();
          var matchesByMeta = !!(declaredLivLower && (mainTexName === declaredLivLower || fileName(mainTexName) === declaredLivFile));
          var matchesByInfo = !!(declaredLivFile && infoDiff && infoDiff === declaredLivFile);
          var isLivery = matchesByMeta || matchesByInfo;

          var isGlass = sh ? /glass|transparent/i.test(sh) : /glass|transparent|window|kaca/i.test(nm);
          var isCar = !isGlass && /carpaint/i.test(sh);
          var isLamp = !isGlass && /glow|lamp/i.test(sh);
          var isBusBody = !isGlass && !isCar && !isLamp && BODY_RE.test(nm) && !NOT_BODY_RE.test(nm);

          var col = new THREE.Color(0xd9e0e8);
          if (cols._Color) col.setRGB(c.x, c.y, c.z, THREE.SRGBColorSpace);

          var finishMat = function (m) {
            m.name = nm;
            if (isLivery) { m._isLivery = true; hasLiveryData = true; }
            allMaterials.add(m);
            return m;
          };

          var mp;
          if (isCar || isBusBody) {
            mp = getTexture(mainTexId).then(function (mainTex) {
              var isChromeCarpaint = (/chrome|velg|rim|stainless/i.test(nm) || (infoRefl !== null && infoRefl >= 0.7)) && !isLivery;
              var baseSheen = isCar ? 0.28 : 0.18;
              var m = new THREE.MeshPhysicalMaterial({
                color: mainTex ? 0xffffff : col,
                map: mainTex || null,
                roughness: isChromeCarpaint ? 0.15 : (isCar ? 0.24 : 0.32),
                metalness: isChromeCarpaint ? 0.82 : (isCar ? 0.16 : 0.06),
                clearcoat: isCar ? 0.95 : 0.62,
                clearcoatRoughness: isCar ? 0.07 : 0.13,
                sheen: sssOn ? baseSheen : 0,
                sheenRoughness: 0.38,
                sheenColor: new THREE.Color(0xdbeafe),
                envMapIntensity: isChromeCarpaint ? 1.3 : 1.05
              });
              m.userData.baseSheen = baseSheen;
              if (!declaredLivFile && isCar && !isChromeCarpaint) { m._isLivery = true; hasLiveryData = true; }
              return finishMat(m);
            });
          } else if (isGlass) {
            var glassTint = { x: c.x, y: c.y, z: c.z, w: alpha };
            mp = (mainTexId !== null && alpha > 0.001 ? decodeMergedRGBA(mainTexId) : Promise.resolve(null)).then(function (dec) {
              if (dec && dec.hasAlpha) {
                var gmap = makeCompositeGlassDataTex(THREE, renderer, dec, glassTint, flipV);
                texCache.set("glass_" + id, gmap);
                return { gmap: gmap, composite: true };
              }
              if (dec) {
                return getTexture(mainTexId).then(function (t) { return { gmap: t, composite: false }; });
              }
              return { gmap: null, composite: false };
            }).then(function ( gRes ) {
              var m = new THREE.MeshPhysicalMaterial({
                color: gRes.composite ? 0xffffff : col,
                map: gRes.gmap || null,
                opacity: gRes.composite ? 1 : Math.min(Math.max(alpha, 0.24), 0.42),
                roughness: 0.07,
                metalness: 0.0,
                clearcoat: 1.0,
                clearcoatRoughness: 0.05,
                envMapIntensity: 1.25,
                transparent: true,
                depthWrite: false,
                side: THREE.DoubleSide
              });
              if (alpha <= 0.001) m.visible = false;
              m._isGlass = true;
              m._tint = glassTint;
              m.userData.noCast = true;
              m.userData.isGlass = true;
              return finishMat(m);
            });
          } else if (isLamp) {
            var glowId = tx._GlowTex !== undefined ? tx._GlowTex : null;
            mp = Promise.all([getTexture(mainTexId), glowId !== null ? getTexture(glowId) : Promise.resolve(null)]).then(function (pair) {
              var mainTex = pair[0], glowTex = pair[1] || mainTex;
              var m = new THREE.MeshPhysicalMaterial({
                color: mainTex ? 0xffffff : col,
                map: mainTex || null,
                roughness: 0.28,
                metalness: 0.0,
                clearcoat: 0.45,
                emissive: 0xffffff,
                emissiveMap: glowTex || null,
                emissiveIntensity: glowId !== null ? 0.55 : 0.38,
                sheen: sssOn ? 0.22 : 0,
                sheenColor: col
              });
              m.userData.baseSheen = 0.22;
              if (alpha === 0) m.visible = false;
              return finishMat(m);
            });
          } else {
            mp = getTexture(mainTexId).then(function (mainTex) {
              var hasAlpha = !!(mainTex && mainTex.userData && mainTex.userData.hasAlpha) || alpha < 0.99;
              var isChrome = (infoRefl !== null ? infoRefl >= 0.5 : /chrome|metal|velg|rim|stainless|exhaust|knalpot/i.test(nm));
              var m = new THREE.MeshStandardMaterial({
                color: mainTex ? 0xffffff : col,
                map: mainTex || null,
                roughness: isChrome ? 0.18 : THREE.MathUtils.clamp(1 - smooth * 0.75, 0.28, 0.92),
                metalness: isChrome ? 0.85 : 0.08,
                envMapIntensity: isChrome ? 1.3 : (0.55 + refl * 2.2),
                transparent: hasAlpha,
                opacity: alpha < 0.99 ? alpha : 1,
                alphaTest: hasAlpha ? 0.05 : 0,
                side: hasAlpha ? THREE.DoubleSide : THREE.FrontSide
              });
              if (alpha === 0) m.visible = false;
              return finishMat(m);
            });
          }

          matPromiseCache.set(id, mp);
          return mp;
        };

        var geoCache = new Map();
        var getGeometry = function (id) {
          if (geoCache.has(id)) return geoCache.get(id);
          var md = meshById.get(id);
          if (!md || !md.vertices) return null;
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
          if (md.uv2 && md.uv2.length === n * 2) g.setAttribute("uv1", new THREE.BufferAttribute(md.uv2, 2));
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
          sanitizeGeometry(g);
          geoCache.set(id, g);
          return g;
        };

        var root = new THREE.Group();
        var pending = [];
        var buildNode = function (go, hiddenAncestor, wheelAncestor) {
          var obj = new THREE.Object3D();
          root.add(obj);
          obj.name = go.name || "node";
          var p = go.position, q = go.rotation, s = go.localScale;
          obj.position.set(-p.x, p.y, p.z);
          obj.quaternion.set(q.x, -q.y, -q.z, q.w);
          obj.scale.set(s.x, s.y, s.z);

          var hidden = !!(hiddenAncestor || isHiddenPart(obj.name));
          var isWheel = !!(wheelAncestor || isWheelPart(obj.name));
          if (hidden) obj.visible = false;

          if (go.meshId && meshById.has(go.meshId)) {
            var g = getGeometry(go.meshId);
            if (g) {
              var ids = go.materialsIds ? Array.from(go.materialsIds) : [];
              var nG = g.groups.reduce(function (a, gr) { return Math.max(a, gr.materialIndex + 1); }, 1);
              var matPs = [];
              for (var mi = 0; mi < nG; mi++) matPs.push(getMat(ids[Math.min(mi, ids.length - 1)] || 0));
              pending.push(Promise.all(matPs).then(function (mats) {
                var isFakeShadow = /fake.?shadow/i.test(obj.name);
                if (isFakeShadow) {
                  mats.forEach(function (mt) { if (mt && mt.transparent) mt.depthWrite = false; });
                }
                var mesh = new THREE.Mesh(g, mats.length === 1 ? mats[0] : mats);
                mesh.name = obj.name;
                mesh.userData.isWheel = isWheel;
                mesh.castShadow = !isFakeShadow && !mats.some(function (mt) { return mt && (mt.userData.noCast || mt.transparent); });
                mesh.receiveShadow = !isFakeShadow;
                if (mats.some(function (mt) { return mt && mt._isGlass; })) mesh.renderOrder = 2;
                obj.add(mesh);
              }));
            }
          }
          if (go.children && go.children._items) {
            for (var c = 0; c < go.children._size; c++) {
              if (go.children._items[c]) buildNode(go.children._items[c], hidden, isWheel);
            }
          }
        };

        dict(model.gameObjects).forEach(function (e) { buildNode(e.value, false, false); });

        Promise.all(pending).then(function () {
          root.userData = {
            hasLiveryData: hasLiveryData,
            texCache: texCache,
            allMaterials: allMaterials
          };
          resolve(root);
        }).catch(reject);
      } catch (err) {
        reject(err);
      }
    });
  }

  function saveOrigMatState(m) {
    if (!m || m._origState) return;
    m._origState = {
      map: m.map,
      color: m.color ? m.color.clone() : null,
      opacity: m.opacity,
      transparent: m.transparent,
      depthWrite: m.depthWrite,
      polygonOffset: m.polygonOffset
    };
  }

  function restoreDefaultLivery(root) {
    if (!root) return;
    root.traverse(function (o) {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (!m || !m._origState) return;
        if (m._glassLivTex) { m._glassLivTex.dispose(); m._glassLivTex = null; }
        m.map = m._origState.map;
        if (m.color && m._origState.color) m.color.copy(m._origState.color);
        m.opacity = m._origState.opacity;
        m.transparent = m._origState.transparent;
        m.depthWrite = m._origState.depthWrite;
        m.polygonOffset = m._origState.polygonOffset;
        m.polygonOffsetFactor = 0;
        m.polygonOffsetUnits = 0;
        m.needsUpdate = true;
      });
    });
  }

  function applyLiveryToModel(THREE, root, tex, flipY, opts) {
    if (!root || !tex) return;
    var options = opts || {};
    var includeGlass = options.includeGlass !== false;
    var flipV = !!options.flipV;

    restoreDefaultLivery(root);

    tex.flipY = !!flipY;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(1, flipV ? -1 : 1);
    tex.offset.set(0, flipV ? 1 : 0);
    tex.needsUpdate = true;

    var byData = root.userData && root.userData.hasLiveryData;
    var makeTintedGlass = function (c) {
      var imgEl = tex.image;
      var w = (imgEl && (imgEl.naturalWidth || imgEl.width)) || 1;
      var h = (imgEl && (imgEl.naturalHeight || imgEl.height)) || 1;
      var cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      var ctx = cv.getContext("2d");
      var tintA = Math.min(Math.max(typeof c.w === "number" ? c.w : 0.35, 0.22), 0.42);
      ctx.fillStyle = "rgba(" + Math.round(c.x * 255) + "," + Math.round(c.y * 255) + "," + Math.round(c.z * 255) + "," + tintA + ")";
      ctx.fillRect(0, 0, w, h);
      if (imgEl) ctx.drawImage(imgEl, 0, 0);
      var gt = new THREE.CanvasTexture(cv);
      gt.flipY = !!flipY;
      gt.colorSpace = THREE.SRGBColorSpace;
      gt.wrapS = gt.wrapT = THREE.RepeatWrapping;
      gt.repeat.copy(tex.repeat);
      gt.offset.copy(tex.offset);
      gt.needsUpdate = true;
      return gt;
    };

    root.traverse(function (o) {
      if (!o.isMesh) return;
      (Array.isArray(o.material) ? o.material : [o.material]).forEach(function (m) {
        if (!m) return;
        if (byData) {
          if (!m._isLivery) return;
          if (m._isGlass && !includeGlass) return;
          saveOrigMatState(m);
          if (m._isGlass) {
            var gt = makeTintedGlass(m._tint || { x: 0.08, y: 0.09, z: 0.10, w: 0.35 });
            m._glassLivTex = gt;
            m.map = gt;
            m.opacity = 1;
            m.transparent = true;
            m.depthWrite = false;
            m.polygonOffset = true;
            m.polygonOffsetFactor = -1;
            m.polygonOffsetUnits = -1;
          } else {
            m.map = tex;
          }
          if (m.color) m.color.set(0xffffff);
          m.needsUpdate = true;
          return;
        }
        var mn = m.name || "", n = (o.name || "") + " " + mn;
        if (/^glass[_\s-]?livery/i.test(mn)) {
          if (!includeGlass) return;
          saveOrigMatState(m);
          var gt2 = makeTintedGlass(m._tint || { x: 0.08, y: 0.09, z: 0.10, w: 0.35 });
          m._glassLivTex = gt2;
          m.map = gt2; m.opacity = 1; m.transparent = true; m.depthWrite = false; m.needsUpdate = true;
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
        showMsg("Memuat engine 3D...");
        ensureRenderer().then(function () {
          if (id !== runId) return;
          if (curM && curM.key === key) return;
          return fetchBuf(MODELS[key], null, function (loaded, total) {
            if (id === runId) showMsg(formatProgressMsg("Mengunduh model 3D...", loaded, total));
          }).then(function (b) {
            if (id !== runId) return;
            showMsg("Memproses model 3D...");
            return new T.GLTFLoader().parseAsync(b, "");
          }).then(function (g) {
            if (!g || id !== runId) return;
            if (curM) { scene.remove(curM.root); disposeObject3D(curM.root); }
            g.scene.traverse(function (o) { if (o.isMesh) sanitizeGeometry(o.geometry); });
            scene.add(g.scene); curM = { key: key, root: g.scene };
            var bnd = prepareModelBounds(T.THREE, g.scene);
            var r = bnd.radius || 1;
            camera.position.set(r * 1.1, r * 0.55, r * 1.25); controls.target.set(0, bnd.size.y * 0.4, 0); controls.update();
            sun.position.set(r * 1.4, r * 2.5, r * 1.1);
          });
        }).then(function () {
          if (id !== runId || !curM) return;
          showMsg("Memasang livery...");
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
      if (modelRoot) { scene.remove(modelRoot); disposeObject3D(modelRoot, livTex); }
      modelRoot = root; scene.add(root);
      var bnd = prepareModelBounds(T.THREE, root);
      var r = bnd.radius || 1;
      var c2 = bnd.center;
      camera.near = Math.max(r / 1000, 0.01); camera.far = Math.max(r * 200, 1000); camera.updateProjectionMatrix();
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
        return fetchBuf(d.modelUrl, null, function (loaded, total) {
          showMsg(formatProgressMsg("Mengunduh model...", loaded, total));
        }).then(function (buf) {
          showMsg("Memproses model 3D...");
          return new Promise(function (resolve) { setTimeout(resolve, 20); }).then(function () {
            var u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
            var isGlb = String.fromCharCode(u[0], u[1], u[2], u[3]) === "glTF";
            isBussid = !isGlb;
            if (isGlb) {
              return new T.GLTFLoader().parseAsync(buf, "").then(function (g) {
                g.scene.traverse(function (o) { if (o.isMesh) sanitizeGeometry(o.geometry); });
                fitAndPlace(g.scene);
              });
            }
            return buildBussidGroupAsync(T.THREE, renderer, buf).then(function (grp) {
              fitAndPlace(grp);
            });
          });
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
  //    + Download Progress % + 360° HDRI Panorama & PBR Gear Menu
  // =========================================================
  var HDRI_PRESETS = {
    parkiran: { label: "Parkiran Taman", slug: "park_parking", fogHex: 0xcbd8e4, baseRot: 145 },
    sawah:    { label: "Jalan & Sawah",  slug: "rural_asphalt_road", fogHex: 0xcfdce8, baseRot: 12 },
    gunung:   { label: "Gunung & Awan",  slug: "alps_field", fogHex: 0xc7d8ea, baseRot: 195 },
    hutan:    { label: "Hutan Rindang",  slug: "forest_slope", fogHex: 0xbac7b8, baseRot: 40 },
    padang:   { label: "Padang Rumput",  slug: "meadow_2", fogHex: 0xd1dfec, baseRot: 90 }
  };

  function initSrModViewer() {
    var mount = document.getElementById("srMasterApp");
    var data = window.MOD_VIEW_DATA;
    if (!mount || !data || !Array.isArray(data.mods) || !data.mods.length) return;

    var mods = data.mods;
    var isLiveryMode = data.mode === "livery";
    var autoLoad3d = isLiveryMode || data.autoLoad3d === true;
    function modHas3d(m) { return !!(m && m.modelUrl && String(m.modelUrl).trim()); }
    var hasModEntry = !isLiveryMode || mods.some(function (m) {
      var hasModDl = !!(m && m.downloadUrl && String(m.downloadUrl).trim());
      var hasLivExtra = Array.isArray(m && m.liveries) && m.liveries.some(function (lv) {
        return Array.isArray(lv && lv.extraLinks) && lv.extraLinks.length > 0;
      });
      return !modHas3d(m) || hasModDl || hasLivExtra || /\bmod\b|rombak/i.test((m && m.name) || "");
    });
    var busNavMode = data.busNavStyle || ((mods.length <= 6 && !hasModEntry) ? "grid" : "scroll");
    var modIdx = 0;
    var livIdx = 0;
    var mode3d = modHas3d(mods[0]) ? (data.default3d !== false) : false;
    var useLivery = isLiveryMode;
    var hideModeBtn = false;
    var customLiv = null;
    var customFileUrl = "";
    var lastCustomSrc = "";

    var panoEnabled = data.defaultPano !== false;
    var gearOpen = false;
    var isLoading3d = false;
    var activeAngle = "front";
    var currentSceneKey = "parkiran";

    if (!document.getElementById("srLivExtraCss")) {
      var st = document.createElement("style");
      st.id = "srLivExtraCss";
      st.textContent =
        ".sr-card{position:relative;}" +
        ".sr-card .sts-mobile-slider img{margin:0 !important;border-radius:0 !important;}" +
        ".sr-card .sr-bus-bar{margin-bottom:10px;}" +
        ".sr-card .sr-bus-head{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;padding:0 2px;}" +
        ".sr-card .sr-bus-lbl{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#94a3b8;}" +
        ".sr-card .sr-bus-hint{font-size:10.5px;font-weight:600;color:#38bdf8;opacity:.9;}" +
        ".sr-card .sr-bus-hint.muted{color:#64748b;opacity:1;}" +
        ".sr-card .sr-bus-hint.hide{display:none;}" +
        ".sr-card .sr-bus-list.is-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;}" +
        "@media (min-width:440px){.sr-card .sr-bus-list.is-grid:not(.cols-2){grid-template-columns:repeat(3,minmax(0,1fr));}}" +
        ".sr-card .sr-bus-scroll-wrap{position:relative;}" +
        ".sr-card .sr-bus-scroll-wrap.has-more-right::after{content:\"\";position:absolute;top:0;right:0;bottom:0;width:28px;pointer-events:none;background:linear-gradient(to right,rgba(18,18,18,0),#121212 92%);}" +
        ".sr-card .sr-bus-list.is-scroll{display:flex;flex-wrap:nowrap;gap:6px;overflow-x:auto;scroll-behavior:smooth;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding:1px 2px 3px;}" +
        ".sr-card .sr-bus-list.is-scroll::-webkit-scrollbar{display:none;}" +
        ".sr-card .sr-bus-chip{min-height:33px;padding:6px 10px;border-radius:8px;border:1px solid #334155;background:#1e293b;color:#cbd5e1;font-size:12px;font-weight:600;cursor:pointer;display:inline-flex;align-items:center;justify-content:space-between;gap:6px;transition:background .15s,border-color .15s,color .15s,box-shadow .15s;min-width:0;}" +
        ".sr-card .sr-bus-list.is-scroll .sr-bus-chip{flex:0 0 auto;white-space:nowrap;}" +
        ".sr-card .sr-bus-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left;}" +
        ".sr-card .sr-bus-cnt{flex-shrink:0;padding:1px 6px;border-radius:999px;background:rgba(15,23,42,.65);color:#94a3b8;font-size:10.5px;font-weight:700;line-height:1.35;}" +
        ".sr-card .sr-bus-chip:hover{border-color:#475569;color:#f8fafc;}" +
        ".sr-card .sr-bus-chip.active{background:linear-gradient(135deg,#0284c7,#0369a1);border-color:#38bdf8;color:#fff;box-shadow:0 2px 8px rgba(2,132,199,.32);}" +
        ".sr-card .sr-bus-chip.active .sr-bus-cnt{background:rgba(255,255,255,.22);color:#fff;}" +
        ".sr-card .sts3d-ctrl{left:10px !important;right:auto !important;z-index:26;}" +
        ".sr-card .sr-poster-3d{position:absolute;inset:0;width:100%;height:100%;max-width:none !important;margin:0 !important;padding:0 !important;border-radius:0 !important;object-fit:cover;object-position:center;display:none;z-index:4;background:#111822;user-select:none;-webkit-user-drag:none;}" +
        ".sr-card .sr-poster-3d.show{display:block;}" +
        ".sr-card .sts3d-stage{z-index:5;opacity:0;transition:opacity .35s ease;}" +
        ".sr-card .sts3d-stage.show{opacity:1;}" +
        ".sr-card .sts3d-msg{z-index:28 !important;pointer-events:auto;}" +
        ".sr-card .sts3d-msg.hide{display:none !important;pointer-events:none;}" +
        ".sr-card .sts3d-msg-rl{pointer-events:auto;cursor:pointer;}" +
        ".sr-card .sts3d-hint{left:50%;transform:translateX(-50%);bottom:10px;max-width:calc(100% - 170px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}" +
        ".sr-card .sr-fs-btn{position:absolute;bottom:10px;left:10px;z-index:26;width:28px;height:28px;padding:0;border-radius:6px;border:1px solid rgba(148,163,184,.4);background:rgba(15,23,42,.82);backdrop-filter:blur(6px);color:#f1f5f9;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:border-color .15s,background .15s;}" +
        ".sr-card .sr-fs-btn:hover,.sr-card .sr-fs-btn.active{border-color:#38bdf8;background:rgba(12,74,110,.92);color:#fff;}" +
        ".sr-card .sr-load3d-btn{position:absolute;bottom:10px;right:10px;z-index:26;height:28px;padding:0 9px;border-radius:6px;border:1px solid rgba(56,189,248,.65);background:rgba(3,105,161,.9);backdrop-filter:blur(6px);color:#f0f9ff;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;gap:5px;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.35);transition:background .15s,border-color .15s;}" +
        ".sr-card .sr-load3d-btn:hover{background:#0284c7;border-color:#7dd3fc;}" +
        ".sr-card .sr-load3d-btn.hide{display:none !important;}" +
        ".sr-card .sts-slider-wrapper.sr-hide-ui .sts3d-ctrl,.sr-card .sts-slider-wrapper.sr-hide-ui .sr-gear-btn,.sr-card .sts-slider-wrapper.sr-hide-ui .sr-fs-btn,.sr-card .sts-slider-wrapper.sr-hide-ui .sr-load3d-btn,.sr-card .sts-slider-wrapper.sr-hide-ui .sts-nav-btn,.sr-card .sts-slider-wrapper.sr-hide-ui .sts3d-hint,.sr-card .sts-slider-wrapper.sr-hide-ui .sr-hdri-badge{display:none !important;}" +
        ".sr-card .sr-liv-opts{display:grid;grid-template-columns:1fr 1fr;gap:6px;width:100%;margin-top:8px;}" +
        ".sr-card .sr-liv-opts.single{grid-template-columns:1fr;}" +
        ".sr-card .sr-chk-btn{display:flex;align-items:center;justify-content:center;gap:6px;padding:7px 8px;border-radius:6px;background:#1e293b;border:1px solid #334155;color:#e2e8f0;font-size:12px;font-weight:600;cursor:pointer;user-select:none;}" +
        ".sr-card .sr-chk-btn input{margin:0;width:14px;height:14px;accent-color:#0284c7;cursor:pointer;}" +
        ".sr-card .sr-try-bar{display:grid;grid-template-columns:1fr 1fr 1fr;width:100%;margin-top:8px;border-radius:6px;overflow:hidden;border:1px solid #8b5cf6;background:#1e1b4b;}" +
        ".sr-card .sr-try-url{width:100%;height:36px;padding:0 8px;background:#1e1b4b;color:#fff;border:0;border-right:1px solid rgba(255,255,255,.2);font-size:11.5px;min-width:0;outline:none;}" +
        ".sr-card .sr-try-url::placeholder{color:#c4b5fd;opacity:.85;}" +
        ".sr-card .sr-try-file{height:36px;padding:0 8px;background:#2e1065;color:#ede9fe;border-right:1px solid rgba(255,255,255,.2);font-size:11.5px;font-weight:600;display:flex;align-items:center;justify-content:center;cursor:pointer;min-width:0;margin:0;}" +
        ".sr-card .sr-try-file span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;}" +
        ".sr-card .sr-try-go{height:36px;padding:0 8px;background:#7c3aed;color:#fff;border:0;font-size:12px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;text-align:center;}" +
        ".sr-card .sr-try-go:hover{background:#6d28d9;}" +
        ".sr-card .sr-pano-bar{width:100%;margin-top:8px;}" +
        ".sr-card .sr-pano-toggle{width:100%;min-height:38px;padding:8px 12px;border-radius:6px;border:1px solid #0284c7;background:linear-gradient(135deg,#0f172a,#0c4a6e);color:#f0f9ff;font-size:12.5px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;gap:8px;transition:background .15s,border-color .15s,box-shadow .15s;}" +
        ".sr-card .sr-pano-toggle:hover{background:linear-gradient(135deg,#1e293b,#0369a1);border-color:#38bdf8;}" +
        ".sr-card .sr-pano-toggle.active{background:linear-gradient(135deg,#064e3b,#047857);border-color:#34d399;color:#ecfdf5;box-shadow:0 0 0 1px rgba(52,211,153,.25);}" +
        ".sr-card .sr-prog-wrap{width:180px;max-width:75%;height:6px;background:rgba(255,255,255,.2);border-radius:99px;overflow:hidden;margin:6px auto 0;}" +
        ".sr-card .sr-prog-bar{width:0%;height:100%;background:#38bdf8;border-radius:99px;transition:width .12s linear;}" +
        ".sr-card .sr-gear-btn{position:absolute;top:10px;right:10px;z-index:26;width:34px;height:34px;padding:0;border-radius:8px;border:1px solid rgba(148,163,184,.35);background:rgba(15,23,42,.82);backdrop-filter:blur(6px);color:#f1f5f9;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;transition:border-color .15s,background .15s,transform .15s;}" +
        ".sr-card .sr-gear-btn:hover,.sr-card .sr-gear-btn.active{border-color:#38bdf8;background:rgba(12,74,110,.92);color:#fff;}" +
        ".sr-card .sr-hdri-badge{position:absolute;top:48px;left:10px;z-index:24;padding:4px 10px;border-radius:999px;background:rgba(12,18,28,.82);backdrop-filter:blur(6px);border:1px solid rgba(148,163,184,.3);font-size:11px;color:#e2e8f0;pointer-events:none;display:flex;align-items:center;gap:6px;max-width:calc(100% - 20px);}" +
        ".sr-card .sr-hdri-badge.hide{display:none !important;}" +
        ".sr-card .sr-hdri-dot{width:7px;height:7px;border-radius:50%;background:#38bdf8;box-shadow:0 0 8px #38bdf8;flex-shrink:0;}" +
        ".sr-card .sr-gear-panel{position:absolute;top:48px;right:10px;z-index:35;width:min(320px,calc(100% - 20px));max-height:min(440px,72vh);overflow-y:auto;background:rgba(15,23,42,.96);backdrop-filter:blur(10px);border:1px solid #334155;border-radius:12px;padding:11px 12px;color:#e2e8f0;box-shadow:0 14px 34px rgba(0,0,0,.55);display:none;font-size:12px;line-height:1.4;}" +
        ".sr-card .sr-gear-panel.open{display:block;}" +
        ".sr-card .sr-gp-head{display:flex;align-items:center;justify-content:space-between;padding-bottom:8px;margin-bottom:8px;border-bottom:1px solid #263244;font-weight:700;font-size:12.5px;color:#f8fafc;}" +
        ".sr-card .sr-gp-close{background:transparent;border:0;color:#94a3b8;font-size:18px;line-height:1;cursor:pointer;padding:0 4px;}" +
        ".sr-card .sr-gp-close:hover{color:#fff;}" +
        ".sr-card .sr-gp-sec{padding:8px 0;border-bottom:1px solid #1e293b;display:grid;gap:7px;}" +
        ".sr-card .sr-gp-sec:last-child{border-bottom:0;padding-bottom:2px;}" +
        ".sr-card .sr-gp-title{font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:#38bdf8;}" +
        ".sr-card .sr-scene-grid{display:grid;grid-template-columns:1fr 1fr;gap:5px;}" +
        ".sr-card .sr-sbtn{min-height:30px;padding:4px 8px;border-radius:7px;border:1px solid #334155;background:#1e293b;color:#e2e8f0;font-size:11.5px;font-weight:600;cursor:pointer;text-align:left;}" +
        ".sr-card .sr-sbtn:hover{border-color:#38bdf8;}" +
        ".sr-card .sr-sbtn.active{background:#0c4a6e;border-color:#38bdf8;color:#fff;}" +
        ".sr-card .sr-sbtn.span2{grid-column:span 2;}" +
        ".sr-card .sr-up-pano{display:flex;align-items:center;justify-content:center;min-height:31px;padding:5px 8px;border-radius:7px;border:1px dashed #475569;background:#0f172a;color:#cbd5e1;font-size:11.5px;font-weight:600;cursor:pointer;text-align:center;margin:0;}" +
        ".sr-card .sr-up-pano:hover{border-color:#38bdf8;color:#fff;}" +
        ".sr-card .sr-angle-row{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;}" +
        ".sr-card .sr-abtn{min-height:29px;padding:4px 2px;border-radius:6px;border:1px solid #334155;background:#1e293b;color:#e2e8f0;font-size:11px;font-weight:600;cursor:pointer;display:flex;align-items:center;justify-content:center;}" +
        ".sr-card .sr-abtn:hover,.sr-card .sr-abtn.active{background:#0c4a6e;border-color:#38bdf8;color:#fff;}" +
        ".sr-card .sr-row{display:grid;grid-template-columns:104px minmax(0,1fr);gap:7px;align-items:center;font-size:11.5px;color:#cbd5e1;}" +
        ".sr-card .sr-row select{width:100%;min-height:28px;padding:2px 6px;border-radius:6px;border:1px solid #334155;background:#0b111a;color:#f1f5f9;font-size:11.5px;}" +
        ".sr-card .sr-row input[type=range]{width:100%;margin:0;accent-color:#0ea5e9;cursor:pointer;}" +
        ".sr-card .sr-chk-grid{display:grid;grid-template-columns:1fr 1fr;gap:5px 8px;}" +
        ".sr-card .sr-gchk{display:flex;align-items:center;gap:5px;font-size:11.5px;color:#e2e8f0;cursor:pointer;user-select:none;margin:0;}" +
        ".sr-card .sr-gchk input{width:13px;height:13px;margin:0;accent-color:#0ea5e9;cursor:pointer;}" +
        "body.sr-fullsize-lock{overflow:hidden !important;}" +
        ".sr-card.is-fullsize,.sr-card:fullscreen{position:fixed !important;inset:0 !important;z-index:99999 !important;width:100vw !important;height:100vh !important;max-width:none !important;margin:0 !important;padding:0 !important;border-radius:0 !important;border:0 !important;background:#0b0f15 !important;display:flex !important;flex-direction:column !important;}" +
        ".sr-card.is-fullsize [data-el='preview'],.sr-card:fullscreen [data-el='preview']{flex:1 1 auto !important;width:100% !important;height:100% !important;max-height:none !important;aspect-ratio:auto !important;border-radius:0 !important;margin:0 !important;}" +
        ".sr-card.is-fullsize > :not([data-el='preview']):not([data-el='gearPanel']),.sr-card:fullscreen > :not([data-el='preview']):not([data-el='gearPanel']){display:none !important;}";
      document.head.appendChild(st);
    }

    mount.className = "sr-card";
    mount.innerHTML =
      (mods.length > 1
        ? '<div class="sr-bus-bar" data-el="busBar">' +
            '<div class="sr-bus-head">' +
              '<span class="sr-bus-lbl">' + (isLiveryMode ? 'Pilih Tipe Bus' : 'Pilih Varian Mod') + '</span>' +
              '<span class="sr-bus-hint' + (busNavMode === "grid" ? ' muted' : ' hide') + '" data-el="busHint"></span>' +
            '</div>' +
            '<div class="sr-bus-scroll-wrap" data-el="busWrap">' +
              '<div class="sr-bus-list ' + (busNavMode === "grid" ? ('is-grid' + ((mods.length === 2 || mods.length === 4) ? ' cols-2' : '')) : 'is-scroll') + '" data-el="busList"></div>' +
            '</div>' +
          '</div>'
        : '') +
      '<div class="sts-slider-wrapper" data-el="preview">' +
        '<div class="sts-mobile-slider" data-el="slider"><img data-el="img2d" alt="Livery" fetchpriority="high"/></div>' +
        '<img class="sr-poster-3d" data-el="posterImg" alt="Preview 3D Mod" fetchpriority="high"/>' +
        '<div class="sts3d-ctrl"><button type="button" class="sts3d-btn" data-el="modeBtn" style="display:none;">2D Livery View</button></div>' +
        '<button type="button" class="sr-gear-btn" data-el="gearBtn" title="Pengaturan 3D &amp; Panorama" aria-label="Pengaturan 3D &amp; Panorama">' +
          '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
            '<circle cx="12" cy="12" r="3"></circle>' +
            '<path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"></path>' +
          '</svg>' +
        '</button>' +
        '<button type="button" class="sr-fs-btn" data-el="fsCornerBtn" title="Fullsize (Landscape)" aria-label="Fullsize">' +
          '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2"/></svg>' +
        '</button>' +
        '<button type="button" class="sr-load3d-btn" data-el="load3dBtn">' +
          '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2L2 7l10 5 10-5-10-5z"/><path d="M2 17l10 5 10-5"/><path d="M2 12l10 5 10-5"/></svg>' +
          '<span>Load 3D Aset</span>' +
        '</button>' +
        '<div class="sr-hdri-badge hide" data-el="hdriBadge"><span class="sr-hdri-dot"></span><span data-el="hdriBadgeTxt"></span></div>' +
        '<div class="sts3d-stage" data-el="stage">' +
          '<canvas class="sts3d-canvas" data-el="canvas" tabindex="0"></canvas>' +
          '<div class="sts3d-hint" data-el="hint">Geser: putar | Cubit/scroll: zoom</div>' +
        '</div>' +
        '<div class="sts3d-msg hide" data-el="msg">' +
          '<span data-el="msgTxt"></span>' +
          '<div class="sr-prog-wrap" data-el="progWrap" style="display:none;"><div class="sr-prog-bar" data-el="progBar"></div></div>' +
          '<button type="button" class="sts3d-msg-rl" data-el="msgRl">Reload 3D</button>' +
        '</div>' +
      '</div>' +
      '<div class="sr-gear-panel" data-el="gearPanel">' +
        '<div class="sr-gp-head"><span>Pengaturan 3D &amp; Panorama</span><button type="button" class="sr-gp-close" data-el="gpClose" aria-label="Tutup">&times;</button></div>' +
        '<div class="sr-gp-sec">' +
          '<div class="sr-gp-title">Kamera &amp; Posisi</div>' +
          '<div class="sr-angle-row">' +
            '<button type="button" class="sr-abtn active" data-angle="front">Depan</button>' +
            '<button type="button" class="sr-abtn" data-angle="back">Belakang</button>' +
            '<button type="button" class="sr-abtn" data-angle="right">Kanan</button>' +
            '<button type="button" class="sr-abtn" data-angle="left">Kiri</button>' +
            '<button type="button" class="sr-abtn" data-el="fullsizeBtn" title="Layar Penuh" aria-label="Layar Penuh">' +
              '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="2"/></svg>' +
            '</button>' +
          '</div>' +
          '<div class="sr-row"><span>Gaya Sudut</span><select data-el="shotStyle"><option value="showcase" selected>3/4 Sinematik</option><option value="ortho">Lurus</option></select></div>' +
          '<div class="sr-row"><span>Arah Depan</span><select data-el="frontOffset"><option value="0" selected>0&#176; (Default)</option><option value="90">90&#176;</option><option value="180">180&#176; (Balik)</option><option value="270">270&#176;</option></select></div>' +
          '<div class="sr-row"><span>Jarak Kamera</span><input type="range" data-el="camDist" min="0.65" max="1.9" step="0.04" value="1.06"/></div>' +
          '<div class="sr-row"><span>Tinggi Kamera</span><input type="range" data-el="camHeight" min="0.12" max="0.85" step="0.02" value="0.30"/></div>' +
          '<div class="sr-row"><span>Offset Roda (Y)</span><input type="range" data-el="groundOffset" min="-0.30" max="0.30" step="0.01" value="0.00"/></div>' +
        '</div>' +
        '<div class="sr-gp-sec">' +
          '<div class="sr-gp-title">Foto Panorama 360&#176; (HDRI)</div>' +
          '<div class="sr-scene-grid">' +
            '<button type="button" class="sr-sbtn active" data-scene="parkiran">Parkiran Taman</button>' +
            '<button type="button" class="sr-sbtn" data-scene="sawah">Jalan &amp; Sawah</button>' +
            '<button type="button" class="sr-sbtn" data-scene="gunung">Gunung &amp; Awan</button>' +
            '<button type="button" class="sr-sbtn" data-scene="hutan">Hutan Rindang</button>' +
            '<button type="button" class="sr-sbtn span2" data-scene="padang">Padang Rumput Pedesaan</button>' +
          '</div>' +
          '<label class="sr-up-pano"><input type="file" data-el="customPanoInput" accept=".hdr,image/jpeg,image/png,image/webp" style="display:none;"/>Upload HDRI (.hdr) / Panorama 360&#176;</label>' +
          '<div class="sr-row"><span>Kualitas HDRI</span><select data-el="hdriQuality"><option value="1k" selected>1K Ringan (~1.5 MB)</option><option value="2k">2K HD (~5 MB)</option><option value="4k">4K Ultra (~20 MB)</option></select></div>' +
          '<div class="sr-row"><span>Putar Panorama</span><input type="range" data-el="panoRot" min="0" max="360" step="1" value="145"/></div>' +
          '<div class="sr-row"><span>Skala Latar</span><input type="range" data-el="skyScale" min="0.6" max="2.2" step="0.05" value="1.0"/></div>' +
          '<div class="sr-row"><span>Exposure</span><input type="range" data-el="exposureVal" min="0.55" max="1.65" step="0.03" value="0.98"/></div>' +
        '</div>' +
        '<div class="sr-gp-sec">' +
          '<div class="sr-gp-title">Efek Visual &amp; Tekstur</div>' +
          '<div class="sr-row"><span>Wet Reflection</span><input type="range" data-el="reflStrength" min="0" max="0.45" step="0.01" value="0"/></div>' +
          '<div class="sr-row"><span>Emissive Bloom</span><input type="range" data-el="bloomStrength" min="0" max="0.6" step="0.02" value="0.12"/></div>' +
          '<div class="sr-row"><span>Distance Fog</span><input type="range" data-el="fogDensity" min="0" max="0.012" step="0.0005" value="0.001"/></div>' +
          '<div class="sr-row"><span>Asphalt Bump</span><input type="range" data-el="bumpScale" min="0" max="0.10" step="0.005" value="0.03"/></div>' +
          '<div class="sr-chk-grid">' +
            '<label class="sr-gchk"><input type="checkbox" data-el="chkShadow" checked="checked"/><span>Soft Shadow</span></label>' +
            '<label class="sr-gchk"><input type="checkbox" data-el="chkAO" checked="checked"/><span>Contact AO</span></label>' +
            '<label class="sr-gchk"><input type="checkbox" data-el="chkRim" checked="checked"/><span>Fresnel Rim</span></label>' +
            '<label class="sr-gchk"><input type="checkbox" data-el="chkSSS" checked="checked"/><span>SSS Sheen</span></label>' +
            '<label class="sr-gchk"><input type="checkbox" data-el="chkACES" checked="checked"/><span>ACES Filmic</span></label>' +
            '<label class="sr-gchk"><input type="checkbox" data-el="chkFlipV"/><span>Balik Tekstur V</span></label>' +
            '<label class="sr-gchk" style="grid-column:span 2;" title="Matikan jika memakai livery JPG agar kaca tetap bening"><input type="checkbox" data-el="chkLivGlass" checked="checked"/><span>Pasang Livery ke Kaca (PNG)</span></label>' +
          '</div>' +
        '</div>' +
      '</div>' +
      '<div class="sts-download-box" data-el="dlBox"></div>' +
      '<div class="sts-image-title" data-el="modTitle"></div>' +
      '<div class="sts-thumbnail-bar" data-el="thumbs"></div>' +
      '<div class="sts-image-title" data-el="livTitle"></div>' +
      '<div class="sts-download-box" data-el="livDlBox"></div>' +
      '<div class="sr-liv-opts" data-el="livOpts">' +
        '<label class="sr-chk-btn" data-el="lblUseLiv"><input type="checkbox" data-el="chkUseLiv" /><span>Pakai Livery</span></label>' +
        '<label class="sr-chk-btn"><input type="checkbox" data-el="chkHideBtn" /><span>Hide Button</span></label>' +
      '</div>' +
      '<div class="sr-try-bar" data-el="tryBar">' +
        '<input type="url" class="sr-try-url" data-el="tryUrl" placeholder="URL PNG/JPEG..." />' +
        '<label class="sr-try-file"><input type="file" data-el="tryFile" accept="image/png,image/jpeg,.png,.jpg,.jpeg" style="display:none;" /><span data-el="tryFileTxt">Upload PNG/JPG</span></label>' +
        '<button type="button" class="sr-try-go" data-el="tryGo">Coba Livery</button>' +
      '</div>' +
      '<div class="sr-pano-bar" data-el="panoBar">' +
        '<button type="button" class="sr-pano-toggle" data-el="panoToggle">' +
          '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>' +
          '<span data-el="panoToggleTxt">Aktifkan Panorama 360&#176;</span>' +
        '</button>' +
      '</div>';

    var q = function (k) { return mount.querySelector('[data-el="' + k + '"]'); };
    var preview = q("preview"), img2d = q("img2d"), posterImg = q("posterImg"), modeBtn = q("modeBtn");
    var busWrap = q("busWrap"), busList = q("busList"), busHint = q("busHint");
    var gearBtn = q("gearBtn"), gearPanel = q("gearPanel"), gpClose = q("gpClose");
    var fsCornerBtn = q("fsCornerBtn"), load3dBtn = q("load3dBtn");
    var hdriBadge = q("hdriBadge"), hdriBadgeTxt = q("hdriBadgeTxt");
    var stage = q("stage"), canvas = q("canvas"), msgEl = q("msg"), msgTxt = q("msgTxt"), msgRl = q("msgRl");
    var progWrap = q("progWrap"), progBar = q("progBar");
    var dlBox = q("dlBox"), livDlBox = q("livDlBox"), modTitleEl = q("modTitle"), livTitleEl = q("livTitle"), thumbsEl = q("thumbs");
    var livOptsEl = q("livOpts"), lblUseLiv = q("lblUseLiv"), chkUseLiv = q("chkUseLiv"), chkHideBtn = q("chkHideBtn");
    var tryBarEl = q("tryBar"), tryUrlIn = q("tryUrl"), tryFileIn = q("tryFile"), tryFileTxt = q("tryFileTxt"), tryGoBtn = q("tryGo");
    var panoBarEl = q("panoBar"), panoToggle = q("panoToggle"), panoToggleTxt = q("panoToggleTxt");

    // Gear settings controls
    var fullsizeBtn = q("fullsizeBtn");
    var shotStyleEl = q("shotStyle"), frontOffsetEl = q("frontOffset");
    var camDistEl = q("camDist"), camHeightEl = q("camHeight"), groundOffsetEl = q("groundOffset");
    var customPanoInput = q("customPanoInput"), hdriQualityEl = q("hdriQuality");
    var panoRotEl = q("panoRot"), skyScaleEl = q("skyScale"), exposureValEl = q("exposureVal");
    var reflStrengthEl = q("reflStrength"), bloomStrengthEl = q("bloomStrength"), fogDensityEl = q("fogDensity"), bumpScaleEl = q("bumpScale");
    var chkShadowEl = q("chkShadow"), chkAOEl = q("chkAO"), chkRimEl = q("chkRim");
    var chkSSSEl = q("chkSSS"), chkACESEl = q("chkACES"), chkFlipVEl = q("chkFlipV"), chkLivGlassEl = q("chkLivGlass");

    function curMod() { return mods[modIdx]; }
    function curLivs() { var m = curMod(); return Array.isArray(m.liveries) ? m.liveries : []; }
    function getModPoster(idx) {
      var m = mods[idx];
      if (m && m.poster && m.poster.trim()) return m.poster.trim();
      var bankImg = document.querySelector('#srPosterBank img[data-sr-poster="' + idx + '"]');
      if (!bankImg) {
        var bankList = document.querySelectorAll("#srPosterBank img");
        if (bankList && bankList[idx]) bankImg = bankList[idx];
      }
      if (bankImg && bankImg.getAttribute("src")) return bankImg.getAttribute("src").trim();
      return "";
    }

    function setBadge(txt) {
      if (!txt || hideModeBtn) {
        hdriBadge.classList.add("hide");
        return;
      }
      hdriBadgeTxt.textContent = txt;
      hdriBadge.classList.remove("hide");
    }

    function setProg(pct) {
      if (!progWrap || !progBar) return;
      if (typeof pct === "number" && !isNaN(pct)) {
        progWrap.style.display = "block";
        progBar.style.width = Math.max(0, Math.min(100, pct)) + "%";
      } else {
        progWrap.style.display = "none";
        progBar.style.width = "0%";
      }
    }
    function showMsg(t, isErr, pct) {
      msgTxt.textContent = t;
      msgEl.className = "sts3d-msg" + (isErr ? " err" : "");
      setProg(isErr ? null : pct);
    }
    function hideMsg() { msgEl.className = "sts3d-msg hide"; setProg(null); }

    function positionGearPanel() {
      if (!gearPanel || !preview) return;
      gearPanel.style.top = (preview.offsetTop + 48) + "px";
      var rightGap = Math.max(10, mount.clientWidth - (preview.offsetLeft + preview.clientWidth) + 10);
      gearPanel.style.right = rightGap + "px";
    }

    function setGearOpen(open) {
      gearOpen = !!open && !hideModeBtn;
      gearPanel.classList.toggle("open", gearOpen);
      gearBtn.classList.toggle("active", gearOpen);
      if (gearOpen) positionGearPanel();
    }

    function renderDl() {
      dlBox.innerHTML = "";
      livDlBox.innerHTML = "";
      var m = curMod(), livs = curLivs(), lv = livs[livIdx];

      var modLinkUrl = isLiveryMode
        ? ((m.downloadUrl && m.downloadUrl.trim()) ? m.downloadUrl.trim() : "")
        : ((m.downloadUrl && m.downloadUrl.trim()) ? m.downloadUrl.trim() : ((m.modelUrl && m.modelUrl.trim()) || ""));
      if (modLinkUrl) {
        var modGrp = document.createElement("div"); modGrp.className = "sts-download-btn-group grid-cols-1";
        var modA = document.createElement("a");
        modA.className = "sts-btn-main";
        modA.href = modLinkUrl; modA.rel = "nofollow noopener"; modA.target = "_blank";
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
      var pass = (lv && lv.password) || m.password || "";
      if (pass) {
        var pGrp = document.createElement("div");
        pGrp.className = "sts-password-group grid-cols-1";
        var bd = document.createElement("div");
        bd.className = "sts-password-badge";
        bd.innerHTML = '<span class="sts-copy-toast">Tersalin!</span><span>Password: <strong>' + escHtml(pass) + '</strong></span><span class="sub-text">Ketuk untuk menyalin</span>';
        bd.addEventListener("click", function () { copyText(String(pass), function () { flashCopyToast(bd); }); });
        pGrp.appendChild(bd);
        livDlBox.appendChild(pGrp);
      }
    }

    function updateBusScrollHint() {
      if (!busList || !busWrap || busNavMode !== "scroll") return;
      var overflow = busList.scrollWidth - busList.clientWidth > 4;
      var hasMoreRight = overflow && (busList.scrollLeft + busList.clientWidth < busList.scrollWidth - 6);
      busWrap.classList.toggle("has-more-right", hasMoreRight);
      if (busHint) {
        busHint.textContent = "Geser \u2192";
        busHint.classList.toggle("hide", !overflow);
      }
    }

    function updateBusNavState() {
      if (!busList) return;
      var chips = busList.querySelectorAll(".sr-bus-chip");
      chips.forEach(function (btn, i) {
        var active = i === modIdx;
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-pressed", active ? "true" : "false");
        if (active && busNavMode === "scroll") {
          busList.scrollTo({
            left: Math.max(0, btn.offsetLeft - busList.clientWidth / 2 + btn.clientWidth / 2),
            behavior: "smooth"
          });
        }
      });
      if (busNavMode === "scroll") requestAnimationFrame(updateBusScrollHint);
    }

    function renderBusNav() {
      if (!busList || mods.length <= 1) return;
      busList.innerHTML = "";
      mods.forEach(function (m, i) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "sr-bus-chip" + (i === modIdx ? " active" : "");
        btn.setAttribute("aria-pressed", i === modIdx ? "true" : "false");
        var fullName = String((m && m.name) || ("Bus " + (i + 1)));
        var chipTitle = (m && m.shortName && String(m.shortName).trim()) || fullName.replace(/\s+Mod\s+BUSSID$/i, "");
        btn.title = fullName;
        var livCount = Array.isArray(m && m.liveries) ? m.liveries.length : 0;
        var showCnt = (isLiveryMode && livCount > 0) || (!isLiveryMode && livCount > 1);
        btn.innerHTML = '<span class="sr-bus-name">' + escHtml(chipTitle) + '</span>' +
          (showCnt ? '<span class="sr-bus-cnt">' + livCount + '</span>' : '');
        btn.addEventListener("click", function () { selectMod(i); });
        busList.appendChild(btn);
      });
      if (busNavMode === "grid") {
        if (busHint) {
          busHint.textContent = mods.length + (isLiveryMode ? " Tipe" : " Varian");
          busHint.classList.remove("hide");
        }
      } else {
        busList.addEventListener("scroll", updateBusScrollHint, { passive: true });
        busList.addEventListener("wheel", function (e) {
          if (busList.scrollWidth > busList.clientWidth && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            busList.scrollLeft += e.deltaY;
            e.preventDefault();
          }
        }, { passive: false });
        if ("ResizeObserver" in window) new ResizeObserver(updateBusScrollHint).observe(busList);
        requestAnimationFrame(updateBusScrollHint);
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
          if (mode3d && modHas3d(curMod())) show3d();
        });
        thumbsEl.appendChild(th);
      });
    }

    function syncSize(bytes) {
      if (!bytes || isNaN(bytes)) return;
      var txt = formatBytes(bytes);
      document.querySelectorAll('[data-sync="size"]').forEach(function (el) { el.textContent = txt; });
    }

    // Ambil ukuran file lewat HTTP HEAD saja (tanpa download body file mod!)
    function prefetchSize(url) {
      if (!url) return;
      if (sizeByUrl[url]) { syncSize(sizeByUrl[url]); return; }
      fetch(url, { method: "HEAD", mode: "cors", credentials: "omit" })
        .then(function (r) {
          if (!r.ok) return;
          var len = parseInt(r.headers.get("content-length"), 10);
          if (len > 0) {
            sizeByUrl[url] = len;
            if (curMod() && curMod().modelUrl === url) syncSize(len);
          }
        })
        .catch(function () {});
    }

    function syncModCount() {
      var totalMods = mods.length;
      var modRow = document.querySelector('[data-sync-row="mod"]');
      if (modRow) modRow.style.display = totalMods > 0 ? "" : "none";
      document.querySelectorAll('[data-sync="modCount"]').forEach(function (el) {
        el.textContent = el.tagName === "TD" ? totalMods + " Mod" : String(totalMods);
      });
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
      var has3d = modHas3d(m);
      var posterSrc = has3d ? getModPoster(modIdx) : "";
      var hasPoster = !!posterSrc;
      var isLoadedThisMod = has3d && stageReady && curM && loadedUrl === m.modelUrl;
      var showStageNow = has3d && mode3d && isLoadedThisMod;
      var showPosterNow = has3d && mode3d && hasPoster;

      preview.classList.toggle("sts3d-ready", showStageNow);
      preview.classList.toggle("sr-hide-ui", has3d && hideModeBtn);
      stage.classList.toggle("show", showStageNow);

      if (posterImg) {
        if (hasPoster) {
          var pUrl = posterSrc.indexOf("data:") === 0 ? posterSrc : resizeBloggerImg(posterSrc, "s1600");
          if (posterImg.getAttribute("data-src") !== pUrl) {
            posterImg.setAttribute("data-src", pUrl);
            posterImg.src = pUrl;
          }
          posterImg.alt = m.name || "Preview 3D Mod";
        }
        posterImg.classList.toggle("show", showPosterNow);
      }

      if (load3dBtn) {
        var needLoadBtn = has3d && !autoLoad3d && !isLoadedThisMod && !isLoading3d;
        load3dBtn.classList.toggle("hide", !needLoadBtn);
      }

      modTitleEl.textContent = (mods.length > 1 ? "(" + (modIdx + 1) + "/" + mods.length + ") " : "") + (m.name || "");

      gearBtn.style.display = (!has3d || hideModeBtn) ? "none" : "inline-flex";
      if ((!has3d || hideModeBtn) && gearOpen) setGearOpen(false);
      if (!has3d || hideModeBtn) hdriBadge.classList.add("hide");

      if (livOptsEl) livOptsEl.style.display = has3d ? "" : "none";
      if (tryBarEl) tryBarEl.style.display = has3d ? "" : "none";
      if (panoBarEl) panoBarEl.style.display = has3d ? "" : "none";

      panoToggle.classList.toggle("active", panoEnabled);
      panoToggleTxt.textContent = panoEnabled ? "Panorama 360\u00b0 Aktif (Matikan)" : "Aktifkan Panorama 360\u00b0";

      if (!livs.length) {
        modeBtn.style.display = "none";
        livTitleEl.textContent = "";
        livTitleEl.style.display = "none";
        if (lblUseLiv) lblUseLiv.style.display = "none";
        if (livOptsEl) livOptsEl.classList.add("single");
      } else {
        modeBtn.style.display = (!has3d || hideModeBtn) ? "none" : "inline-flex";
        modeBtn.classList.toggle("on", mode3d);
        modeBtn.textContent = mode3d ? "2D Livery View" : "3D View";
        img2d.src = resizeBloggerImg(lv.img, "s1024");
        img2d.alt = lv.name || "Livery";
        livTitleEl.style.display = "";
        livTitleEl.textContent = "(" + (livIdx + 1) + "/" + livs.length + ") " + (lv.name || "");
        if (lblUseLiv) lblUseLiv.style.display = has3d ? "flex" : "none";
        if (livOptsEl) livOptsEl.classList.remove("single");
        thumbsEl.querySelectorAll("img").forEach(function (im, i) {
          im.classList.toggle("active", i === livIdx);
          if (i === livIdx) thumbsEl.scrollTo({ left: im.offsetLeft - thumbsEl.clientWidth / 2 + im.clientWidth / 2, behavior: "smooth" });
        });
      }
      updateBusNavState();
      syncLiveryCount();
      renderDl();
    }

    // --- 3D ENGINE + PANORAMA HDRI & 11-STAGE PBR PIPELINE ---
    var T = null, P = null, initP = null, panoInitP = null;
    var renderer, scene, camera, controls, hemi, sun, defaultEnvTex = null;
    var curM = null, loadedUrl = "", isBussid = true, livTex = null, runId = 0, sizeByUrl = {};
    var modelBox = null, modelCenter = null, modelRadius = 4.8, modelBaseY = 0;

    // Panorama objects (diinisialisasi lazy saat Panorama diaktifkan)
    var pmrem = null, composer = null, renderPass = null, bloomPass = null, outputPass = null;
    var rimLight = null, planarReflector = null, groundDetailMesh = null, groundDetailMat = null;
    var shadowPlane = null, aoPlane = null, aoCanvas = null, aoTexture = null;
    var rgbeLoader = null, hdriCache = new Map(), activeEnvTex = null, customEnvEntry = null, groundedSkybox = null;
    var sunBaseVec = null, envLoadToken = 0;

    function onViewportResize() {
      if (!renderer) return;
      var w = Math.max(1, stage.clientWidth || preview.clientWidth || 320);
      var h = Math.max(1, stage.clientHeight || preview.clientHeight || 240);
      renderer.setSize(w, h, false);
      if (composer) {
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(w, h);
      }
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      if (gearOpen) positionGearPanel();
    }

    function renderFrame() {
      if (!renderer || !scene || !camera) return;
      controls.update();
      if (panoEnabled && composer) composer.render();
      else renderer.render(scene, camera);
    }

    function ensureRenderer() {
      if (initP) return initP;
      initP = loadThreeModules().then(function (m) {
        T = m;
        renderer = new T.THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, /Android/i.test(navigator.userAgent) ? 1.5 : 2));
        renderer.outputColorSpace = T.THREE.SRGBColorSpace;
        renderer.toneMapping = T.THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = T.THREE.PCFSoftShadowMap;
        renderer.setClearColor(0x252a30, 1);

        scene = new T.THREE.Scene();
        defaultEnvTex = new T.THREE.PMREMGenerator(renderer).fromScene(new T.RoomEnvironment(), 0.04).texture;
        scene.environment = defaultEnvTex;

        // FOV 36 identik dengan SS Generator v4 agar transisi placeholder 16:9 -> 3D di kotak 1:1 mulus & identik
        camera = new T.THREE.PerspectiveCamera(36, 16 / 9, 0.04, 1500);
        hemi = new T.THREE.HemisphereLight(0xdfe8ff, 0x3a3f48, 0.8);
        scene.add(hemi);

        sun = new T.THREE.DirectionalLight(0xfff8eb, 2.2);
        sun.castShadow = false;
        sun.shadow.mapSize.set(2048, 2048);
        sun.shadow.bias = -0.0003;
        sun.shadow.normalBias = 0.02;
        scene.add(sun, sun.target);

        modelCenter = new T.THREE.Vector3(0, 0.8, 0);
        sunBaseVec = new T.THREE.Vector3(0.55, 0.72, 0.42).normalize();

        controls = new T.OrbitControls(camera, canvas);
        controls.enableDamping = true;
        controls.dampingFactor = 0.08;
        if ("ResizeObserver" in window) new ResizeObserver(onViewportResize).observe(stage);
      }).catch(function (e) { initP = null; throw e; });
      return initP;
    }

    function createMicroAsphaltMaps(THREE) {
      var S = 512;
      var colC = document.createElement("canvas"); colC.width = colC.height = S;
      var bmpC = document.createElement("canvas"); bmpC.width = bmpC.height = S;
      var rghC = document.createElement("canvas"); rghC.width = rghC.height = S;
      var cg = colC.getContext("2d"), bg = bmpC.getContext("2d"), rg = rghC.getContext("2d");
      var colImg = cg.createImageData(S, S), bmpImg = bg.createImageData(S, S), rghImg = rg.createImageData(S, S);
      var cd = colImg.data, bd = bmpImg.data, rd = rghImg.data;
      for (var y = 0; y < S; y++) {
        for (var x = 0; x < S; x++) {
          var idx = (y * S + x) * 4;
          var macro = fbm2D((x % 256) * 0.04, (y % 256) * 0.04, 3, 211);
          var grain = hash2(x & 255, y & 255, 733);
          var damp = fbm2D((x % 256) * 0.025, (y % 256) * 0.025, 3, 509);
          var base = 98 + (macro - 0.5) * 34 + (grain - 0.5) * 42;
          cd[idx] = clamp8(base); cd[idx + 1] = clamp8(base + 1); cd[idx + 2] = clamp8(base + 3); cd[idx + 3] = 255;
          var hVal = clamp8(128 + (grain - 0.5) * 130 + (macro - 0.5) * 55);
          bd[idx] = bd[idx + 1] = bd[idx + 2] = hVal; bd[idx + 3] = 255;
          var rVal = damp > 0.56 ? clamp8(88 + grain * 45) : clamp8(185 + grain * 55);
          rd[idx] = rd[idx + 1] = rd[idx + 2] = rVal; rd[idx + 3] = 255;
        }
      }
      cg.putImageData(colImg, 0, 0); bg.putImageData(bmpImg, 0, 0); rg.putImageData(rghImg, 0, 0);
      var aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      var setup = function (canvasEl, isSRGB) {
        var t = new THREE.CanvasTexture(canvasEl);
        if (isSRGB) t.colorSpace = THREE.SRGBColorSpace;
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.repeat.set(20, 20);
        t.anisotropy = aniso;
        return t;
      };
      return { map: setup(colC, true), bumpMap: setup(bmpC, false), roughnessMap: setup(rghC, false) };
    }

    function createSoftRadialAlpha(THREE) {
      var S = 256, c = document.createElement("canvas"); c.width = c.height = S;
      var g = c.getContext("2d");
      var grd = g.createRadialGradient(S / 2, S / 2, S * 0.05, S / 2, S / 2, S * 0.48);
      grd.addColorStop(0, "rgba(255,255,255,1)");
      grd.addColorStop(0.45, "rgba(255,255,255,0.65)");
      grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd; g.fillRect(0, 0, S, S);
      return new THREE.CanvasTexture(c);
    }

    function createCleanFallbackEquirect(THREE) {
      var W = 1024, H = 512, hor = Math.floor(H * 0.5);
      var c = document.createElement("canvas"); c.width = W; c.height = H;
      var g = c.getContext("2d");
      var sky = g.createLinearGradient(0, 0, 0, hor);
      sky.addColorStop(0, "#2a5f9e"); sky.addColorStop(0.65, "#7aaad8"); sky.addColorStop(1, "#d7e6f2");
      g.fillStyle = sky; g.fillRect(0, 0, W, hor + 2);
      var gnd = g.createLinearGradient(0, hor, 0, H);
      gnd.addColorStop(0, "#78828c"); gnd.addColorStop(0.18, "#555d66"); gnd.addColorStop(1, "#3b4148");
      g.fillStyle = gnd; g.fillRect(0, hor, W, H - hor);
      var t = new THREE.CanvasTexture(c);
      t.mapping = THREE.EquirectangularReflectionMapping;
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    }

    function estimateHDRISunDirection(THREE, tex) {
      var img = tex && tex.image;
      if (!img || !img.data || !img.width || !img.height) return new THREE.Vector3(0.55, 0.72, 0.42).normalize();
      var w = img.width, h = img.height, dt = img.data;
      var isHalf = tex.type === THREE.HalfFloatType;
      var maxY = Math.floor(h * 0.46);
      var bestLum = -1, bestX = Math.floor(w * 0.25), bestY = Math.floor(h * 0.22);
      var step = Math.max(2, Math.floor(w / 256));
      for (var y = 4; y < maxY; y += step) {
        var sinW = Math.sin((y / h) * Math.PI);
        for (var x = 0; x < w; x += step) {
          var idx = (y * w + x) * 4;
          var r = isHalf ? THREE.DataUtils.fromHalfFloat(dt[idx]) : dt[idx];
          var gg = isHalf ? THREE.DataUtils.fromHalfFloat(dt[idx + 1]) : dt[idx + 1];
          var b = isHalf ? THREE.DataUtils.fromHalfFloat(dt[idx + 2]) : dt[idx + 2];
          var lum = (r * 0.299 + gg * 0.587 + b * 0.114) * (0.5 + 0.5 * sinW);
          if (lum > bestLum) { bestLum = lum; bestX = x; bestY = y; }
        }
      }
      var u = bestX / w;
      var theta = Math.max(0.22, Math.min(Math.PI * 0.42, (bestY / h) * Math.PI));
      var phi = u * Math.PI * 2;
      return new THREE.Vector3(
        -Math.cos(phi) * Math.sin(theta),
         Math.cos(theta),
        -Math.sin(phi) * Math.sin(theta)
      ).normalize();
    }

    function bakeVehicleContactAO() {
      if (!aoCanvas || !aoPlane || !curM || !modelBox || !T) return;
      var THREE = T.THREE;
      var S = 512, g = aoCanvas.getContext("2d");
      g.clearRect(0, 0, S, S);
      var size = modelBox.getSize(new THREE.Vector3());
      var ctr = modelBox.getCenter(new THREE.Vector3());
      var padX = Math.max(0.8, size.x * 1.45), padZ = Math.max(0.8, size.z * 1.35);

      g.save();
      g.translate(S / 2, S / 2);
      g.scale(size.x / padX, size.z / padZ);
      var bodyGrd = g.createRadialGradient(0, 0, S * 0.06, 0, 0, S * 0.48);
      bodyGrd.addColorStop(0, "rgba(0,0,0,0.72)");
      bodyGrd.addColorStop(0.62, "rgba(0,0,0,0.38)");
      bodyGrd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = bodyGrd;
      g.beginPath(); g.arc(0, 0, S * 0.48, 0, Math.PI * 2); g.fill();
      g.restore();

      curM.traverse(function (o) {
        if (!o.isMesh || !isMeshShown(o)) return;
        var nm = ((o.parent && o.parent.name) || o.name || "");
        if (!/^(wheel|wfl|wfr|wrl|wrr|wml|wmr|roda|ban)/i.test(nm) && !(o.userData && o.userData.isWheel)) return;
        var wb = new THREE.Box3().setFromObject(o);
        if (wb.isEmpty()) return;
        var wc = wb.getCenter(new THREE.Vector3()), ws = wb.getSize(new THREE.Vector3());
        var ux = ((wc.x - ctr.x) / padX + 0.5) * S;
        var uz = ((wc.z - ctr.z) / padZ + 0.5) * S;
        var rx = Math.max(12, (ws.x / padX) * S * 0.85);
        var rz = Math.max(16, (ws.z / padZ) * S * 0.72);
        g.save();
        g.translate(ux, uz);
        g.scale(1, rz / rx);
        var wGrd = g.createRadialGradient(0, 0, rx * 0.1, 0, 0, rx);
        wGrd.addColorStop(0, "rgba(0,0,0,0.92)");
        wGrd.addColorStop(0.55, "rgba(0,0,0,0.45)");
        wGrd.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = wGrd;
        g.beginPath(); g.arc(0, 0, rx, 0, Math.PI * 2); g.fill();
        g.restore();
      });

      aoTexture.needsUpdate = true;
      aoPlane.position.set(ctr.x, 0.003, ctr.z);
      aoPlane.scale.set(padX, padZ, 1);
    }

    function ensurePanoRig() {
      if (panoInitP) return panoInitP;
      panoInitP = Promise.all([ensureRenderer(), loadThreePanoModules()]).then(function (res) {
        P = res[1];
        var THREE = T.THREE;
        pmrem = new THREE.PMREMGenerator(renderer);
        pmrem.compileEquirectangularShader();
        rgbeLoader = new P.RGBELoader();

        var w = Math.max(1, stage.clientWidth || 640), h = Math.max(1, stage.clientHeight || 360);
        composer = new P.EffectComposer(renderer);
        composer.setPixelRatio(renderer.getPixelRatio());
        composer.setSize(w, h);
        renderPass = new P.RenderPass(scene, camera);
        bloomPass = new P.UnrealBloomPass(new THREE.Vector2(w, h), 0.12, 0.32, 1.18);
        if (bloomPass.materialHighPass && bloomPass.materialHighPass.fragmentShader) {
          bloomPass.materialHighPass.fragmentShader = bloomPass.materialHighPass.fragmentShader.replace(
            "vec4 texel = texture2D( tDiffuse, vUv );",
            "vec4 texel = texture2D( tDiffuse, vUv );\n\tif ( !(texel.r >= 0.0) ) texel.r = 0.0;\n\tif ( !(texel.g >= 0.0) ) texel.g = 0.0;\n\tif ( !(texel.b >= 0.0) ) texel.b = 0.0;\n\ttexel.rgb = min( texel.rgb, vec3( 16.0 ) );"
          );
          bloomPass.materialHighPass.needsUpdate = true;
        }
        outputPass = new P.OutputPass();
        composer.addPass(renderPass);
        composer.addPass(bloomPass);
        composer.addPass(outputPass);

        rimLight = new THREE.DirectionalLight(0xc8e4ff, 0.95);
        rimLight.visible = false;
        scene.add(rimLight, rimLight.target);

        var SoftPuddleReflectorShader = {
          name: "SoftPuddleReflectorShader",
          uniforms: {
            color: { value: null },
            tDiffuse: { value: null },
            textureMatrix: { value: null },
            uOpacity: { value: 0 }
          },
          vertexShader:
            "uniform mat4 textureMatrix;\nvarying vec4 vUv;\nvarying vec2 vLocalUv;\nvoid main() {\n  vLocalUv = uv;\n  vUv = textureMatrix * vec4( position, 1.0 );\n  gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );\n}",
          fragmentShader:
            "uniform vec3 color;\nuniform sampler2D tDiffuse;\nuniform float uOpacity;\nvarying vec4 vUv;\nvarying vec2 vLocalUv;\nvoid main() {\n  vec4 base = texture2DProj( tDiffuse, vUv );\n  float dist = length( vLocalUv - vec2( 0.5 ) ) * 2.0;\n  float feather = smoothstep( 1.0, 0.22, dist );\n  vec3 reflCol = min( base.rgb * color, vec3( 1.6 ) );\n  gl_FragColor = vec4( reflCol, uOpacity * feather );\n}"
        };

        planarReflector = new P.Reflector(new THREE.PlaneGeometry(18, 18), {
          shader: SoftPuddleReflectorShader,
          clipBias: 0.003,
          textureWidth: 1024,
          textureHeight: 1024,
          color: 0xd0d8e0
        });
        planarReflector.rotation.x = -Math.PI / 2;
        planarReflector.position.y = 0.0006;
        planarReflector.renderOrder = -5;
        planarReflector.material.transparent = true;
        planarReflector.material.depthWrite = false;
        planarReflector.visible = false;
        scene.add(planarReflector);

        var microAsphalt = createMicroAsphaltMaps(THREE);
        groundDetailMat = new THREE.MeshStandardMaterial({
          map: microAsphalt.map,
          bumpMap: microAsphalt.bumpMap,
          bumpScale: 0.03,
          roughnessMap: microAsphalt.roughnessMap,
          roughness: 0.88,
          metalness: 0.04,
          alphaMap: createSoftRadialAlpha(THREE),
          transparent: true,
          depthWrite: false,
          opacity: 0.14,
          fog: false
        });
        groundDetailMesh = new THREE.Mesh(new THREE.PlaneGeometry(18, 18), groundDetailMat);
        groundDetailMesh.rotation.x = -Math.PI / 2;
        groundDetailMesh.position.y = 0.0012;
        groundDetailMesh.renderOrder = -4;
        groundDetailMesh.visible = false;
        scene.add(groundDetailMesh);

        var shadowMat = new THREE.ShadowMaterial({ opacity: 0.44, transparent: true, depthWrite: false, fog: false });
        shadowPlane = new THREE.Mesh(new THREE.PlaneGeometry(45, 45), shadowMat);
        shadowPlane.rotation.x = -Math.PI / 2;
        shadowPlane.position.y = 0.002;
        shadowPlane.renderOrder = -3;
        shadowPlane.receiveShadow = true;
        shadowPlane.visible = false;
        scene.add(shadowPlane);

        aoCanvas = document.createElement("canvas"); aoCanvas.width = aoCanvas.height = 512;
        aoTexture = new THREE.CanvasTexture(aoCanvas);
        aoPlane = new THREE.Mesh(
          new THREE.PlaneGeometry(1, 1),
          new THREE.MeshBasicMaterial({ map: aoTexture, transparent: true, depthWrite: false, opacity: 0.74, fog: false })
        );
        aoPlane.rotation.x = -Math.PI / 2;
        aoPlane.position.y = 0.003;
        aoPlane.renderOrder = -2;
        aoPlane.visible = false;
        scene.add(aoPlane);

        var origBefore = planarReflector.onBeforeRender;
        planarReflector.onBeforeRender = function (rArg, sArg, cArg) {
          var gVis = groundDetailMesh.visible, sVis = shadowPlane.visible, aVis = aoPlane.visible;
          groundDetailMesh.visible = false; shadowPlane.visible = false; aoPlane.visible = false;
          origBefore.call(this, rArg, sArg, cArg);
          groundDetailMesh.visible = gVis; shadowPlane.visible = sVis; aoPlane.visible = aVis;
        };
      }).catch(function (e) {
        panoInitP = null;
        throw e;
      });
      return panoInitP;
    }

    function syncPanoramaRotationAndSun() {
      if (!T || !sun) return;
      var THREE = T.THREE;
      var r = Math.max(4, modelRadius || 5);
      var target = curM && modelCenter ? modelCenter : new THREE.Vector3(0, 0.75, 0);

      if (!panoEnabled) {
        sun.position.set(target.x + r * 1.4, target.y + r * 2.5, target.z + r * 1.1);
        sun.target.position.copy(target);
        sun.target.updateMatrixWorld();
        return;
      }

      var rotRad = (+panoRotEl.value || 0) * Math.PI / 180;
      if (groundedSkybox) groundedSkybox.rotation.y = rotRad;
      if (scene.environmentRotation) scene.environmentRotation.y = rotRad;
      if (scene.backgroundRotation) scene.backgroundRotation.y = rotRad;

      var sunDir = sunBaseVec.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), rotRad);
      sunDir.y = Math.max(0.32, sunDir.y);
      sunDir.normalize();

      sun.position.copy(target).addScaledVector(sunDir, r * 3.2);
      sun.target.position.copy(target);
      sun.target.updateMatrixWorld();

      if (rimLight) {
        rimLight.position.set(target.x - sunDir.x * r * 2.4, target.y + r * 1.25, target.z - sunDir.z * r * 2.4);
        rimLight.target.position.copy(target);
        rimLight.target.updateMatrixWorld();
      }
    }

    function rebuildGroundedSkybox() {
      if (!P || !T || !activeEnvTex || !panoEnabled) return;
      var THREE = T.THREE;
      if (groundedSkybox) {
        scene.remove(groundedSkybox);
        groundedSkybox.geometry.dispose();
        groundedSkybox.material.dispose();
        groundedSkybox = null;
      }
      var scaleMul = +skyScaleEl.value || 1.0;
      var baseR = Math.max(4.0, Math.min(16, modelRadius || 4.8));
      var skyHeight = THREE.MathUtils.clamp(baseR * 0.84, 3.8, 12.0) * scaleMul;
      var skyRadius = Math.max(85, skyHeight * 18, baseR * 16);

      groundedSkybox = new P.GroundedSkybox(activeEnvTex, skyHeight, skyRadius, 128);
      groundedSkybox.position.y = skyHeight - 0.005;
      groundedSkybox.renderOrder = -10;
      groundedSkybox.material.fog = false;
      groundedSkybox.material.onBeforeCompile = function (shader) {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <map_fragment>",
          "#include <map_fragment>\ndiffuseColor.rgb = min(diffuseColor.rgb, vec3(3.2));"
        );
      };
      scene.add(groundedSkybox);
      syncPanoramaRotationAndSun();
    }

    function syncPanoGroundScale() {
      if (!planarReflector || !T) return;
      var r = Math.max(4, modelRadius || 4.8);
      var patchScale = Math.max(1, r / 4.8);
      groundDetailMesh.scale.setScalar(patchScale);
      planarReflector.scale.setScalar(patchScale);
      shadowPlane.scale.setScalar(Math.max(1, r / 5));

      var shBox = r * 1.45;
      sun.shadow.camera.left = -shBox;
      sun.shadow.camera.right = shBox;
      sun.shadow.camera.top = shBox;
      sun.shadow.camera.bottom = -shBox;
      sun.shadow.camera.near = 0.2;
      sun.shadow.camera.far = r * 9;
      sun.shadow.camera.updateProjectionMatrix();

      bakeVehicleContactAO();
    }

    function updatePipelineControls() {
      if (!T || !renderer || !scene) return;
      var THREE = T.THREE;

      var sssOn = chkSSSEl.checked;
      if (curM && curM.userData && curM.userData.allMaterials) {
        curM.userData.allMaterials.forEach(function (m) {
          if (m && m.isMeshPhysicalMaterial && m.userData.baseSheen !== undefined) {
            m.sheen = sssOn ? m.userData.baseSheen : 0;
          }
        });
      }

      if (!panoEnabled) {
        if (planarReflector) planarReflector.visible = false;
        if (groundDetailMesh) groundDetailMesh.visible = false;
        if (shadowPlane) shadowPlane.visible = false;
        if (aoPlane) aoPlane.visible = false;
        if (rimLight) rimLight.visible = false;
        if (groundedSkybox) groundedSkybox.visible = false;
        sun.castShadow = false;
        hemi.intensity = 0.8;
        scene.fog = null;
        scene.background = null;
        scene.environment = defaultEnvTex;
        if (scene.environmentRotation) scene.environmentRotation.y = 0;
        if (scene.backgroundRotation) scene.backgroundRotation.y = 0;
        controls.maxPolarAngle = Math.PI;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.0;
        syncPanoramaRotationAndSun();
        return;
      }

      hemi.intensity = 0.38;
      controls.maxPolarAngle = Math.PI * 0.488;
      if (groundedSkybox) groundedSkybox.visible = true;

      if (planarReflector) {
        var refl = +reflStrengthEl.value || 0;
        planarReflector.visible = refl > 0.005;
        planarReflector.material.uniforms.uOpacity.value = refl;
      }
      if (groundDetailMesh && groundDetailMat) {
        groundDetailMat.bumpScale = +bumpScaleEl.value || 0;
        var isAsphalt = (currentSceneKey === "parkiran" || currentSceneKey === "sawah" || currentSceneKey === "custom");
        groundDetailMesh.visible = isAsphalt && groundDetailMat.bumpScale > 0.001;
      }
      if (bloomPass) {
        bloomPass.strength = +bloomStrengthEl.value || 0;
        bloomPass.enabled = bloomPass.strength > 0.005;
      }

      var shOn = chkShadowEl.checked;
      sun.castShadow = shOn;
      if (shadowPlane) shadowPlane.visible = shOn;
      if (aoPlane) aoPlane.visible = !!curM && chkAOEl.checked;
      if (rimLight) rimLight.visible = chkRimEl.checked;

      renderer.toneMapping = chkACESEl.checked ? THREE.ACESFilmicToneMapping : (THREE.NeutralToneMapping || THREE.ACESFilmicToneMapping);
      renderer.toneMappingExposure = +exposureValEl.value || 0.98;

      var dens = (+fogDensityEl.value || 0) * Math.min(1, 5.5 / Math.max(4, modelRadius || 5.5));
      if (dens > 0.0001) {
        var preset = HDRI_PRESETS[currentSceneKey] || HDRI_PRESETS.parkiran;
        scene.fog = new THREE.FogExp2(preset.fogHex, dens);
      } else {
        scene.fog = null;
      }
      syncPanoramaRotationAndSun();
    }

    function loadEnvironmentPreset(sceneKey) {
      currentSceneKey = sceneKey || currentSceneKey;
      var token = ++envLoadToken;

      return ensurePanoRig().then(function () {
        if (!panoEnabled || token !== envLoadToken) return;
        var THREE = T.THREE;

        if (currentSceneKey === "custom" && customEnvEntry) {
          activeEnvTex = customEnvEntry.tex;
          scene.environment = customEnvEntry.pmremRT.texture;
          sunBaseVec.copy(customEnvEntry.sunVec);
          rebuildGroundedSkybox();
          syncPanoGroundScale();
          updatePipelineControls();
          setBadge("");
          return;
        }

        var preset = HDRI_PRESETS[currentSceneKey] || HDRI_PRESETS.parkiran;
        var quality = hdriQualityEl.value || "1k";
        var cacheKey = preset.slug + "_" + quality;

        if (hdriCache.has(cacheKey)) {
          var entry = hdriCache.get(cacheKey);
          activeEnvTex = entry.tex;
          scene.environment = entry.pmremRT.texture;
          sunBaseVec.copy(entry.sunVec);
          rebuildGroundedSkybox();
          syncPanoGroundScale();
          updatePipelineControls();
          setBadge("");
          return;
        }

        if (!activeEnvTex) {
          var fb = createCleanFallbackEquirect(THREE);
          activeEnvTex = fb;
          scene.environment = pmrem.fromEquirectangular(fb).texture;
          rebuildGroundedSkybox();
          syncPanoGroundScale();
          updatePipelineControls();
        }

        var url = "https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/" + quality + "/" + preset.slug + "_" + quality + ".hdr";
        setBadge("Memuat panorama 360\u00b0 " + preset.label + " (" + quality.toUpperCase() + ")...");

        return new Promise(function (resolve) {
          rgbeLoader.load(
            url,
            function (hdrTex) {
              hdrTex.mapping = THREE.EquirectangularReflectionMapping;
              var pmremRT = pmrem.fromEquirectangular(hdrTex);
              var sunVec = estimateHDRISunDirection(THREE, hdrTex);
              hdriCache.set(cacheKey, { tex: hdrTex, pmremRT: pmremRT, sunVec: sunVec });
              if (token === envLoadToken && panoEnabled) {
                activeEnvTex = hdrTex;
                scene.environment = pmremRT.texture;
                sunBaseVec.copy(sunVec);
                rebuildGroundedSkybox();
                syncPanoGroundScale();
                updatePipelineControls();
                setBadge("");
              }
              resolve();
            },
            function (xhr) {
              if (token !== envLoadToken || !panoEnabled) return;
              if (xhr && xhr.total > 0) {
                var pct = Math.min(99, Math.round((xhr.loaded / xhr.total) * 100));
                setBadge("Memuat panorama 360\u00b0 " + preset.label + "... " + pct + "%");
              }
            },
            function () {
              if (token === envLoadToken) {
                setBadge("Gagal memuat HDRI online (gunakan upload .hdr/foto sendiri)");
                setTimeout(function () { setBadge(""); }, 4000);
              }
              resolve();
            }
          );
        });
      });
    }

    function setPanoramaActive(on, sceneOverride) {
      panoEnabled = !!on;
      if (panoEnabled && !mode3d) mode3d = true;
      updateUI();

      if (!panoEnabled) {
        envLoadToken++;
        setBadge("");
        updatePipelineControls();
        return;
      }

      var targetScene = sceneOverride || currentSceneKey;
      var runPano = function () {
        loadEnvironmentPreset(targetScene).catch(function (err) {
          showMsg("Gagal memuat panorama: " + err.message, true);
        });
      };

      if (!curM || loadedUrl !== curMod().modelUrl || !stageReady) {
        show3d(false).then(runPano);
      } else {
        preview.classList.add("sts3d-ready");
        stage.classList.add("show");
        onViewportResize();
        renderer.setAnimationLoop(renderFrame);
        runPano();
      }
    }

    function applyCameraAngle(angleKey) {
      activeAngle = angleKey || activeAngle || "front";
      mount.querySelectorAll(".sr-abtn[data-angle]").forEach(function (b) {
        b.classList.toggle("active", b.getAttribute("data-angle") === activeAngle);
      });
      if (!curM || !camera || !controls || !modelCenter) return;
      var style = shotStyleEl ? shotStyleEl.value : "showcase";
      var offDeg = +(frontOffsetEl ? frontOffsetEl.value : 0) || 0;
      var baseMap = style === "showcase"
        ? { front: 34, back: 214, right: 112, left: -68 }
        : { front: 0, back: 180, right: 90, left: -90 };
      var baseDeg = baseMap[activeAngle] !== undefined ? baseMap[activeAngle] : 34;
      var az = (baseDeg + offDeg) * Math.PI / 180;
      var distFactor = +(camDistEl ? camDistEl.value : 1.06) || 1.06;
      var heightFactor = +(camHeightEl ? camHeightEl.value : 0.30) || 0.30;
      var dist = modelRadius * 1.38 * distFactor;
      camera.position.set(
        modelCenter.x + Math.sin(az) * dist,
        Math.max(0.45, modelCenter.y * 0.75 + modelRadius * heightFactor),
        modelCenter.z + Math.cos(az) * dist
      );
      controls.target.set(modelCenter.x, modelCenter.y * 0.85, modelCenter.z);
      var prevDamp = controls.enableDamping;
      controls.enableDamping = false;
      controls.update();
      controls.enableDamping = prevDamp;
    }

    function fitModel(root) {
      if (curM && curM !== root) {
        scene.remove(curM);
        disposeObject3D(curM, livTex);
      }
      curM = root;
      scene.add(root);

      var bnd = prepareModelBounds(T.THREE, root);
      modelBaseY = bnd.baseY;
      var gOff = +(groundOffsetEl ? groundOffsetEl.value : 0) || 0;
      root.position.y = modelBaseY + gOff;
      root.updateMatrixWorld(true);

      modelBox = visibleBox(T.THREE, root);
      modelCenter = modelBox.getCenter(new T.THREE.Vector3());
      modelRadius = bnd.radius || 4.8;

      camera.near = Math.max(modelRadius / 500, 0.04);
      camera.far = Math.max(modelRadius * 180, 1200);
      camera.updateProjectionMatrix();
      controls.minDistance = modelRadius * 0.28;
      controls.maxDistance = modelRadius * 14;

      applyCameraAngle(activeAngle);

      if (panoEnabled && P) {
        rebuildGroundedSkybox();
        syncPanoGroundScale();
      }
      updatePipelineControls();
    }

    function getLiveryOpts() {
      return {
        includeGlass: chkLivGlassEl ? chkLivGlassEl.checked : true,
        flipV: chkFlipVEl ? chkFlipVEl.checked : false
      };
    }

    function show3d(force) {
      var m = curMod(), lv = curLivs()[livIdx], id = ++runId;
      if (!m.modelUrl) { showMsg("URL model 3D belum diisi.", true); return Promise.resolve(); }
      if (force) loadedUrl = "";
      isLoading3d = true;
      updateUI();
      showMsg(force ? "Memuat ulang engine 3D..." : "Memuat engine 3D...");
      var panoWaitP = Promise.resolve();
      return ensureRenderer().then(function () {
        if (id !== runId) return;
        if (panoEnabled) {
          panoWaitP = loadEnvironmentPreset(currentSceneKey).catch(function () {});
        }
        if (curM && loadedUrl === m.modelUrl && !force) {
          if (sizeByUrl[m.modelUrl]) syncSize(sizeByUrl[m.modelUrl]);
          return;
        }
        return fetchBuf(m.modelUrl, { cache: "default", _retries: 1 }, function (loaded, total) {
          if (id !== runId) return;
          if (total > 0 && !sizeByUrl[m.modelUrl]) {
            sizeByUrl[m.modelUrl] = total;
            syncSize(total);
          }
          var pct = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : null;
          showMsg(formatProgressMsg("Mengunduh model...", loaded, total), false, pct);
        }).then(function (buf) {
          if (id !== runId) return;
          sizeByUrl[m.modelUrl] = buf.byteLength;
          syncSize(buf.byteLength);
          showMsg("Memproses model 3D...", false, 100);
          return new Promise(function (resolve) { setTimeout(resolve, 20); }).then(function () {
            if (id !== runId) return;
            var u = new Uint8Array(buf, 0, Math.min(4, buf.byteLength));
            var isGlb = String.fromCharCode(u[0], u[1], u[2], u[3]) === "glTF";
            isBussid = !isGlb;
            if (isGlb) {
              return new T.GLTFLoader().parseAsync(buf, "").then(function (g) {
                if (id !== runId) return;
                g.scene.traverse(function (o) {
                  if (o.isMesh) { sanitizeGeometry(o.geometry); o.castShadow = true; o.receiveShadow = true; }
                });
                fitModel(g.scene);
                loadedUrl = m.modelUrl;
              });
            }
            return buildBussidGroupAsync(T.THREE, renderer, buf, {
              flipV: chkFlipVEl && chkFlipVEl.checked,
              sssOn: !chkSSSEl || chkSSSEl.checked
            }).then(function (grp) {
              if (id !== runId) { disposeObject3D(grp); return; }
              fitModel(grp);
              loadedUrl = m.modelUrl;
            });
          });
        });
      }).then(function () {
        if (id !== runId || !curM) return;
        if (customLiv && customLiv.url) {
          showMsg("Memasang livery...");
          return fetchImageTexture(T.THREE, customLiv.url, !!customLiv.isBlob).then(function (tex) {
            if (id !== runId) return;
            applyLiveryToModel(T.THREE, curM, tex, isBussid, getLiveryOpts());
            if (livTex && livTex !== tex) livTex.dispose();
            livTex = tex;
          });
        }
        if (useLivery && lv && lv.img) {
          showMsg("Memasang livery...");
          return fetchImageTexture(T.THREE, lv.img, false).then(function (tex) {
            if (id !== runId) return;
            applyLiveryToModel(T.THREE, curM, tex, isBussid, getLiveryOpts());
            if (livTex && livTex !== tex) livTex.dispose();
            livTex = tex;
          });
        }
        restoreDefaultLivery(curM);
      }).then(function () {
        if (id !== runId) return;
        return panoWaitP;
      }).then(function () {
        if (id !== runId) return;
        if (panoEnabled && P && curM) {
          rebuildGroundedSkybox();
          syncPanoGroundScale();
        }
        updatePipelineControls();
        isLoading3d = false;
        stageReady = true;
        onViewportResize();
        renderFrame();
        renderer.setAnimationLoop(renderFrame);
        hideMsg();
        updateUI();
      }).catch(function (err) {
        if (id === runId) {
          isLoading3d = false;
          updateUI();
          showMsg("Gagal memuat 3D: " + err.message, true);
        }
      });
    }

    function selectMod(targetIdx) {
      if (targetIdx === modIdx || targetIdx < 0 || targetIdx >= mods.length) return;
      runId++;
      isLoading3d = false;
      modIdx = targetIdx;
      livIdx = 0;
      useLivery = isLiveryMode;
      customLiv = null;
      if (chkUseLiv) chkUseLiv.checked = isLiveryMode;
      if (groundOffsetEl) groundOffsetEl.value = "0.00";
      var has3d = modHas3d(curMod());
      stageReady = !!(has3d && curM && loadedUrl === curMod().modelUrl);
      mode3d = has3d ? (data.default3d !== false) : false;
      if ((!stageReady || !has3d) && renderer) renderer.setAnimationLoop(null);
      if (!has3d) {
        setBadge("");
        setGearOpen(false);
      }
      hideMsg();
      renderThumbs();
      updateUI();
      if (!isLiveryMode && has3d) prefetchSize(curMod().modelUrl);
      if (has3d && mode3d) {
        if (autoLoad3d) show3d();
        else if (stageReady) {
          onViewportResize();
          renderFrame();
          renderer.setAnimationLoop(renderFrame);
        }
      }
    }

    // Gear button & outside-click close
    gearBtn.addEventListener("click", function (e) {
      e.stopPropagation();
      setGearOpen(!gearOpen);
    });
    gpClose.addEventListener("click", function (e) {
      e.stopPropagation();
      setGearOpen(false);
    });
    gearPanel.addEventListener("click", function (e) { e.stopPropagation(); });
    document.addEventListener("click", function (e) {
      if (gearOpen && !gearPanel.contains(e.target) && e.target !== gearBtn) setGearOpen(false);
    });

    // Panorama toggle button below Coba Livery
    panoToggle.addEventListener("click", function () {
      setPanoramaActive(!panoEnabled);
    });

    // Scene preset buttons inside Gear
    mount.querySelectorAll(".sr-sbtn[data-scene]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        mount.querySelectorAll(".sr-sbtn[data-scene]").forEach(function (b) { b.classList.toggle("active", b === btn); });
        var key = btn.getAttribute("data-scene");
        var preset = HDRI_PRESETS[key];
        if (preset && panoRotEl) panoRotEl.value = String(preset.baseRot);
        if (!panoEnabled) setPanoramaActive(true, key);
        else loadEnvironmentPreset(key);
      });
    });

    if (hdriQualityEl) {
      hdriQualityEl.addEventListener("change", function () {
        if (!panoEnabled) setPanoramaActive(true);
        else if (currentSceneKey !== "custom") loadEnvironmentPreset(currentSceneKey);
      });
    }

    if (customPanoInput) {
      customPanoInput.addEventListener("change", function () {
        var f = customPanoInput.files && customPanoInput.files[0];
        customPanoInput.value = "";
        if (!f) return;
        if (!panoEnabled) {
          panoEnabled = true;
          if (!mode3d) mode3d = true;
          updateUI();
        }
        setBadge("Memuat panorama kustom " + f.name + "...");
        ensurePanoRig().then(function () {
          var THREE = T.THREE;
          var u = URL.createObjectURL(f);
          var applyCustomEntry = function (entry) {
            if (customEnvEntry) { customEnvEntry.tex.dispose(); customEnvEntry.pmremRT.dispose(); }
            customEnvEntry = entry;
            mount.querySelectorAll(".sr-sbtn[data-scene]").forEach(function (b) { b.classList.remove("active"); });
            loadEnvironmentPreset("custom");
            if (!curM) show3d();
          };
          if (/\.hdr$/i.test(f.name)) {
            rgbeLoader.load(u, function (hdrTex) {
              URL.revokeObjectURL(u);
              hdrTex.mapping = THREE.EquirectangularReflectionMapping;
              applyCustomEntry({ tex: hdrTex, pmremRT: pmrem.fromEquirectangular(hdrTex), sunVec: estimateHDRISunDirection(THREE, hdrTex) });
            }, undefined, function () {
              URL.revokeObjectURL(u); setBadge(""); showMsg("Gagal membaca file .hdr.", true);
            });
          } else {
            new THREE.TextureLoader().load(u, function (tex) {
              URL.revokeObjectURL(u);
              tex.mapping = THREE.EquirectangularReflectionMapping;
              tex.colorSpace = THREE.SRGBColorSpace;
              applyCustomEntry({ tex: tex, pmremRT: pmrem.fromEquirectangular(tex), sunVec: new THREE.Vector3(0.5, 0.72, 0.45).normalize() });
            }, undefined, function () {
              URL.revokeObjectURL(u); setBadge(""); showMsg("Gagal membaca foto panorama.", true);
            });
          }
        });
      });
    }

    if (panoRotEl) panoRotEl.addEventListener("input", syncPanoramaRotationAndSun);
    if (skyScaleEl) skyScaleEl.addEventListener("input", rebuildGroundedSkybox);
    if (groundOffsetEl) {
      groundOffsetEl.addEventListener("input", function () {
        if (!curM) return;
        curM.position.y = modelBaseY + (+groundOffsetEl.value || 0);
        curM.updateMatrixWorld(true);
        if (T) {
          modelBox = visibleBox(T.THREE, curM);
          modelCenter = modelBox.getCenter(new T.THREE.Vector3());
        }
      });
    }

    [exposureValEl, reflStrengthEl, bloomStrengthEl, fogDensityEl, bumpScaleEl, chkShadowEl, chkAOEl, chkRimEl, chkSSSEl, chkACESEl].forEach(function (ctrlEl) {
      if (!ctrlEl) return;
      ctrlEl.addEventListener("input", updatePipelineControls);
      ctrlEl.addEventListener("change", updatePipelineControls);
    });

    if (chkFlipVEl) {
      chkFlipVEl.addEventListener("change", function () {
        var f = chkFlipVEl.checked;
        if (curM && curM.userData && curM.userData.texCache) {
          curM.userData.texCache.forEach(function (t) {
            if (t && t.isTexture) { t.repeat.y = f ? -1 : 1; t.offset.y = f ? 1 : 0; t.needsUpdate = true; }
          });
        }
        if (curM && livTex && (useLivery || customLiv)) {
          applyLiveryToModel(T.THREE, curM, livTex, isBussid, getLiveryOpts());
        }
      });
    }

    if (chkLivGlassEl) {
      chkLivGlassEl.addEventListener("change", function () {
        if (curM && livTex && (useLivery || customLiv)) {
          applyLiveryToModel(T.THREE, curM, livTex, isBussid, getLiveryOpts());
        }
      });
    }

    // Camera angle & Fullsize controls
    mount.querySelectorAll(".sr-abtn[data-angle]").forEach(function (b) {
      b.addEventListener("click", function () {
        if (!mode3d) { mode3d = true; updateUI(); show3d(); }
        applyCameraAngle(b.getAttribute("data-angle"));
      });
    });
    [shotStyleEl, frontOffsetEl, camDistEl, camHeightEl].forEach(function (cEl) {
      if (!cEl) return;
      cEl.addEventListener("input", function () { applyCameraAngle(activeAngle); });
      cEl.addEventListener("change", function () { applyCameraAngle(activeAngle); });
    });

    function syncFullsizeState(isFull) {
      mount.classList.toggle("is-fullsize", isFull);
      document.body.classList.toggle("sr-fullsize-lock", isFull);
      if (fullsizeBtn) fullsizeBtn.classList.toggle("active", isFull);
      if (fsCornerBtn) fsCornerBtn.classList.toggle("active", isFull);
      requestAnimationFrame(onViewportResize);
    }
    function toggleFullsize() {
      var inNative = document.fullscreenElement === mount;
      var inCss = mount.classList.contains("is-fullsize");
      if (inNative || inCss) {
        try {
          if (screen.orientation && typeof screen.orientation.unlock === "function") screen.orientation.unlock();
        } catch (e) {}
        if (inNative && document.exitFullscreen) {
          document.exitFullscreen().catch(function () {});
        }
        syncFullsizeState(false);
      } else {
        syncFullsizeState(true);
        if (mount.requestFullscreen) {
          mount.requestFullscreen().then(function () {
            if (screen.orientation && typeof screen.orientation.lock === "function") {
              screen.orientation.lock("landscape").catch(function () {});
            }
          }).catch(function () {});
        }
      }
    }
    if (fullsizeBtn) fullsizeBtn.addEventListener("click", toggleFullsize);
    if (fsCornerBtn) fsCornerBtn.addEventListener("click", function (e) { e.stopPropagation(); toggleFullsize(); });
    if (load3dBtn) {
      load3dBtn.addEventListener("click", function (e) {
        e.stopPropagation();
        mode3d = true;
        show3d();
      });
    }
    document.addEventListener("fullscreenchange", function () {
      if (!document.fullscreenElement && mount.classList.contains("is-fullsize")) {
        try {
          if (screen.orientation && typeof screen.orientation.unlock === "function") screen.orientation.unlock();
        } catch (e) {}
        syncFullsizeState(false);
      } else if (document.fullscreenElement === mount) {
        syncFullsizeState(true);
      }
    });
    window.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        if (gearOpen) setGearOpen(false);
        else if (mount.classList.contains("is-fullsize") && !document.fullscreenElement) syncFullsizeState(false);
      }
    });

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
      if (!curLivs().length || !modHas3d(curMod())) return;
      mode3d = !mode3d;
      updateUI();
      if (mode3d) {
        if (stageReady && curM && loadedUrl === curMod().modelUrl) {
          onViewportResize();
          renderer.setAnimationLoop(renderFrame);
        } else if (autoLoad3d) {
          show3d();
        }
      } else {
        runId++;
        isLoading3d = false;
        if (renderer) renderer.setAnimationLoop(null);
        hideMsg();
        setGearOpen(false);
        updateUI();
      }
    });
    msgRl.addEventListener("click", function (e) {
      e.stopPropagation();
      if (!modHas3d(curMod())) return;
      mode3d = true;
      updateUI();
      show3d(true);
    });

    if (chkUseLiv) chkUseLiv.checked = isLiveryMode;
    if (chkLivGlassEl && isLiveryMode) chkLivGlassEl.checked = false;

    renderBusNav();
    renderThumbs();
    updateUI();
    syncAuthor();
    syncModCount();
    if (!isLiveryMode && modHas3d(curMod())) prefetchSize(curMod().modelUrl);

    if (autoLoad3d && mode3d && modHas3d(curMod())) {
      var triggerAuto3d = function () {
        var run = function () { if (mode3d && modHas3d(curMod())) show3d(); };
        if (typeof window.requestIdleCallback === "function") {
          window.requestIdleCallback(run, { timeout: 1000 });
        } else {
          setTimeout(run, 120);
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
