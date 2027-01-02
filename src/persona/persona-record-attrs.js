// persona-record-attrs.js — VDP blob 内每条链记录的名称与售卖/成长属性读写。
//
// 依据 docs/research/vdp-069-Neliatchi.md §7.8 / §5.2（POTTAGE..ARBORETUM 9 条实测）：
// 属性字段相对每条链记录 body 起点（不是整个 VDP 记录起点），与 PPS 单品资源卡
// sprite 段完全对齐（body 偏移 = sprite 偏移 + 0x4C）：
//   +0x48..+0x4B  u32BE  decl（本记录长度，含末尾 2B 校验和）
//   +0x5E..+0x66  9B 字形码显示名（遇 0 终止；类别 10 的 +0x66 另作标志，上限 8B）
//   +0x6C..+0x6D  u16BE  价格（0..65535）
//   +0x70         u8     饱腹增量（0..6）
//   +0x71         u8     心情增量（0..100）
//   +0xAE..+0xB2  5×u8   GUTS [智力,风格,魅力,美食,力量]，各 0..9
//   末尾 2B @ decl-2    累加校验和 = sum(body[0..decl-2]) & 0xffff（069 全 9 条实算 PASS）
//
// 类别 → PPS 单件类型码（069 实测类别码 +0x4E..+0x4F 一并给出）：
//   4 食物组A→gh(food) / 5 食物组B→oy(snack) / 8 饰品组→ac(accessory) / 13 壁纸组→bg(wallpaper)
//   6 特殊图组 / 7 菜单主题 / 9 服装套装 / 10 场景数据(含小游戏) 无独立单件类型码。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.PS = root.PS || {};
    root.PS.VdpRecordAttrs = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const GUTS_KEYS = ['intelligence', 'style', 'charisma', 'gourmet', 'strength'];
  const GUTS_LABELS = {
    intelligence: '智力', style: '风格', charisma: '魅力',
    gourmet: '美食', strength: '力量',
  };
  const GUTS_MIN = 0, GUTS_MAX = 9;
  const HUNGER_MIN = 0, HUNGER_MAX = 6;
  const MOOD_MIN = 0, MOOD_MAX = 100;
  const PRICE_MIN = 0, PRICE_MAX = 65535;

  // 类别元数据：pps 为 PPS 单件类型码，spec 为经典画布 spec id，code 为 069 类别码
  const CATEGORY_META = {
    4:  { pps: 'gh', spec: 'food',      label: '食物（正餐）', code: '8101' },
    5:  { pps: 'oy', spec: 'snack',     label: '点心',         code: '8101' },
    6:  { pps: '',   spec: '',          label: '特殊图组',     code: '8104' },
    7:  { pps: '',   spec: '',          label: '菜单/主题',    code: '8104' },
    8:  { pps: 'ac', spec: 'accessory', label: '饰品',         code: '8102' },
    9:  { pps: '',   spec: 'clothes',   label: '服装套装',     code: '' },
    10: { pps: '',   spec: '',          label: '场景/程序',    code: '9402' },
    13: { pps: 'bg', spec: 'wallpaper', label: '壁纸',         code: '8107' },
  };

  const OFF = {
    decl: 0x48, glyph: 0x5e, glyphMax: 9, glyphMaxCat10: 8,
    price: 0x6c, hunger: 0x70, mood: 0x71, guts: 0xae,
  };

  function u16be(a, o) { return (a[o] << 8) | a[o + 1]; }
  function u32be(a, o) { return ((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0; }
  function putU16be(a, o, v) { a[o] = (v >> 8) & 0xff; a[o + 1] = v & 0xff; }
  function putU32be(a, o, v) { a[o] = (v >>> 24) & 0xff; a[o + 1] = (v >>> 16) & 0xff; a[o + 2] = (v >>> 8) & 0xff; a[o + 3] = v & 0xff; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, Math.round(v))); }

  // 链记录显示名专用字形码表（069 九条名称实测反推，完全自洽且 round-trip 一致）：
  // 大写 A..Z = 224..249（连续），空格 = 108(0x6c)。GlyphTable 的 charToCode 缺大写
  // H/S/U、把 L 设成 99 而把 235 给了全角 Ｌ、把 108 给了小写 t，故不能直接用它反解
  // 链记录显示名（否则 POTTAGE 会变成 cO...、ECO SHAKE 解码出 {e7}）。
  // 例：POTTAGE=ef ee f3 f3 e0 e6 e4、ECO SHAKE=e4 e2 ee 6c f2 e7 e0 ea e4、
  //     ARBORETUM=e0 f1 e1 ee f1 e4 f3 f4 ec，均与下表逐字节吻合。
  const RECORD_CHAR_TO_CODE = { ' ': 108 };
  for (let i = 0; i < 26; i++) RECORD_CHAR_TO_CODE[String.fromCharCode(65 + i)] = 224 + i;
  const RECORD_CODE_TO_CHAR = {};
  for (const ch of Object.keys(RECORD_CHAR_TO_CODE)) RECORD_CODE_TO_CHAR[RECORD_CHAR_TO_CODE[ch]] = ch;

  function decodeGlyphs(seg) {
    let text = '', unknown = [];
    for (let i = 0; i < seg.length; i++) {
      const c = seg[i];
      if (RECORD_CODE_TO_CHAR[c] !== undefined) text += RECORD_CODE_TO_CHAR[c];
      else { text += '{' + c.toString(16) + '}'; unknown.push(c); }
    }
    return { text, unknown, allUpper: unknown.length === 0 };
  }

  function encodeGlyphs(text) {
    const out = [];
    for (const ch of String(text)) {
      const c = RECORD_CHAR_TO_CODE[ch];
      if (c === undefined) throw new Error('不支持的字符: ' + ch);
      out.push(c);
    }
    return out;
  }

  // 名称区上限：从 +0x5E 起连续非零字节，遇 0 终止；类别 10 的 +0x66 可能是独立标志，
  // 故上限压到 8B（+0x5E..+0x65），绝不越过终止符或标志字节。
  function glyphCap(blob, bodyOff, category) {
    const hi = category === 10 ? OFF.glyphMaxCat10 : OFF.glyphMax;
    let cap = 0;
    while (cap < hi && bodyOff + OFF.glyph + cap < blob.length && blob[bodyOff + OFF.glyph + cap] !== 0) cap++;
    return cap;
  }

  function checksumOf(blob, bodyOff, decl) {
    let s = 0;
    for (let i = 0; i < decl - 2; i++) s = (s + blob[bodyOff + i]) & 0xffff;
    return s;
  }

  // 解析单条链记录属性。category 为 VDP 类别号（4..13）。
  function parseRecord(blob, bodyOff, category) {
    if (!blob || bodyOff < 0 || bodyOff + 0xb3 > blob.length) return null;
    const decl = u32be(blob, bodyOff + OFF.decl);
    const meta = CATEGORY_META[category] || { pps: '', spec: '', label: '记录', code: '' };
    const cap = glyphCap(blob, bodyOff, category);
    const seg = blob.subarray(bodyOff + OFF.glyph, bodyOff + OFF.glyph + cap);
    const dec = decodeGlyphs(seg);
    const guts = [];
    for (let k = 0; k < 5; k++) guts.push(blob[bodyOff + OFF.guts + k]);
    return {
      key: 'cat' + category + '@' + bodyOff,
      bodyOff, decl, category,
      checksumOff: bodyOff + decl - 2,
      checksumStored: decl >= 2 && bodyOff + decl <= blob.length ? u16be(blob, bodyOff + decl - 2) : -1,
      checksumOk: decl >= 2 && bodyOff + decl <= blob.length &&
        u16be(blob, bodyOff + decl - 2) === checksumOf(blob, bodyOff, decl),
      pps: meta.pps, spec: meta.spec, label: meta.label, code: meta.code,
      glyphCap: cap, glyphCodes: Array.from(seg),
      name: dec.text, nameEditable: cap > 0 && dec.unknown.length === 0,
      price: u16be(blob, bodyOff + OFF.price),
      hunger: blob[bodyOff + OFF.hunger],
      mood: blob[bodyOff + OFF.mood],
      guts: guts,
    };
  }

  // 从 parseArchive 的结果解析全部可编辑链记录，返回数组（按类别/记录顺序）。
  function parseArchive(blob, arch) {
    const out = [];
    if (!blob || !arch || !arch.categories) return out;
    for (const cat of arch.categories) {
      const meta = CATEGORY_META[cat.index];
      // 仅食物/点心/饰品/壁纸/服装/特殊/菜单/场景链记录有头部属性；无类别记录跳过
      if (!meta) continue;
      for (let ri = 0; ri < (cat.records || []).length; ri++) {
        const rec = cat.records[ri];
        if (!rec || typeof rec.bodyOffset !== 'number') continue;
        const parsed = parseRecord(blob, rec.bodyOffset, cat.index);
        if (!parsed) continue;
        parsed.recordIndex = ri;
        parsed.categoryName = cat.name;
        out.push(parsed);
      }
    }
    return out;
  }

  // 由素材块所属的 slot 找到其链记录属性对象（按 category + record 索引匹配）。
  function recordForSlot(records, slot) {
    if (!records || !slot || slot.section !== 'chain') return null;
    for (const r of records) {
      if (r.category === slot.category && r.recordIndex === slot.record) return r;
    }
    return null;
  }

  /**
   * 把 edits 写回 blob 中单条链记录并原地重算末尾校验和（不改变记录长度）。
   * edits: { name?, price?, hunger?, mood?, guts? }
   *   - name：经 GlyphTable 编码写回 +0x5E 起的 cap 字节（不足补 0，绝不越过终止符/标志）
   *   - price/hunger/mood/guts：按各自范围 clamp 后写入
   * 返回 { ok, changed, error }。
   */
  function writeRecord(blob, rec, edits) {
    if (!blob || !rec) return { ok: false, error: '无记录' };
    const b = rec.bodyOff;
    if (b < 0 || b + 0xb3 > blob.length) return { ok: false, error: '记录越界' };
    const decl = u32be(blob, b + OFF.decl);
    if (decl < 0xb3 || b + decl > blob.length) return { ok: false, error: '记录数据无效' };
    edits = edits || {};
    let changed = false;

    if (edits.name !== undefined && edits.name !== null) {
      if (!rec.nameEditable) return { ok: false, error: '该记录的显示名不支持编辑' };
      let codes;
      try { codes = encodeGlyphs(edits.name); }
      catch (e) { return { ok: false, error: e.message }; }
      if (codes.length > rec.glyphCap) {
        return { ok: false, error: '显示名过长（可用 ' + rec.glyphCap + ' 字符，实际 ' + codes.length + '）' };
      }
      for (let i = 0; i < rec.glyphCap; i++) {
        const v = i < codes.length ? codes[i] : 0;
        if (blob[b + OFF.glyph + i] !== v) { blob[b + OFF.glyph + i] = v; changed = true; }
      }
    }
    function set8(off, val, lo, hi) {
      const v = clamp(Number(val), lo, hi);
      if (isFinite(v) && blob[b + off] !== v) { blob[b + off] = v; changed = true; }
    }
    if (edits.price !== undefined && edits.price !== null) {
      const v = clamp(Number(edits.price), PRICE_MIN, PRICE_MAX);
      if (isFinite(v) && u16be(blob, b + OFF.price) !== v) { putU16be(blob, b + OFF.price, v); changed = true; }
    }
    if (edits.hunger !== undefined && edits.hunger !== null) set8(OFF.hunger, edits.hunger, HUNGER_MIN, HUNGER_MAX);
    if (edits.mood !== undefined && edits.mood !== null) set8(OFF.mood, edits.mood, MOOD_MIN, MOOD_MAX);
    if (edits.guts && typeof edits.guts === 'object') {
      for (let k = 0; k < 5; k++) {
        const val = Array.isArray(edits.guts) ? edits.guts[k] : edits.guts[GUTS_KEYS[k]];
        if (val === undefined || val === null) continue;
        set8(OFF.guts + k, val, GUTS_MIN, GUTS_MAX);
      }
    }
    if (changed) putU16be(blob, b + decl - 2, checksumOf(blob, b, decl));
    return { ok: true, changed };
  }

  return {
    GUTS_KEYS, GUTS_LABELS, GUTS_MIN, GUTS_MAX,
    HUNGER_MIN, HUNGER_MAX, MOOD_MIN, MOOD_MAX, PRICE_MIN, PRICE_MAX,
    CATEGORY_META, OFF,
    u16be, u32be, putU16be, putU32be, clamp,
    checksumOf, decodeGlyphs, encodeGlyphs, glyphCap,
    parseRecord, parseArchive, recordForSlot, writeRecord,
  };
});
