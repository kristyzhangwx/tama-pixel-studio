// persona-record-builder.js — 生成可插入 VDP 记录链的新记录（食物 / 零食 / 玩具 / 饰品 / 壁纸）。
//
// 记录体布局与现有官方记录一致：
//   body = [0x4C TAMAGO 头][sprite prefix][标准图像槽...][2B 校验和][对齐填充]
//   u32@+0x48 = 数据 + 校验和长度（不含对齐填充），记录链前缀 u16 = body 对齐后长度。
// 新记录先作为设计器里的虚拟块编辑，导出时由本模块生成字节并插入链中。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(root);
  else {
    root.PS = root.PS || {};
    root.PS.VdpRecordBuilder = factory(root);
  }
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
  'use strict';

  function ps() {
    return (root && root.PS) || (typeof globalThis !== 'undefined' && globalThis.PS) || {};
  }

  const SPECS = {
    4: {
      category: 4, key: 'food', group: 'food', label: '食物', pps: 'gh',
      template: 'food', kind: 'img', defaultName: 'NEW FOOD',
      frames: [[24, 24], [24, 24], [24, 24]],
      defaults: { price: 0, hunger: 1, mood: 0, guts: [0, 0, 0, 0, 0] },
    },
    5: {
      category: 5, key: 'snack', group: 'snack', label: '零食', pps: 'oy',
      template: 'snack', kind: 'img', defaultName: 'NEW SNACK',
      frames: [[24, 24], [24, 24], [24, 24]],
      defaults: { price: 0, hunger: 0, mood: 10, guts: [0, 0, 0, 0, 0] },
    },
    6: {
      category: 6, key: 'toy', group: 'toy', label: '玩具', pps: '',
      template: 'toy', kind: 'img', defaultName: 'NEW TOY',
      frames: [[32, 30]],
      defaults: { price: 0, hunger: 0, mood: 0, guts: [0, 0, 0, 0, 0] },
    },
    8: {
      category: 8, key: 'accessory', group: 'accessory', label: '饰品', pps: 'ac',
      template: 'accessory', kind: 'raw', defaultName: 'NEW ACC',
      frames: [[30, 20], [30, 20], [30, 20], [44, 30]],
      defaults: { price: 0, hunger: 0, mood: 0, guts: [0, 0, 0, 0, 0] },
    },
    13: {
      category: 13, key: 'wall', group: 'wall', label: '壁纸', pps: 'bg',
      template: 'wallpaper', kind: 'img', defaultName: 'NEW WALL',
      frames: [[128, 72]],
      defaults: { price: 0, hunger: 0, mood: 0, guts: [0, 0, 0, 0, 0] },
    },
  };

  function putU16BE(a, o, v) { a[o] = (v >> 8) & 0xff; a[o + 1] = v & 0xff; }
  function putU32BE(a, o, v) {
    a[o] = (v >>> 24) & 0xff; a[o + 1] = (v >>> 16) & 0xff;
    a[o + 2] = (v >>> 8) & 0xff; a[o + 3] = v & 0xff;
  }
  function readU16BE(a, o) { return (a[o] << 8) | a[o + 1]; }
  function readU32BE(a, o) {
    return ((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0;
  }
  function clampInt(v, lo, hi) {
    const n = Math.round(Number(v));
    if (!isFinite(n)) return lo;
    return Math.max(lo, Math.min(hi, n));
  }
  function blankPalette() {
    const pal = new Array(16).fill(0xffff);
    pal[0] = 0x07e0; // 透明色哨兵（与现有槽位/扫描器约定一致）
    return pal;
  }
  function blankFrame(w, h) {
    return {
      w: w, h: h, c: 16,
      pal565: blankPalette(),
      pixels: new Uint8Array(w * h),
    };
  }

  function defaultDescriptor(category, id, key) {
    const s = SPECS[category];
    if (!s) return null;
    return {
      key: key || ('new_' + category + '_' + Date.now().toString(36)),
      category: category,
      id: (id >>> 0) & 0xffff,
      kind: s.kind,
      group: s.group,
      label: s.label,
      name: s.defaultName,
      price: s.defaults.price,
      hunger: s.defaults.hunger,
      mood: s.defaults.mood,
      guts: s.defaults.guts.slice(),
      frames: s.frames.map(function (f) { return { w: f[0], h: f[1] }; }),
    };
  }

  function collectExistingIds(blob, arch) {
    const ids = [];
    const seen = Object.create(null);
    function addId(bodyOff) {
      if (!blob || typeof bodyOff !== 'number' || bodyOff < 0 || bodyOff + 0x5c > blob.length) return;
      const id = readU16BE(blob, bodyOff + 0x5a);
      if (id > 0 && !seen[id]) { seen[id] = true; ids.push(id); }
    }
    if (arch) {
      for (const cat of (arch.categories || [])) {
        for (const rec of (cat.records || [])) addId(rec.bodyOffset);
      }
      for (const r of (arch.roots || [])) addId(r.bodyOffset);
      for (const r of (arch.extraRecords || [])) addId(r.bodyOffset);
    }
    return ids;
  }

  // 16-bit 非零唯一记录 ID；优先高段 0xE000 起，避免与常见官方/模板 ID 撞车。
  function nextRecordId(usedIds) {
    const used = Object.create(null);
    (usedIds || []).forEach(function (id) {
      const n = id & 0xffff;
      if (n) used[n] = true;
    });
    for (let id = 0xE000; id <= 0xffff; id++) if (!used[id]) return id;
    for (let id = 1; id < 0xe000; id++) if (!used[id]) return id;
    return 0;
  }

  function findFrameBlock(blocks, desc, fi) {
    if (Array.isArray(blocks)) {
      const hit = blocks.find(function (b) {
        return b && b._addedKey === desc.key && b._frameIndex === fi;
      });
      if (hit) return hit;
    }
    const f = (desc.frames && desc.frames[fi]) || { w: 24, h: 24 };
    return blankFrame(f.w || 24, f.h || 24);
  }

  function encodeDefaultName(name, fallback) {
    const RA = ps().VdpRecordAttrs;
    if (RA && typeof RA.encodeGlyphs === 'function') {
      try {
        const codes = RA.encodeGlyphs(name || fallback);
        if (codes.length && codes.length <= 9) return codes;
      } catch (e) { /* 使用默认名 */ }
      try { return RA.encodeGlyphs(fallback); } catch (e2) { /* ignore */ }
    }
    return [];
  }

  // 生成单条链记录（完整 [u16 total][body]），可直接拼进记录链。
  function buildRecordChunk(desc, blocks) {
    if (!desc || !SPECS[desc.category]) throw new Error('未知的新记录类别');
    const spec = SPECS[desc.category];
    const PS = ps();
    const SE = PS.spriteEncoder;
    const tpl = SE && SE.TEMPLATES && SE.TEMPLATES[spec.template];
    // 壁纸模板在 standalone 资源里把 prefix(182B) 与首个槽头(8B) 合一成 190B header；
    // VDP 记录体只需要前 182B prefix，槽位由下方按 frames 重新生成。
    const tplPrefix = tpl ? (tpl.prefix || (tpl.header ? tpl.header.slice(0, 0xb6) : null)) : null;
    if (!tpl || !tplPrefix) throw new Error('缺少 ' + spec.template + ' 记录模板');
    const PAL16 = PS.VdpPalette16;
    if (!PAL16 || typeof PAL16.makeStdSlot !== 'function') throw new Error('缺少标准槽构造函数');
    const RA = PS.VdpRecordAttrs;
    if (!RA) throw new Error('缺少记录属性模块');

    // 1) 0x4C TAMAGO 头（magic + 保留区全 0，长度字段最后填）
    const header = new Uint8Array(0x4c);
    'TAMAGO'.split('').forEach(function (ch, i) { header[i] = ch.charCodeAt(0); });

    // 2) sprite prefix（固定在 TAMAGO 头之后；各字段按绝对 body 偏移覆盖）
    const prefix = new Uint8Array(tplPrefix);

    // 3) 标准图像槽
    const slotList = [];
    const frames = desc.frames || spec.frames;
    for (let fi = 0; fi < frames.length; fi++) {
      const frame = findFrameBlock(blocks, desc, fi);
      const w = frame.w | 0, h = frame.h | 0;
      const src = {
        w: w, h: h,
        c: 16,
        pal565: (frame.pal565 && frame.pal565.length) ? frame.pal565 : blankPalette(),
        pixels: frame.pixels || new Uint8Array(w * h),
      };
      slotList.push(PAL16.makeStdSlot(src));
    }

    let slotsLen = 0;
    for (const s of slotList) slotsLen += s.length;
    let fixedLen = 0x4c + prefix.length + slotsLen;
    // 饰品是 raw 记录：repairRecords 按 body.length-2 作为数据末，因此必须让内容长度
    // 本身 4 字节对齐，保证校验和正好位于内容之后且不被后续修复吃掉。
    if (spec.kind === 'raw') fixedLen += (4 - (fixedLen % 4)) % 4;

    const content = new Uint8Array(fixedLen);
    content.set(header, 0);
    content.set(prefix, 0x4c);
    let pos = 0x4c + prefix.length;
    for (const s of slotList) { content.set(s, pos); pos += s.length; }

    // 4) 记录属性字段（绝对 body 偏移）
    putU16BE(content, 0x5a, desc.id & 0xffff);
    const codes = encodeDefaultName(desc.name, spec.defaultName);
    for (let i = 0; i < 9; i++) content[0x5e + i] = i < codes.length ? (codes[i] & 0xff) : 0;
    putU16BE(content, 0x6c, clampInt(desc.price, 0, 65535));
    content[0x70] = clampInt(desc.hunger, 0, 6);
    content[0x71] = clampInt(desc.mood, 0, 100);
    for (let i = 0; i < 5; i++) content[0xae + i] = clampInt(desc.guts && desc.guts[i], 0, 9);

    if (spec.kind === 'img') {
      // 标准 img 记录：+0x100 是条目数；偏移 0x100 在 prefix 内（0x4C + 0xB4）
      putU16BE(content, 0x100, frames.length);
    }

    // 5) 数据长度 / 校验和 / 对齐
    const dataLen = content.length;
    const need = dataLen + 2;
    let total = need;
    while ((total & 3) !== 2) total++; // prefix(2) + total ≡ 0 (mod 4)
    const body = new Uint8Array(total);
    body.set(content, 0);
    putU32BE(body, 0x48, need);
    let sum = 0;
    for (let i = 0; i < dataLen; i++) sum = (sum + body[i]) & 0xffff;
    putU16BE(body, dataLen, sum);

    const chunk = new Uint8Array(2 + total);
    putU16BE(chunk, 0, total);
    chunk.set(body, 2);
    return chunk;
  }

  // 返回不含链前缀的完整对齐记录体（供外部校验 / 测试使用）
  function buildRecordBody(desc, blocks) {
    return buildRecordChunk(desc, blocks).slice(2);
  }

  function concatChunks(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Uint8Array(total);
    let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }

  // 把新增记录按类别顺序插入现有记录链，并同步头部类别计数与链长度。
  // deletedRecords 可选：{ category, recordIndex } 列表，位于原链中的这些记录不进入重建后的链。
  function insertAddedRecords(blob, arch, addedRecords, blocks, deletedRecords) {
    const list = Array.isArray(addedRecords) ? addedRecords.filter(function (r) { return r && SPECS[r.category]; }) : [];
    const delList = Array.isArray(deletedRecords)
      ? deletedRecords.filter(function (d) { return d && typeof d.category === 'number' && typeof d.recordIndex === 'number'; })
      : [];
    if (!list.length && !delList.length) return blob;
    if (!arch || !arch.header ||
        typeof arch.header.offset16 !== 'number' || typeof arch.header.offset12 !== 'number') {
      throw new Error('缺少档案结构，无法更新记录链');
    }
    const chainStart = 0x1000 + arch.header.offset16 + arch.header.offset12;
    if (chainStart > blob.length) {
      throw new Error('记录链位置无效，无法更新记录链');
    }
    // parseArchive 的 categories 记录对象不保留 recEnd，用 prefixOffset + len + 2 还原
    const recEndOf = function (rec) { return rec.prefixOffset + rec.len + 2; };
    const chainEnd = (arch.chain && arch.chain.length) ? recEndOf(arch.chain[arch.chain.length - 1]) : chainStart;
    const tail = blob.subarray(chainEnd);

    const addsByCat = new Map();
    list.forEach(function (desc) {
      if (!addsByCat.has(desc.category)) addsByCat.set(desc.category, []);
      addsByCat.get(desc.category).push(desc);
    });
    const delByCat = new Map();
    delList.forEach(function (d) {
      if (!delByCat.has(d.category)) delByCat.set(d.category, new Set());
      delByCat.get(d.category).add(d.recordIndex | 0);
    });

    const catChunks = new Map();
    for (const cat of (arch.categories || [])) {
      const delSet = delByCat.get(cat.index);
      catChunks.set(cat.index, (cat.records || []).map(function (rec, ri) {
        if (delSet && delSet.has(ri)) return null;
        return blob.subarray(rec.prefixOffset, recEndOf(rec));
      }).filter(function (c) { return !!c; }));
    }

    const chainChunks = [];
    const catOrder = [];
    for (let ci = 4; ci <= 13; ci++) {
      const existing = catChunks.get(ci) || [];
      const adds = addsByCat.get(ci) || [];
      if (existing.length || adds.length) catOrder.push(ci);
    }
    for (const ci of catOrder) {
      for (const ch of (catChunks.get(ci) || [])) chainChunks.push(ch);
      for (const desc of (addsByCat.get(ci) || [])) chainChunks.push(buildRecordChunk(desc, blocks));
    }
    const newChain = concatChunks(chainChunks);
    const oldChainLen = chainEnd - chainStart;
    const oldF20 = readU32BE(blob, 0xf20);
    const oldTotal = oldChainLen + tail.length;

    const out = new Uint8Array(chainStart + newChain.length + tail.length);
    out.set(blob.subarray(0, chainStart), 0);
    out.set(newChain, chainStart);
    out.set(tail, chainStart + newChain.length);

    // 头部类别计数（按重建后的实际链记录数写回，覆盖有新增或有删除的类别）
    const touchedCats = new Set();
    for (const ci of addsByCat.keys()) touchedCats.add(ci);
    for (const ci of delByCat.keys()) touchedCats.add(ci);
    for (const ci of touchedCats) {
      const idx = ci - 4;
      if (idx < 0 || idx >= 10) continue;
      const existingCount = (catChunks.get(ci) || []).length;
      const adds = addsByCat.get(ci) || [];
      putU16BE(out, 0xf24 + 2 * idx, existingCount + adds.length);
    }
    // 头部 0xf20：链长度（原值包含尾部时同步包含尾部）
    const newF20 = newChain.length + (oldF20 === oldTotal ? tail.length : 0);
    putU32BE(out, 0xf20, newF20);
    return out;
  }

  return {
    SPECS: SPECS,
    defaultDescriptor: defaultDescriptor,
    blankPalette: blankPalette,
    blankFrame: blankFrame,
    collectExistingIds: collectExistingIds,
    nextRecordId: nextRecordId,
    buildRecordChunk: buildRecordChunk,
    buildRecordBody: buildRecordBody,
    insertAddedRecords: insertAddedRecords,
  };
});
