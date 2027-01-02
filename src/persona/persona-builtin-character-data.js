// persona-builtin-character-data.js — 试穿角色数据表（初始为空，导入 PS ROM 后由解析结果填充）。
// 不再内置任何角色美术。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.PS = root.PS || {};
    root.PS.BuiltinCharacterData = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  var FW_SHA256 = 'AI-TAMA-ORIGINAL';
  var CHARACTERS = [];
  const _blocksCache = new Map();
  const _clothesCache = new Map();

  function decodeBase64(s) {
    if (typeof atob === 'function') {
      const bin = atob(s);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(s, 'base64'));
    throw new Error('no base64 decoder');
  }

  // 零游程+字面量游程解码（与 tools/extract-builtin-chars.js 的 rleEncode 对应）。
  function rleDecode(bytes, expectedLen) {
    const out = new Uint8Array(expectedLen);
    let oi = 0, i = 0;
    while (i < bytes.length && oi < expectedLen) {
      const b = bytes[i++];
      if (b & 0x80) {
        let n = (b & 0x7f) + 1;
        while (n-- > 0 && oi < expectedLen) out[oi++] = 0;
      } else {
        let n = b;
        while (n-- > 0 && oi < expectedLen) out[oi++] = bytes[i++];
      }
    }
    return out;
  }

  function getCharacter(id) {
    const n = Number(id);
    for (let i = 0; i < CHARACTERS.length; i++) if (CHARACTERS[i].id === n) return CHARACTERS[i];
    return null;
  }

  // 把打包帧（{w,h,pal,px(RLE base64)}）解成 composeFrame 可用的块
  function decodePackedFrames(frames, slotBase) {
    const blocks = [];
    for (let i = 0; i < frames.length; i++) {
      const fr = frames[i];
      const n = fr.w * fr.h;
      const packed = rleDecode(decodeBase64(fr.px), Math.ceil(n / 2));
      const pixels = new Uint8Array(n);
      for (let p = 0; p < n; p++) {
        const by = packed[p >> 1];
        pixels[p] = (p & 1) ? (by >> 4) : (by & 0x0f);
      }
      blocks.push({ _slotIndex: slotBase + i, w: fr.w, h: fr.h, pixels: pixels, pal565: fr.pal });
    }
    return blocks;
  }

  // 返回可直接交给 composeFrame 的块数组（槽位 0..14）；结果按角色缓存。
  function getCharacterBlocks(id) {
    const key = Number(id);
    if (_blocksCache.has(key)) return _blocksCache.get(key);
    const ch = getCharacter(key);
    if (!ch) return null;
    const blocks = decodePackedFrames(ch.frames, 0);
    _blocksCache.set(key, blocks);
    return blocks;
  }

  // 角色自带的默认衣服（5 小 A + 2 大 B，槽位 15..21）；没有默认衣服的角色返回 null。
  function getCharacterClothesBlocks(id) {
    const key = Number(id);
    if (_clothesCache.has(key)) return _clothesCache.get(key);
    const ch = getCharacter(key);
    const frames = ch && ch.clothesFrames;
    const blocks = (Array.isArray(frames) && frames.length === 7)
      ? decodePackedFrames(frames, 15) : null;
    _clothesCache.set(key, blocks);
    return blocks;
  }

  return {
    FW_SHA256: FW_SHA256,
    CHARACTERS: CHARACTERS,
    getCharacter: getCharacter,
    getCharacterBlocks: getCharacterBlocks,
    getCharacterClothesBlocks: getCharacterClothesBlocks,
    clearCache: function () { _blocksCache.clear(); _clothesCache.clear(); },
  };
});
