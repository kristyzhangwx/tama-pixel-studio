// persona-archive.js — VDP blob 的「TAMAGO 记录树」档案解析（隐式槽位约定的显式版本）
//
// 依据（docs/research/vdp-archive-format.md、vdp-status.md §124）：
//   blob = 头部(0x0..0x1104，含指针/文本/类别计数表) + 根记录(0x1002) + [第二根记录] + 记录链
//   - 根记录：固定 28 槽模板（角色帧 13 / 成人立绘 2 / 服装A 5 / 服装B 2 / 配饰小 3 / 配饰大 1 / 备用 2）
//   - 记录链：每条记录 [u16 bodyLen][TAMAGO 头 0x102][条目表/复合数据]；头部 0xf24..0xf37 的
//     10 个 u16 计数把记录链按 4,5,...,13 类别顺序切开（固件 0x2523b2c / 0x2523c80 / 0x2524238）
//   - 标准图像记录：条目 = [u16 sz][w][h][c][00 01 FF][palette 2c][pixels ceil(w*h/2)][pad]
//   - 类别 8（配饰组）：raw 记录 = 头部 + 960 字节数据 + 尾部 4 个标准槽（3×配饰小 + 1×配饰大）
//   - 类别 10（场景/游戏数据）：raw 记录 = S1C33 小游戏代码/数据 + 若干内嵌图像（无长度前缀，
//     格式 [w][h][c][00 01 FF][palette][pixels]；含 128×72 游戏背景、场景小物/角色帧等）。
//     类别 10 记录头 +0x4E..+0x4F=94 02（可执行程序），128×72 内嵌图是小游戏背景，不是房间壁纸；
//     真正的房间壁纸在类别 13（bg，标准槽 [u16 sz][w][h][c][00 01 FF]...）。
//     内嵌图布局不统一：连续紧排 / 4 字节对齐 / 中间隔脚本数据都可能，故按记录内
//     所有合法槽头顺序收集（不假设固定步长），并对 c<16 做严格像素索引校验防假槽头。
//   - 类别 4 极少数卡（keropyontchi）有 URL/宣传 raw 记录，尾部同样是标准槽（3×24×24 食物帧）
//   - 前导记录区（u32@0x12>0）：2 条额外记录（[1:E] 与 [3:E,E,24×24]）
//
// 与扫描器 scanBlobBlocks 对齐：slotByOffset 的 key 就是扫描器给出的 offset
// （标准槽 = 槽头 sz 处；无前缀内嵌图 = 真槽头 w 前 2 字节，即 anchor-5），可直接按 offset 匹配。
// 扫描器仍有两类已知偏差：① 漏扫前 2 字节非 0 且偏离理论长度的内嵌图（38 槽，多为 128×72 游戏背景）；
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.PS = root.PS || {};
    root.PS.VdpArchive = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const ROOT_TAMAGO = 0x1002;
  const HEADER_LEN = 0x1104;

  const CATEGORY_DEFS = [
    { index: 4, key: 'foodA', name: '食物组A' },
    { index: 5, key: 'foodB', name: '食物组B' },
    { index: 6, key: 'special', name: '特殊图组' },
    { index: 7, key: 'menu', name: '菜单组' },
    { index: 8, key: 'accessories', name: '配饰组' },
    { index: 9, key: 'clothesSet', name: '服装套装组' },
    { index: 10, key: 'scene', name: '场景数据' },
    { index: 11, key: 'unused11', name: '未用11' },
    { index: 12, key: 'unused12', name: '未用12' },
    { index: 13, key: 'walls', name: '壁纸组' }
  ];

  const ROOT_ROLES = [
    { from: 0, to: 12, role: '角色帧', key: 'frame' },
    { from: 13, to: 14, role: '成人立绘', key: 'adult' },
    { from: 15, to: 19, role: '服装A', key: 'clothesA' },
    { from: 20, to: 21, role: '服装B', key: 'clothesB' },
    { from: 22, to: 24, role: '配饰小', key: 'accSmall' },
    { from: 25, to: 25, role: '配饰大', key: 'accBig' },
    { from: 26, to: 27, role: '备用', key: 'reserved' }
  ];

  const MAGIC = [0x54, 0x41, 0x4d, 0x41, 0x47, 0x4f]; // "TAMAGO"
  const ANCHOR = [0x00, 0x01, 0xff];

  function r16(a, o) { return (a[o] << 8) | a[o + 1]; }
  function r32(a, o) { return ((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0; }
  function isMagic(a, o) {
    if (o < 0 || o + 6 > a.length) return false;
    for (let i = 0; i < 6; i++) if (a[o + i] !== MAGIC[i]) return false;
    return true;
  }
  function isAnchor(a, o) {
    return o >= 0 && o + 3 <= a.length &&
      a[o] === ANCHOR[0] && a[o + 1] === ANCHOR[1] && a[o + 2] === ANCHOR[2];
  }
  function indexMagic(a, from, to) {
    for (let i = from; i + 6 <= to; i++) {
      if (a[i] === MAGIC[0] && isMagic(a, i)) return i;
    }
    return -1;
  }
  function align4(n) { return (n + 3) & ~3; }
  function pixBytes(w, h) { return Math.ceil(w * h / 2); }
  function validDims(w, h, c) {
    return w >= 1 && h >= 1 && w <= 128 && h <= 128 && c >= 1 && c <= 16;
  }
  // 像素 nibble 全 < c 校验（仅 pal0 != 0x07e0 且 c<16 时用；与 scanBlobBlocks 的误报过滤一致）
  function pixelsValid(a, palOff, pixOff, w, h, c) {
    const pal0 = (a[palOff] << 8) | a[palOff + 1];
    if (pal0 === 0x07e0 || c >= 16) return true;
    const n = w * h;
    for (let p = 0; p < n; p++) {
      const b = a[pixOff + (p >> 1)];
      const v = (p & 1) ? (b >> 4) : (b & 0x0f);
      if (v >= c) return false;
    }
    return true;
  }
  function rootRoleOf(slot) {
    for (const r of ROOT_ROLES) if (slot >= r.from && slot <= r.to) return r;
    return { role: '未知', key: 'unknown' };
  }

  // ---- 标准条目表（记录头 +0x102 起，每个 [u16 sz][w][h][c][00 01 FF]...）----
  function readEntry(a, off, limit) {
    if (off + 8 > limit) return null;
    if (!isAnchor(a, off + 5)) return null;
    const sz = r16(a, off);
    const w = a[off + 2], h = a[off + 3], c = a[off + 4];
    if (!validDims(w, h, c)) return null;
    const total = sz + 2;
    if (total < 8 + 2 * c + pixBytes(w, h)) return null;
    if (off + total > limit) return null;
    return { offset: off, sz, width: w, height: h, colors: c, total };
  }
  function walkEntries(a, hdrOff, count, limit) {
    let ep = hdrOff + 0x102;
    const out = [];
    for (let i = 0; i < count; i++) {
      const e = readEntry(a, ep, limit);
      if (!e) return null;
      out.push({ offset: e.offset, sz: e.sz, width: e.width, height: e.height, colors: e.colors });
      ep += e.total;
      if (ep > limit) return null;
    }
    return out;
  }

  function parseRecordAtBody(a, bodyOff, limit) {
    if (!isMagic(a, bodyOff)) return null;
    const count = r16(a, bodyOff + 0x100);
    const entries = walkEntries(a, bodyOff, count, limit);
    return { kind: entries ? 'img' : 'raw', count, entries: entries || [] };
  }

  function parseRootRecord(a, bodyOff) {
    const rec = parseRecordAtBody(a, bodyOff, a.length);
    if (!rec || rec.count !== 28 || rec.kind !== 'img') return null;
    const entries = rec.entries.map((e, i) => {
      const r = rootRoleOf(i);
      return Object.assign({}, e, {
        slot: i,
        section: 'root',
        category: 'root',
        categoryName: '根记录',
        categoryKey: 'root',
        record: null,
        entryIndex: i,
        role: r.role,
        roleKey: r.key,
        ordinal: i - r.from,
        empty: e.width === 2 && e.height === 2
      });
    });
    return { bodyOffset: bodyOff, count: 28, entries };
  }

  // ---- raw 记录 1：尾部标准槽链（类别8 配饰组 / keropyontchi 特殊类别4）----
  function standardSlotOk(a, s, limit) {
    if (s < 0 || s + 8 > limit) return null;
    if (!isAnchor(a, s + 5)) return null;
    const sz = r16(a, s), w = a[s + 2], h = a[s + 3], c = a[s + 4];
    if (!validDims(w, h, c)) return null;
    const total = sz + 2;
    if (total < 8 + 2 * c + pixBytes(w, h)) return null;
    if (s + total > limit) return null;
    const palOff = s + 8;
    const pixOff = palOff + 2 * c;
    if (!pixelsValid(a, palOff, pixOff, w, h, c)) return null;
    return { offset: s, sz, width: w, height: h, colors: c, total };
  }
  function findTrailingStandardSlots(a, bodyOff, recEnd) {
    let best = null;
    const lo = bodyOff + 0x102;
    for (let s = lo; s + 8 <= recEnd; s++) {
      const first = standardSlotOk(a, s, recEnd);
      if (!first) continue;
      let q = s, list = [];
      while (q + 8 <= recEnd) {
        const e = standardSlotOk(a, q, recEnd);
        if (!e) break;
        list.push({ offset: e.offset, sz: e.sz, width: e.width, height: e.height, colors: e.colors });
        q += e.total;
      }
      if (!list.length) continue;
      const gap = recEnd - q;
      if (gap < 0 || gap > 12) continue;
      if (!best || list.length > best.length) best = list;
    }
    return best || [];
  }

  // ---- raw 记录 2：内嵌无前缀图像包（类别10 场景数据）----
  // 槽头 = [w][h][c][00 01 FF][palette 2c][pixels]，无 u16 长度前缀；
  // 扫描器给出的 offset = 真槽头 - 2（scanBlobBlocks 按 anchor-5 反推），这里保持一致。
  // 布局不统一：有的卡内嵌图连续紧排，有的按 4 字节对齐，有的中间隔着场景脚本/数据
  // （如 128×72 壁纸在前、场景小图在后，中间是大段脚本）。因此按「记录内全部合法槽头、
  // 顺序贪心取不重叠」收集，而不假设固定步长或连续链。
  // 像素校验不再因 palette[0]===0x07e0 跳过：实测合法内嵌图在 c<16 时像素也全部 < c，
  // 严格校验可排掉数据区里偶然拼出的假槽头（例如 keropyontchi 类别4 记录里的重叠假块）。
  function embeddedHeader(a, s, limit) {
    if (s + 6 > limit) return null;
    if (!isAnchor(a, s + 3)) return null;
    const w = a[s], h = a[s + 1], c = a[s + 2];
    if (!validDims(w, h, c)) return null;
    if (w <= 2 && h <= 2) return null;
    const total = 6 + 2 * c + pixBytes(w, h);
    if (s + total > limit) return null;
    if (c < 16) {
      const pixOff = s + 6 + 2 * c;
      const n = w * h;
      for (let p = 0; p < n; p++) {
        const b = a[pixOff + (p >> 1)];
        const v = (p & 1) ? (b >> 4) : (b & 0x0f);
        if (v >= c) return null;
      }
    }
    return { trueOffset: s, w, h, c, total };
  }
  function findEmbeddedPack(a, bodyOff, recEnd) {
    const out = [];
    const lo = bodyOff + 0x102;
    let guardEnd = lo;
    for (let s = lo; s + 6 <= recEnd; s++) {
      if (s < guardEnd) continue;
      if (!isAnchor(a, s + 3)) continue;
      const e = embeddedHeader(a, s, recEnd);
      if (!e) continue;
      out.push({ offset: s - 2, trueOffset: s, width: e.w, height: e.h, colors: e.c, total: e.total });
      guardEnd = s + e.total;
      s = guardEnd - 1;
    }
    return out;
  }

  /**
   * 解析一张卡的 blob。
   * @param {Uint8Array|Buffer} buf
   */
  function parseArchive(buf) {
    const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    if (a.length < HEADER_LEN) throw new Error('blob too small');
    const header = {
      magic: String.fromCharCode.apply(null, Array.prototype.slice.call(a, 0x1000, 0x1008)),
      version: r16(a, 0),
      charCount: r16(a, 0x1a),
      offset12: r32(a, 0x12),
      offset16: r32(a, 0x16),
      offsetF1c: r32(a, 0xf1c),
      offsetF20: r32(a, 0xf20),
      categoryCounts: []
    };
    header.extraLen = header.offset12;
    header.chainBaseOff = header.offset16;
    for (let i = 0; i < 10; i++) header.categoryCounts.push(r16(a, 0xf24 + 2 * i));

    // ---- 根记录 ----
    const roots = [];
    const first = parseRootRecord(a, ROOT_TAMAGO);
    if (!first) throw new Error('root record not found at 0x1002');
    roots.push(first);
    if (header.charCount > 1) {
      let idx = ROOT_TAMAGO + 6;
      while (roots.length < header.charCount) {
        idx = indexMagic(a, idx, Math.min(a.length, 0x10000));
        if (idx < 0) break;
        const r = parseRootRecord(a, idx);
        if (r) roots.push(r);
        idx += 6;
      }
    }

    // ---- 前导记录区 & 记录链范围 ----
    const chainBase = 0x1000 + header.offset16;
    const chainStart = chainBase + header.offset12;

    const extraRecords = [];
    if (header.offset12 > 0) {
      let idx = chainBase;
      let ri = 0;
      while (true) {
        idx = indexMagic(a, idx, chainStart);
        if (idx < 0) break;
        const rec = parseRecordAtBody(a, idx, chainStart);
        if (rec && rec.kind === 'img') {
          const entries = rec.entries.map((e, i) => Object.assign({}, e, {
            section: 'extra', category: 'extra', categoryName: '前导记录', categoryKey: 'extra',
            record: ri, entryIndex: i, role: '前导图标', roleKey: 'extraIcon', ordinal: i,
            empty: e.width === 2 && e.height === 2
          }));
          extraRecords.push({ bodyOffset: idx, kind: 'img', count: rec.count, entries: entries });
          ri++;
        }
        idx += 6;
      }
    }

    // ---- 记录链 ----
    const chain = [];
    let p = chainStart;
    while (p + 4 < a.length) {
      const len = r16(a, p);
      if (len === 0) break;
      const bodyOff = p + 2;
      const recEnd = Math.min(a.length, p + len + 2);
      const parsed = parseRecordAtBody(a, bodyOff, recEnd);
      chain.push({
        prefixOffset: p,
        bodyOffset: bodyOff,
        len: len,
        recEnd: recEnd,
        kind: parsed ? parsed.kind : 'notT',
        count: parsed ? parsed.count : 0,
        entries: parsed ? parsed.entries : []
      });
      p = recEnd;
    }

    const categories = [];
    const slotByOffset = new Map();
    let ci = 0;
    for (const def of CATEGORY_DEFS) {
      const count = header.categoryCounts[def.index - 4];
      const records = chain.slice(ci, ci + count);
      ci += count;
      const cat = {
        index: def.index,
        key: def.key,
        name: def.name,
        count: count,
        records: []
      };
      records.forEach((rec, ri) => {
        const entriesOut = [];
        const makeMeta = (e, ei, role, roleKey, ordinal) => ({
          offset: e.offset, sz: e.sz, width: e.width, height: e.height, colors: e.colors,
          section: 'chain', category: def.index, categoryName: def.name, categoryKey: def.key,
          record: ri, entryIndex: ei, role: role, roleKey: roleKey, ordinal: ordinal,
          empty: e.width === 2 && e.height === 2
        });
        if (rec.kind === 'img') {
          rec.entries.forEach((e, ei) => {
            let role = def.name, roleKey = def.key, ordinal = ei;
            if (def.index === 7) {
              if (ei < 2) { role = '菜单栏'; roleKey = 'menuBanner'; }
              else { role = '菜单图标'; roleKey = 'menuIcon'; ordinal = ei - 2; }
            } else if (def.index === 6) {
              role = '特殊图'; roleKey = 'special';
            } else if (def.index === 13) {
              role = '壁纸'; roleKey = 'wall';
            } else if (def.index === 9) {
              role = '服装套装'; roleKey = 'clothesSet';
            } else if (def.index === 4) {
              role = '食物/零食帧'; roleKey = 'foodA';
            } else if (def.index === 5) {
              role = '食物/点心帧'; roleKey = 'foodB';
            }
            const meta = makeMeta(e, ei, role, roleKey, ordinal);
            entriesOut.push(meta);
            slotByOffset.set(e.offset, meta);
          });
        } else if (def.index === 8 && rec.kind === 'raw') {
          // 配饰组：尾部 4 个标准槽（3×配饰小 + 1×配饰大，尺寸随角色比例变化）
          const slots = findTrailingStandardSlots(a, rec.bodyOffset, rec.recEnd);
          rec.subtype = 'accessories';
          rec.dataByteCount = r16(a, rec.bodyOffset + 0x100);
          slots.forEach((e, ei) => {
            const isBig = ei >= 3;
            const meta = Object.assign(makeMeta(e, ei, isBig ? '配饰大' : '配饰小', isBig ? 'accBig' : 'accSmall', isBig ? 0 : ei), {
              iconKind: 'accessory'
            });
            entriesOut.push(meta);
            slotByOffset.set(e.offset, meta);
          });
        } else if (def.index === 10 && rec.kind === 'raw') {
          // 场景数据：脚本/数据 + 内嵌对齐图像包
          const imgs = findEmbeddedPack(a, rec.bodyOffset, rec.recEnd);
          rec.subtype = 'scenePack';
          imgs.forEach((im, ei) => {
            let role = '场景素材', roleKey = 'sceneSprite';
            if (im.width === 128 && im.height === 72) { role = '游戏背景(内嵌)'; roleKey = 'gameBg'; }
            else if ((im.width === 30 && im.height === 36) || (im.width === 36 && im.height === 30)) {
              role = '角色帧(场景内嵌)'; roleKey = 'sceneFrame';
            }
            const meta = {
              offset: im.offset, sz: 0, width: im.width, height: im.height, colors: im.colors,
              section: 'chain', category: 10, categoryName: def.name, categoryKey: def.key,
              record: ri, entryIndex: ei, role: role, roleKey: roleKey, ordinal: ei,
              empty: false, embedded: true, trueOffset: im.trueOffset
            };
            entriesOut.push(meta);
            slotByOffset.set(im.offset, meta);
          });
        } else if (def.index === 4 && rec.kind === 'raw') {
          // 极少数卡的宣传/URL 记录：尾部标准槽（3×24×24 食物帧）
          const slots = findTrailingStandardSlots(a, rec.bodyOffset, rec.recEnd);
          rec.subtype = 'promoUrl';
          slots.forEach((e, ei) => {
            const meta = makeMeta(e, ei, '食物/零食帧', 'foodA', ei);
            entriesOut.push(meta);
            slotByOffset.set(e.offset, meta);
          });
        }
        cat.records.push({
          prefixOffset: rec.prefixOffset,
          bodyOffset: rec.bodyOffset,
          len: rec.len,
          kind: rec.kind,
          count: rec.count,
          subtype: rec.subtype || null,
          dataByteCount: rec.dataByteCount || null,
          entries: entriesOut
        });
      });
      categories.push(cat);
    }

    roots.forEach((r, ri) => r.entries.forEach((e) => {
      e.charIndex = ri;
      slotByOffset.set(e.offset, e);
    }));
    extraRecords.forEach((r) => r.entries.forEach((e) => slotByOffset.set(e.offset, e)));

    const chainCount = chain.length;
    const sumCounts = header.categoryCounts.reduce((x, y) => x + y, 0);
    const mappedNonEmpty = Array.from(slotByOffset.values()).filter((s) => !s.empty).length;
    const summary = {
      blobLength: a.length,
      charCount: header.charCount,
      rootCount: roots.length,
      extraRecordCount: extraRecords.length,
      chainRecordCount: chainCount,
      countsSum: sumCounts,
      countsMatch: chainCount === sumCounts,
      mappedSlots: slotByOffset.size,
      mappedNonEmpty: mappedNonEmpty,
      categoryRecordCounts: CATEGORY_DEFS.map((d, i) => ({ index: d.index, key: d.key, name: d.name, count: header.categoryCounts[i] }))
    };

    return {
      header: header, roots: roots, extraRecords: extraRecords, chain: chain,
      categories: categories, slotByOffset: slotByOffset, summary: summary
    };
  }

  // ---- 类别 8 饰品记录自带的叠加坐标表 ----
  // record[0x4e] == 0x81 时，+0x102 起 4 组（层型-1）× 14 帧 × 2 字节 raw (x, y)，相对
  // 角色锚点 (0x40, 0x32) 即偏移 dx = x - 0x40、dy = y - 0x32。记录过短/无标志返回无表。
  const ACCESSORY_TABLE_OFFSET = 0x102;
  const ACCESSORY_TABLE_GROUPS = 4;
  const ACCESSORY_TABLE_FRAMES = 14;
  const ACCESSORY_TABLE_BYTES = ACCESSORY_TABLE_GROUPS * ACCESSORY_TABLE_FRAMES * 2;
  const ACCESSORY_ANCHOR_X = 0x40;
  const ACCESSORY_ANCHOR_Y = 0x32;

  function extractAccessoryOffsets(blob, record) {
    if (!blob || !record || typeof record.bodyOffset !== 'number' || record.bodyOffset < 0) {
      return { hasTable: false, offsets: null, reason: 'no-record' };
    }
    const b = record.bodyOffset;
    if (blob.length <= b + 0x4e) return { hasTable: false, offsets: null, reason: 'short' };
    if (blob[b + 0x4e] !== 0x81) return { hasTable: false, offsets: null, reason: 'flag' };
    const tableOffset = b + ACCESSORY_TABLE_OFFSET;
    if (blob.length < tableOffset + ACCESSORY_TABLE_BYTES) {
      return { hasTable: false, offsets: null, reason: 'short' };
    }
    const offsets = [];
    for (let g = 0; g < ACCESSORY_TABLE_GROUPS; g++) {
      const group = [];
      for (let f = 0; f < ACCESSORY_TABLE_FRAMES; f++) {
        const o = tableOffset + g * ACCESSORY_TABLE_FRAMES * 2 + f * 2;
        group.push([blob[o] - ACCESSORY_ANCHOR_X, blob[o + 1] - ACCESSORY_ANCHOR_Y]);
      }
      offsets.push(group);
    }
    return { hasTable: true, offsets, reason: null, tableOffset };
  }

  // Remove all category 10 (scene/game program) records from an archive blob.
  // Used when exporting VDP JPGs without game support: drops the records from
  // the chain, zeroes the category-10 count and keeps 0xF20 (chain byte length)
  // consistent. Returns a new Uint8Array (or the input when nothing to drop).
  function stripSceneRecords(buf) {
    const a = buf instanceof Uint8Array ? new Uint8Array(buf) : new Uint8Array(buf);
    let arch;
    try { arch = parseArchive(a); } catch (e) { return a; }
    if (!arch || !arch.header || !arch.summary || !arch.summary.countsMatch) return a;
    const cat10 = (arch.categories || []).find((c) => c.index === 10);
    if (!cat10 || !cat10.records || !cat10.records.length) return a;
    const drop = new Set(cat10.records.map((r) => r.prefixOffset));
    const chainStart = 0x1000 + arch.header.offset16 + arch.header.offset12;
    if (chainStart > a.length) return a;
    const prefix = new Uint8Array(chainStart);
    prefix.set(a.subarray(0, chainStart));
    const countOff = 0xf24 + 2 * (10 - 4);
    prefix[countOff] = 0;
    prefix[countOff + 1] = 0;
    const kept = [];
    for (const rec of arch.chain) {
      if (drop.has(rec.prefixOffset)) continue;
      kept.push(rec);
    }
    let chainLen = 0;
    for (const rec of kept) chainLen += rec.recEnd - rec.prefixOffset;
    const lastOrig = arch.chain.length ? arch.chain[arch.chain.length - 1] : null;
    const tailStart = lastOrig ? lastOrig.recEnd : chainStart;
    let total = prefix.length;
    for (const rec of kept) total += rec.recEnd - rec.prefixOffset;
    if (tailStart < a.length) total += a.length - tailStart;
    const out = new Uint8Array(total);
    out.set(prefix, 0);
    let p = prefix.length;
    for (const rec of kept) {
      out.set(a.subarray(rec.prefixOffset, rec.recEnd), p);
      p += rec.recEnd - rec.prefixOffset;
    }
    if (tailStart < a.length) out.set(a.subarray(tailStart), p);
    out[0xf20] = (chainLen >>> 24) & 0xff;
    out[0xf21] = (chainLen >>> 16) & 0xff;
    out[0xf22] = (chainLen >>> 8) & 0xff;
    out[0xf23] = chainLen & 0xff;
    return out;
  }

  function w32(a, o, v) {
    a[o] = (v >>> 24) & 0xff;
    a[o + 1] = (v >>> 16) & 0xff;
    a[o + 2] = (v >>> 8) & 0xff;
    a[o + 3] = v & 0xff;
  }

  // Blank category-10 (executable game) payloads in place, keeping the record
  // chain layout byte-for-byte identical: same record lengths, offsets and 0xF20.
  // Only the 0x102-byte header (category code 94 02, name, +0xA4 entry, +0x66
  // flag, version, entry count) is kept; everything after it up to the checksum
  // is zeroed and the record checksum is recomputed. Shrinking these records
  // would shift every subsequent record's offset and corrupt the firmware's
  // fixed-offset navigation bars, so the slot is kept at its original size.
  function placeholderSceneRecords(buf) {
    const a = buf instanceof Uint8Array ? new Uint8Array(buf) : new Uint8Array(buf);
    let arch;
    try { arch = parseArchive(a); } catch (e) { return a; }
    if (!arch || !arch.header || !arch.summary || !arch.summary.countsMatch || !arch.chain) return a;
    const cat10 = (arch.categories || []).find((c) => c.index === 10);
    if (!cat10 || !cat10.records || !cat10.records.length) return a;
    const out = new Uint8Array(a);
    let changed = false;
    for (const r of cat10.records) {
      const b = r.bodyOffset;
      const u48 = Math.min(r32(a, b + 0x48), r.len); // never past this record
      if (u48 < 0x104 || b + u48 > a.length) continue;
      const dataEnd = u48 - 2; // checksum sits at u48-2..u48-1
      for (let i = b + 0x102; i < b + dataEnd; i++) out[i] = 0;
      let sum = 0;
      for (let i = b; i < b + dataEnd; i++) sum = (sum + out[i]) & 0xffff;
      out[b + dataEnd] = (sum >>> 8) & 0xff;
      out[b + dataEnd + 1] = sum & 0xff;
      changed = true;
    }
    return changed ? out : a;
  }

  // Drop one category-10 (executable game) record from the chain and update the
  // category-10 count and 0xF20, producing the same layout as a native single-
  // game card (official c10=1 cards all carry exactly one such record). The
  // firmware walks the chain by category counts, not fixed absolute offsets, so
  // keeping count/sum consistent is sufficient. Callers should follow this with
  // repairRecords to recompute checksums.
  function dropSceneRecord(buf, index) {
    const a = buf instanceof Uint8Array ? new Uint8Array(buf) : new Uint8Array(buf);
    let arch;
    try { arch = parseArchive(a); } catch (e) { return a; }
    if (!arch || !arch.header || !arch.summary || !arch.summary.countsMatch || !arch.chain) return a;
    const cat10 = (arch.categories || []).find((c) => c.index === 10);
    if (!cat10 || !cat10.records || cat10.records.length < 2) return a;
    const idx = (index == null ? cat10.records.length - 1 : index) | 0;
    if (idx < 0 || idx >= cat10.records.length) return a;
    const drop = cat10.records[idx].prefixOffset;
    const chainStart = 0x1000 + arch.header.offset16 + arch.header.offset12;
    if (chainStart > a.length) return a;
    const prefix = new Uint8Array(chainStart);
    prefix.set(a.subarray(0, chainStart));
    const countOff = 0xf24 + 2 * (10 - 4);
    const newCount = cat10.records.length - 1;
    prefix[countOff] = (newCount >>> 8) & 0xff;
    prefix[countOff + 1] = newCount & 0xff;
    const kept = arch.chain.filter((r) => r.prefixOffset !== drop);
    const lastOrig = arch.chain.length ? arch.chain[arch.chain.length - 1] : null;
    const tailStart = lastOrig ? lastOrig.recEnd : chainStart;
    const tail = tailStart < a.length ? a.subarray(tailStart) : new Uint8Array(0);
    let chainLen = 0;
    for (const r of kept) chainLen += r.recEnd - r.prefixOffset;
    const out = new Uint8Array(prefix.length + chainLen + tail.length);
    out.set(prefix, 0);
    let p = prefix.length;
    for (const r of kept) { out.set(a.subarray(r.prefixOffset, r.recEnd), p); p += r.recEnd - r.prefixOffset; }
    if (tail.length) out.set(tail, p);
    w32(out, 0xf20, out.length - chainStart);
    return out;
  }

  return {
    parseArchive: parseArchive,
    stripSceneRecords: stripSceneRecords,
    placeholderSceneRecords: placeholderSceneRecords,
    dropSceneRecord: dropSceneRecord,
    extractAccessoryOffsets: extractAccessoryOffsets,
    CATEGORY_DEFS: CATEGORY_DEFS,
    ROOT_ROLES: ROOT_ROLES,
    rootRoleOf: rootRoleOf,
    ACCESSORY_TABLE_OFFSET: ACCESSORY_TABLE_OFFSET,
    ACCESSORY_TABLE_GROUPS: ACCESSORY_TABLE_GROUPS,
    ACCESSORY_TABLE_FRAMES: ACCESSORY_TABLE_FRAMES,
    ACCESSORY_TABLE_BYTES: ACCESSORY_TABLE_BYTES,
    ACCESSORY_ANCHOR_X: ACCESSORY_ANCHOR_X,
    ACCESSORY_ANCHOR_Y: ACCESSORY_ANCHOR_Y
  };
});
