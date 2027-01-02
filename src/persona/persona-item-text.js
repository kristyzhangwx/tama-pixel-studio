// persona-item-text.js — 单品食物/道具卡 TAMAGO 记录头内的真实文本字段。
// 依赖 PS.GlyphTable（src/persona/glyph-table.js）与 PS.VdpFormat。
// 字段：
//   +0x06..0x32  UTF-16BE 名称（如 DL_iDNS_BBQ★.jpg）
//   +0x34..0x48  ASCII 道具 id（如 idn_gh16145_1）
//   +0x5e..      +0x06 显示名的逐字符字形编号序列（真机菜单按编号取字模）
// 显示名 = +0x06 最后一个 '_' 之后、'.jpg' 之前的部分；与 +0x5e 前 N 字节逐字符对应。
(function (PS) {
  'use strict';

  const NAME_OFF = 0x06, NAME_LEN = 0x2c;
  const ID_OFF = 0x34, ID_LEN = 0x14;
  const GLYPH_OFF = 0x5e, GLYPH_MAX = 0x10;

  function u16be(b, o) { return (b[o] << 8) | b[o + 1]; }
  function putU16be(b, o, v) { b[o] = (v >> 8) & 0xff; b[o + 1] = v & 0xff; }

  function decodeName(b) {
    let s = '';
    for (let i = 0; i < NAME_LEN; i += 2) {
      const c = u16be(b, NAME_OFF + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function encodeNameInto(b, name) {
    b.fill(0, NAME_OFF, NAME_OFF + NAME_LEN);
    const s = String(name == null ? '' : name);
    for (let i = 0, n = 0; i < s.length && n + 2 <= NAME_LEN; i++) {
      const c = s.charCodeAt(i) & 0xffff;
      b[NAME_OFF + n++] = (c >> 8) & 0xff;
      b[NAME_OFF + n++] = c & 0xff;
    }
  }

  function decodeId(b) {
    let s = '';
    for (let i = 0; i < ID_LEN; i++) {
      const c = b[ID_OFF + i];
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s;
  }

  function encodeIdInto(b, id) {
    b.fill(0, ID_OFF, ID_OFF + ID_LEN);
    const s = String(id == null ? '' : id);
    for (let i = 0; i < s.length && i < ID_LEN; i++) {
      let c = s.charCodeAt(i);
      if (c < 0x20 || c > 0x7e) c = 0x3f;
      b[ID_OFF + i] = c;
    }
  }

  // 拆 +0x06 名称为 prefix + displayName；非 DL_*_*.jpg 格式返回 null
  function splitName(name) {
    if (!name || !/\.jpg$/i.test(name)) return null;
    const stem = name.slice(0, -4);
    const i = stem.lastIndexOf('_');
    if (i < 0) return null;
    return { prefix: stem.slice(0, i + 1), displayName: stem.slice(i + 1) };
  }

  function parseItemText(record) {
    const b = record && record.length ? record : null;
    if (!b || b.length < GLYPH_OFF + 1) return { ok: false, error: '记录太短' };
    const magic = String.fromCharCode(b[0], b[1], b[2], b[3], b[4], b[5]);
    if (magic !== 'TAMAGO') return { ok: false, error: '不是有效的资源文件' };
    const decl = PS.VdpFormat ? PS.VdpFormat.u32be(b, 0x48) : ((b[0x48] << 24) | (b[0x49] << 16) | (b[0x4a] << 8) | b[0x4b]);
    if (decl < 0x60 || decl > b.length) return { ok: false, error: '资源数据无效' };

    const name = decodeName(b);
    const id = decodeId(b);
    const parts = splitName(name);
    const GT = PS.GlyphTable;
    let glyphText = '', glyphEditable = false, glyphCodes = [], glyphLen = 0;
    if (parts && GT) {
      const n = parts.displayName.length;
      const seg = b.subarray(GLYPH_OFF, Math.min(GLYPH_OFF + GLYPH_MAX, b.length));
      glyphLen = n;
      if (n > 0 && n <= GLYPH_MAX) {
        const dec = GT.decode(seg.subarray(0, n));
        glyphCodes = Array.from(seg.subarray(0, n));
        glyphText = dec.text;
        glyphEditable = dec.unknown.length === 0;
      }
    }
    return {
      ok: true,
      name: name, id: id,
      prefix: parts ? parts.prefix : '',
      displayName: parts ? parts.displayName : '',
      glyphText: glyphText, glyphCodes: glyphCodes,
      glyphEditable: glyphEditable, glyphLen: glyphLen,
      glyphOffset: GLYPH_OFF,
    };
  }

  /**
   * 写回单品道具卡文本字段，返回完整新记录（含重算校验和）。
   * fields: { name?, id?, displayName? }
   *   - displayName：经字形表编码写回 +0x5e，并同步更新 +0x06 的显示名部分；长度不得超过原显示名长度
   *   - name：直接写 +0x06（≤21 码元）
   *   - id：直接写 +0x34（≤20 字节 ASCII）
   */
  function buildEditedRecord(record, fields) {
    const b = new Uint8Array(record);
    const parsed = parseItemText(b);
    if (!parsed.ok) return parsed;
    const GT = PS.GlyphTable;
    fields = fields || {};

    if (fields.displayName !== undefined && fields.displayName !== null) {
      if (!GT) return { ok: false, error: '字符编码表未加载' };
      if (!parsed.glyphEditable) return { ok: false, error: '该卡片的显示名不支持编辑' };
      let codes;
      try { codes = GT.encode(String(fields.displayName)); }
      catch (e) { return { ok: false, error: e.message }; }
      const cap = parsed.glyphLen;
      if (codes.length > cap) {
        return { ok: false, error: '显示名过长（可用 ' + cap + ' 字符，实际 ' + codes.length + '）' };
      }
      for (let i = 0; i < cap; i++) b[GLYPH_OFF + i] = i < codes.length ? codes[i] : 0;
      // 同步 +0x06：保留前缀与 .jpg 后缀
      const newName = parsed.prefix + String(fields.displayName) + '.jpg';
      if (newName.length > 21) return { ok: false, error: '作品名过长（最多 21 字符）' };
      encodeNameInto(b, newName);
    }
    if (fields.name !== undefined && fields.name !== null) {
      encodeNameInto(b, fields.name);
    }
    if (fields.id !== undefined && fields.id !== null) {
      encodeIdInto(b, fields.id);
    }
    const decl = PS.VdpFormat ? PS.VdpFormat.u32be(b, 0x48) : ((b[0x48] << 24) | (b[0x49] << 16) | (b[0x4a] << 8) | b[0x4b]);
    const checksum = PS.VdpFormat
      ? PS.VdpFormat.checksumOf(b, 0, decl)
      : (function () { let s = 0; for (let i = 0; i < decl - 2; i++) s = (s + b[i]) & 0xffff; return s; })();
    putU16be(b, decl - 2, checksum);
    return { ok: true, record: b };
  }

  // 解析 +0x5e 起的连续非零字形编号区（VDP 卡与道具卡通用）。
  // 该区以第一个 0 字节结束，后接其它头字段，故长度上限 GLYPH_MAX、绝不越过 0 终止符。
  function parseGlyphField(record) {
    const b = record && record.length ? record : null;
    if (!b || b.length <= GLYPH_OFF) return { ok: false, error: '记录太短' };
    const GT = PS.GlyphTable;
    let end = GLYPH_OFF;
    while (end < Math.min(b.length, GLYPH_OFF + GLYPH_MAX) && b[end] !== 0) end++;
    const seg = b.subarray(GLYPH_OFF, end);
    const cap = seg.length;
    const dec = GT ? GT.decode(seg) : { text: '', unknown: Array.from(seg) };
    return {
      ok: true,
      glyphText: dec.text, glyphCodes: Array.from(seg),
      glyphEditable: cap > 0 && dec.unknown.length === 0,
      glyphLen: cap, glyphOffset: GLYPH_OFF,
    };
  }

  // 只写 +0x5e 起 cap 字节的显示名区（不足补 0），不触碰 0 终止符之后的其它字段。
  function writeGlyphField(rec, text, cap) {
    const GT = PS.GlyphTable;
    if (!GT) return { ok: false, error: '缺少字形表' };
    if (cap < 0 || cap > GLYPH_MAX) return { ok: false, error: '显示名区长度非法' };
    let codes;
    try { codes = GT.encode(String(text)); }
    catch (e) { return { ok: false, error: e.message }; }
    if (codes.length > cap) {
      return { ok: false, error: '显示名过长（可用 ' + cap + ' 字符，实际 ' + codes.length + '）' };
    }
    for (let i = 0; i < cap; i++) rec[GLYPH_OFF + i] = i < codes.length ? codes[i] : 0;
    return { ok: true };
  }

  PS.VdpItemText = {
    NAME_OFF: NAME_OFF, NAME_LEN: NAME_LEN, ID_OFF: ID_OFF, ID_LEN: ID_LEN,
    GLYPH_OFF: GLYPH_OFF, GLYPH_MAX: GLYPH_MAX,
    splitName: splitName, parseItemText: parseItemText, buildEditedRecord: buildEditedRecord,
    parseGlyphField: parseGlyphField, writeGlyphField: writeGlyphField,
  };
})(window.PS = window.PS || {});
