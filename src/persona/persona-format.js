// persona-format.js — pure TAMAGO container / route / budget layer for P's VDP files.
// No DOM dependency: usable from browser, Node tests and tools/.
(function (PS) {
  'use strict';

  const MAGIC = 'TAMAGO';
  const HEADER_LEN = 0x4c;
  const MAX_RECORD = 0x8000; // 32 KB destination / recipe store slot
  const DEST_SLOT = 0x720000;
  const RECIPE_SLOT = 0x750000;

  function toU8(x) {
    if (!x || typeof x !== 'object') throw new Error('Unsupported byte input');
    // Realm-agnostic checks: works with Node vm / iframes / Buffer views.
    if (ArrayBuffer.isView(x) && x.BYTES_PER_ELEMENT === 1) {
      return x instanceof Uint8Array ? x : new Uint8Array(x.buffer, x.byteOffset || 0, x.byteLength);
    }
    if (typeof x.byteLength === 'number' && typeof x.byteOffset !== 'number') {
      return new Uint8Array(x);
    }
    throw new Error('Unsupported byte input');
  }

  function u16be(b, o) { return (b[o] << 8) | b[o + 1]; }
  function u32be(b, o) { return ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0; }
  function putU16be(b, o, v) { b[o] = (v >> 8) & 0xff; b[o + 1] = v & 0xff; }
  function putU32be(b, o, v) {
    b[o] = (v >>> 24) & 0xff; b[o + 1] = (v >>> 16) & 0xff;
    b[o + 2] = (v >>> 8) & 0xff; b[o + 3] = v & 0xff;
  }

  function indexOfMagic(bytes) {
    const m = [0x54, 0x41, 0x4d, 0x41, 0x47, 0x4f];
    outer: for (let i = 0; i <= bytes.length - 6; i++) {
      for (let k = 0; k < 6; k++) if (bytes[i + k] !== m[k]) continue outer;
      return i;
    }
    return -1;
  }

  function checksumOf(bytes, start, len) {
    let sum = 0;
    const end = start + len - 2;
    for (let i = start; i < end; i++) sum = (sum + bytes[i]) & 0xffff;
    return sum;
  }

  function decodeName(record) {
    let s = '';
    for (let i = 0; i < 44; i += 2) {
      const c = u16be(record, 6 + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function encodeName(name) {
    const out = new Uint8Array(44);
    const s = String(name == null ? '' : name);
    let n = 0;
    for (let i = 0; i < s.length && n + 2 <= 42; i++) {
      const c = s.charCodeAt(i) & 0xffff;
      out[n++] = (c >> 8) & 0xff;
      out[n++] = c & 0xff;
    }
    return out;
  }

  function decodeId(record) {
    let s = '';
    for (let i = 0; i < 20; i++) {
      const c = record[0x34 + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function encodeId(id) {
    const out = new Uint8Array(20);
    const s = String(id == null ? '' : id);
    for (let i = 0; i < s.length && i < 20; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x20 || c > 0x7e) c = 0x3f;
      out[i] = c;
    }
    return out;
  }

  // Route table mirroring tamagotchi/paramix-studio/src/emu.js DLC routing.
  function classifyRoute(payload) {
    const base = { recognized: false, type: 0, category: 0, flags: 0, kind: 'unknown', label: '未知路由', maxPayload: MAX_RECORD };
    if (!payload || payload.length < 8) return base;
    if (payload[0] !== 0x8d || payload[1] !== 0xc0) {
      return Object.assign(base, { label: '非 DLC 路由头' });
    }
    const type = payload[2], category = payload[4], flags = payload[5];
    Object.assign(base, { recognized: true, type: type, category: category, flags: flags });
    if (type === 0x94 && category === 0x5b && flags === 2) {
      return Object.assign(base, {
        kind: 'destination', label: 'Destination（P\'s 下载目的地）',
        storeBase: DEST_SLOT, slots: 2, maxPayload: MAX_RECORD,
      });
    }
    if (type === 0x94 && category === 0x5b && flags === 1) {
      return Object.assign(base, {
        kind: 'games', label: 'Games（游戏资源）',
        storeBase: DEST_SLOT, slots: 2, maxPayload: MAX_RECORD,
      });
    }
    if (type === 0x81 && category === 0x29) {
      return Object.assign(base, {
        kind: 'recipe', label: 'VDP Recipe（VDP+ 安装配方）',
        storeBase: RECIPE_SLOT, slots: 4, maxPayload: MAX_RECORD,
      });
    }
    return Object.assign(base, { label: '未识别路由 0x' + type.toString(16).padStart(2, '0') + '/0x' + category.toString(16).padStart(2, '0') });
  }

  function findJpegEnd(bytes) {
    let end = -1;
    for (let i = 0; i < bytes.length - 1; i++) {
      if (bytes[i] === 0xff && bytes[i + 1] === 0xd9) { end = i + 2; break; }
    }
    return end;
  }

  function parseRecordAt(bytes, p) {
    if (p < 0 || p + HEADER_LEN > bytes.length) return null;
    if (u32be(bytes, p + 0x48) < 0x60) return null;
    const decl = u32be(bytes, p + 0x48);
    if (p + decl > bytes.length) return null;
    const stored = u16be(bytes, p + decl - 2);
    const calc = checksumOf(bytes, p, decl);
    return { decl: decl, checksumOk: stored === calc, checksumStored: stored, checksumCalc: calc };
  }

  function parse(input) {
    let bytes;
    try { bytes = toU8(input); } catch (e) {
      return { ok: false, error: 'INVALID_INPUT', container: 'unknown', checklist: [] };
    }
    const isJpeg = bytes.length > 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
    const eoi = isJpeg ? findJpegEnd(bytes) : -1;

    let pos = indexOfMagic(bytes);
    let rec = null;
    let recPos = -1;
    while (pos >= 0) {
      const cand = parseRecordAt(bytes, pos);
      if (cand && (cand.checksumOk || indexOfMagic(bytes) === pos)) {
        rec = cand; recPos = pos;
        if (cand.checksumOk) break;
      }
      pos = indexOfMagicFrom(bytes, pos + 1);
    }
    if (!rec) {
      if (isJpeg) {
        return {
          ok: false, error: 'NO_TAMAGO_RECORD', container: 'jpeg-only',
          jpegLength: bytes.length, jpeg: bytes,
          recordOffset: -1, recordLength: 0, record: null, payload: null,
          checklist: [{ id: 'container', level: 'error', message: '文件中没有有效的 TAMAGO 下载记录（仅 JPEG 预览图）' }],
        };
      }
      return {
        ok: false, error: 'NO_TAMAGO_RECORD', container: 'unknown',
        jpegLength: 0, jpeg: null, recordOffset: -1, recordLength: 0, record: null, payload: null,
        checklist: [{ id: 'container', level: 'error', message: '无法识别的文件：缺少 TAMAGO 记录' }],
      };
    }
    const record = bytes.subarray(recPos, recPos + rec.decl);
    const payload = bytes.subarray(recPos + HEADER_LEN, recPos + rec.decl - 2);
    const name = decodeName(record);
    const id = decodeId(record);
    const route = classifyRoute(payload);
    const isLoader = /^DecoPierceLoader/i.test(name) || /^DecoPierceLoader/i.test(id);
    const meta2 = u16be(record, 0x32);
    const trailing = bytes.subarray(recPos + rec.decl);
    const jpegBytes = recPos > 0 ? bytes.subarray(0, recPos) : new Uint8Array(0);
    const jpegEnd = recPos > 0 ? findJpegEnd(jpegBytes) : -1;
    const budget = {
      recordLength: rec.decl,
      limit: MAX_RECORD,
      payloadLength: payload.length,
      headerLength: HEADER_LEN,
      percent: rec.decl / MAX_RECORD,
      over: rec.decl > MAX_RECORD,
    };
    const checklist = [];
    checklist.push({ id: 'container', level: rec.checksumOk ? 'ok' : 'error', message: rec.checksumOk ? 'TAMAGO 记录校验和正确（' + rec.decl + ' 字节）' : 'TAMAGO 记录校验和不匹配' });
    checklist.push({ id: 'jpg', level: (isJpeg && jpegEnd === recPos) ? 'ok' : 'warn', message: (isJpeg && jpegEnd === recPos) ? 'Part A 预览图为有效 JPEG（' + recPos + ' 字节）' : 'TAMAGO 记录前未找到紧邻的 JPEG 预览图' });
    checklist.push({ id: 'route', level: route.recognized ? 'ok' : 'error', message: '路由：' + route.label });
    checklist.push({ id: 'budget', level: budget.over ? 'error' : (budget.percent > 0.85 ? 'warn' : 'ok'), message: '记录占用 ' + rec.decl + ' / ' + MAX_RECORD + ' 字节（' + Math.round(budget.percent * 100) + '%）' });
    return {
      ok: true,
      container: 'jpeg+tamago',
      jpegLength: recPos, jpegEnd: jpegEnd, jpeg: jpegBytes,
      recordOffset: recPos, recordLength: rec.decl, record: record,
      payloadOffset: recPos + HEADER_LEN, payload: payload,
      trailing: trailing, trailingLength: trailing.length,
      name: name, id: id, meta2: meta2,
      route: route, isLoader: isLoader,
      checksumOk: rec.checksumOk, checksumStored: rec.checksumStored, checksumCalc: rec.checksumCalc,
      budget: budget,
      checklist: checklist,
    };
  }

  function indexOfMagicFrom(bytes, from) {
    const m = [0x54, 0x41, 0x4d, 0x41, 0x47, 0x4f];
    outer: for (let i = from; i <= bytes.length - 6; i++) {
      for (let k = 0; k < 6; k++) if (bytes[i + k] !== m[k]) continue outer;
      return i;
    }
    return -1;
  }

  // Build a TAMAGO record from scratch (no JPEG prefix). Used by tests / synthetic VDPs.
  function buildRecord(opts) {
    opts = opts || {};
    const payload = toU8(opts.payload || new Uint8Array(0));
    const recLen = HEADER_LEN + payload.length + 2;
    if (recLen > MAX_RECORD) throw new Error('资源内容超出容量上限');
    const out = new Uint8Array(recLen);
    const magic = [0x54, 0x41, 0x4d, 0x41, 0x47, 0x4f];
    for (let i = 0; i < 6; i++) out[i] = magic[i];
    out.set(encodeName(opts.name || 'VDP'), 6);
    const meta2 = opts.meta2 != null ? (opts.meta2 & 0xffff) : (recLen & 0xffff);
    putU16be(out, 0x32, meta2);
    out.set(encodeId(opts.id || 'idn_vdp_001'), 0x34);
    putU32be(out, 0x48, recLen);
    out.set(payload, HEADER_LEN);
    putU16be(out, recLen - 2, checksumOf(out, 0, recLen));
    return out;
  }

  PS.VdpFormat = {
    MAGIC, HEADER_LEN, MAX_RECORD, DEST_SLOT, RECIPE_SLOT,
    parse, classifyRoute, checksumOf, encodeName, encodeId, decodeName, decodeId,
    buildRecord, indexOfMagicFrom,
    u16be, u32be, putU16be, putU32be, toU8,
  };
})(window.PS = window.PS || {});
