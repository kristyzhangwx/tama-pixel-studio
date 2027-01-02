// persona-palette16.js — 把可编辑素材槽位统一规范为固定 16 色调色板。
//
// 设计器要求每个可改素材都显示固定 16 色：原卡调色板不足 16 色的槽位，
// 缺省项用白色占位（BGR565 = 0xFFFF），用户可在设计器里自行改色。
// 规范化的同时会重排所在记录：
//   - 根记录槽位：根槽尺寸固定且有填充余量，扩到 16 色后总长不变（仅移动本槽内像素）
//   - 记录链 img 记录（食物/零食/菜单/壁纸等）：按 [u16 sz] 槽位重排并更新记录长度
//   - 类别 8 raw 记录尾部配饰槽：保留数据前缀，重排尾部标准槽并更新记录长度
//   - 类别 10 raw 记录内嵌图（无长度前缀）：替换槽位字节，更新记录长度
//   - 无档案结构旧样本/合成样本：按扫描到的标准槽位重排整个 blob
// 不修改原输入 blob，返回新 blob 及 changed 标记。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.PS = root.PS || {};
    root.PS.VdpPalette16 = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const PAD_COLOR = 0xffff; // 白色占位（BGR565）
  const FIXED_COLORS = 16;

  function putU16BE(a, o, v) { a[o] = (v >> 8) & 0xff; a[o + 1] = v & 0xff; }
  function putU32BE(a, o, v) {
    a[o] = (v >>> 24) & 0xff; a[o + 1] = (v >>> 16) & 0xff;
    a[o + 2] = (v >>> 8) & 0xff; a[o + 3] = v & 0xff;
  }
  function readU16BE(a, o) { return (a[o] << 8) | a[o + 1]; }
  function readU32BE(a, o) {
    return ((a[o] << 24) | (a[o + 1] << 16) | (a[o + 2] << 8) | a[o + 3]) >>> 0;
  }
  function pixBytes(w, h) { return Math.ceil(w * h / 2); }

  function paddedPalette(target) {
    const out = new Array(FIXED_COLORS).fill(PAD_COLOR);
    const c = Math.min(target.c | 0, FIXED_COLORS);
    for (let k = 0; k < c; k++) out[k] = (target.pal565 && target.pal565[k]) & 0xffff;
    return out;
  }

  function writePixels(out, off, target) {
    const n = target.w * target.h;
    const bytes = Math.ceil(n / 2);
    const px = target.pixels;
    for (let i = 0; i < bytes; i++) {
      const lo = (i * 2 < n) ? (px[i * 2] & 0x0f) : 0;
      const hi = (i * 2 + 1 < n) ? (px[i * 2 + 1] & 0x0f) : 0;
      out[off + i] = (hi << 4) | lo;
    }
  }

  function minStdTotal(target) {
    return 8 + 2 * FIXED_COLORS + pixBytes(target.w, target.h);
  }

  // 标准槽：[u16 sz][w][h][c=16][00 01 FF][palette 32B][pixels][pad]
  function makeStdSlot(target, wantedTotal) {
    const minTotal = minStdTotal(target);
    const total = (wantedTotal && wantedTotal >= minTotal) ? wantedTotal : (minTotal + (minTotal & 1));
    const out = new Uint8Array(total);
    putU16BE(out, 0, total - 2);
    out[2] = target.w & 0xff;
    out[3] = target.h & 0xff;
    out[4] = FIXED_COLORS;
    out[5] = 0x00; out[6] = 0x01; out[7] = 0xff;
    const pal = paddedPalette(target);
    for (let k = 0; k < FIXED_COLORS; k++) putU16BE(out, 8 + k * 2, pal[k]);
    writePixels(out, 8 + 2 * FIXED_COLORS, target);
    return out;
  }

  // 内嵌槽（无 sz 前缀）：[w][h][c=16][00 01 FF][palette 32B][pixels]
  function makeEmbeddedSlot(target) {
    const total = 6 + 2 * FIXED_COLORS + pixBytes(target.w, target.h);
    const out = new Uint8Array(total);
    out[0] = target.w & 0xff;
    out[1] = target.h & 0xff;
    out[2] = FIXED_COLORS;
    out[3] = 0x00; out[4] = 0x01; out[5] = 0xff;
    const pal = paddedPalette(target);
    for (let k = 0; k < FIXED_COLORS; k++) putU16BE(out, 6 + k * 2, pal[k]);
    writePixels(out, 6 + 2 * FIXED_COLORS, target);
    return out;
  }

  function concatChunks(chunks, totalLen) {
    if (totalLen === undefined) {
      totalLen = 0;
      for (const c of chunks) totalLen += c.length;
    }
    const out = new Uint8Array(totalLen);
    let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }

  // 导出前清理：裁掉调色板尾部的“占位填充槽”（PAD_COLOR=0xFFFF 且像素未用到）。
  // 固件按槽位色数 c 分配调色板基址：多块 16 色块同时加载时基址会越界回绕到 base 0，
  // 把近白占位色写进墙层调色板导致整屏泛白。这里把 c 降到实际用到的色数，
  // 槽位总长/偏移保持不变（像素前移到新调色板之后，尾部空出的字节清零），
  // 因此记录链 [u16 sz] 与头部偏移都不需要改动；未带填充的块原样保留。
  function trimPad(blob, blocks) {
    let list = blocks;
    if (!list) {
      const ps = (typeof PS !== 'undefined' && PS) ||
        (typeof globalThis !== 'undefined' && globalThis.PS) || null;
      if (ps && ps.VdpRle && typeof ps.VdpRle.scanBlobBlocks === 'function') {
        list = ps.VdpRle.scanBlobBlocks(blob);
      }
    }
    if (!list || !list.length) return { blob: blob, changed: false };
    let out = null;
    let changed = false;
    for (const b of list) {
      const off = b.offset | 0;
      const c = b.cByte | 0;
      if (off < 0 || c < 1 || off + 8 + 2 * c > blob.length) continue;
      const pal = b.palette565 || [];
      let trail = 0;
      for (let k = c - 1; k >= 0; k--) {
        if ((pal[k] & 0xffff) !== PAD_COLOR) break;
        trail++;
      }
      if (trail <= 0) continue;
      const pixels = b.pixels || [];
      let maxIdx = 0;
      for (let i = 0; i < pixels.length; i++) if (pixels[i] > maxIdx) maxIdx = pixels[i];
      const cNew = Math.max(maxIdx + 1, c - trail);
      if (cNew >= c) continue;
      if (!out) out = new Uint8Array(blob);
      const bytes = pixBytes(b.width, b.height);
      const oldPix = off + 8 + 2 * c;
      const newPix = off + 8 + 2 * cNew;
      out.copyWithin(newPix, oldPix, oldPix + bytes);
      out.fill(0, newPix + bytes, oldPix + bytes);
      out[off + 4] = cNew;
      changed = true;
    }
    return changed ? { blob: out, changed: true } : { blob: blob, changed: false };
  }

  // 无档案结构（旧样本/合成样本）：替换扫描到的标准槽，允许后续块整体平移。
  function normalizeLegacy(blob, targets) {
    const reps = [];
    for (const t of targets) {
      const off = t.offset;
      if (off === undefined || off < 0 || off + 8 > blob.length) continue;
      const oldTotal = readU16BE(blob, off) + 2;
      if (oldTotal < 8 || off + oldTotal > blob.length) continue;
      const newTotal = Math.max(oldTotal, minStdTotal(t));
      const total = newTotal + (newTotal & 1);
      reps.push({ start: off, end: off + oldTotal, bytes: makeStdSlot(t, total) });
    }
    if (!reps.length) return { blob, changed: false };
    reps.sort((a, b) => a.start - b.start);
    const chunks = [];
    let pos = 0;
    for (const rep of reps) {
      if (rep.start < pos) throw new Error('调色板调整失败：素材范围重叠');
      if (rep.start > pos) chunks.push(blob.subarray(pos, rep.start));
      chunks.push(rep.bytes);
      pos = rep.end;
    }
    if (pos < blob.length) chunks.push(blob.subarray(pos));
    return { blob: concatChunks(chunks), changed: true };
  }

  // 有档案结构：根槽原地扩（槽总长不变），记录链按记录重排并修正长度/头指针。
  function normalizeArchive(blob, arch, targets) {
    const chainStart = 0x1000 + arch.header.offset16 + arch.header.offset12;
    if (chainStart > blob.length) throw new Error('调色板调整失败：数据超出范围');

    const prefix = new Uint8Array(chainStart);
    prefix.set(blob.subarray(0, chainStart));

    const catMap = new Map();
    for (const cat of arch.categories) catMap.set(cat.index, cat);

    // 记录对象 -> 替换列表
    const recReps = new Map();
    let handled = 0;
    for (const t of targets) {
      const slot = t._slot;
      if (!slot) continue;
      if (slot.section === 'root') {
        const oldTotal = readU16BE(blob, slot.offset) + 2;
        if (oldTotal < minStdTotal(t)) {
          throw new Error('调色板调整失败：空间不足以扩展到 16 色');
        }
        const bytes = makeStdSlot(t, oldTotal);
        prefix.set(bytes, slot.offset);
        handled++;
        continue;
      }
      if (slot.section === 'chain' && slot.category !== null && slot.category !== undefined) {
        const cat = catMap.get(slot.category);
        const rec = cat && cat.records[slot.record];
        if (!rec) continue;
        let start, oldTotal, bytes;
        if (slot.embedded) {
          start = slot.trueOffset - rec.bodyOffset;
          oldTotal = 6 + 2 * slot.colors + pixBytes(slot.width, slot.height);
          bytes = makeEmbeddedSlot(t);
        } else {
          start = slot.offset - rec.bodyOffset;
          oldTotal = readU16BE(blob, slot.offset) + 2;
          bytes = makeStdSlot(t, Math.max(oldTotal, minStdTotal(t)));
        }
        if (start < 0 || start + oldTotal > rec.len) {
          throw new Error('调色板调整失败：素材超出范围');
        }
        if (!recReps.has(rec)) recReps.set(rec, []);
        recReps.get(rec).push({ start: start, end: start + oldTotal, bytes: bytes });
        handled++;
      }
    }
    if (!handled) return { blob, changed: false };

    const rebuiltBodies = new Map();
    for (const [rec, reps] of recReps) {
      reps.sort((a, b) => a.start - b.start);
      const origBody = blob.subarray(rec.bodyOffset, rec.prefixOffset + rec.len + 2);
      const chunks = [];
      let pos = 0;
      for (const rep of reps) {
        if (rep.start < pos) throw new Error('调色板调整失败：素材范围重叠');
        if (rep.start > pos) chunks.push(origBody.subarray(pos, rep.start));
        chunks.push(rep.bytes);
        pos = rep.end;
      }
      if (pos < origBody.length) chunks.push(origBody.subarray(pos));
      const newBody = concatChunks(chunks);
      if (newBody.length > 0xffff) throw new Error('调色板调整失败：内容过大');
      rebuiltBodies.set(rec.prefixOffset, newBody);
    }

    const chunks = [prefix];
    for (const rec of arch.chain) {
      const newBody = rebuiltBodies.get(rec.prefixOffset);
      if (newBody) {
        const prefixBytes = new Uint8Array(2 + newBody.length);
        putU16BE(prefixBytes, 0, newBody.length);
        prefixBytes.set(newBody, 2);
        chunks.push(prefixBytes);
      } else {
        chunks.push(blob.subarray(rec.prefixOffset, rec.recEnd));
      }
    }
    const lastRec = arch.chain.length ? arch.chain[arch.chain.length - 1] : null;
    const tailStart = lastRec ? lastRec.recEnd : chainStart;
    if (tailStart < blob.length) chunks.push(blob.subarray(tailStart));

    const out = concatChunks(chunks);
    // 头部 0xf20：原值等于 blobLen - chainStart 时同步更新（保持与旧样本一致）
    if (readU32BE(blob, 0xf20) === blob.length - chainStart) {
      putU32BE(out, 0xf20, out.length - chainStart);
    }
    return { blob: out, changed: true };
  }

  // 记录结构修复：重算每条记录的 u32@+0x48 数据长度与末尾校验和，并按格式把记录体
  // 补齐到 len ≡ 2 (mod 4)、把尾部多余垃圾（槽位扩容时遗留的旧校验和/填充）裁掉。
  // 背景：normalizeArchive 把槽位扩成 16 色后，记录体变长但没有同步更新记录内
  // 0x48 长度和校验和，真机会在读取这些记录（如咖啡厅加载食物/零食/菜单记录）时卡死；
  // tc_host 模拟器不校验所以看不出来。
  function repairRecords(blob, arch) {
    let a = arch;
    if (!a) {
      const g = (typeof globalThis !== 'undefined' && globalThis.PS) ||
        (typeof window !== 'undefined' && window.PS) || null;
      if (g && g.VdpArchive && typeof g.VdpArchive.parseArchive === 'function') {
        a = g.VdpArchive.parseArchive(blob);
      }
    }
    if (!a || !a.summary || !a.summary.countsMatch || !a.chain) {
      return { blob: blob, changed: false };
    }
    const chainStart = 0x1000 + a.header.offset16 + a.header.offset12;
    if (chainStart > blob.length || !a.chain.length) return { blob: blob, changed: false };
    const out = new Uint8Array(blob.length + 0x2000);
    out.set(blob.subarray(0, chainStart), 0);

    // 根记录/前导记录：长度固定，只重算校验和
    let changed = false;
    for (const r of a.roots || []) {
      const u48 = readU32BE(blob, r.bodyOffset + 0x48);
      if (u48 >= 0x102 && r.bodyOffset + u48 <= blob.length) {
        let sum = 0;
        for (let i = r.bodyOffset; i < r.bodyOffset + u48 - 2; i++) sum = (sum + blob[i]) & 0xffff;
        const stored = (out[r.bodyOffset + u48 - 2] << 8) | out[r.bodyOffset + u48 - 1];
        if (stored !== sum) { putU16BE(out, r.bodyOffset + u48 - 2, sum); changed = true; }
      }
    }
    for (const r of a.extraRecords || []) {
      // parseArchive 的 extraRecords 不带 len 字段，直接读取记录内 u32@+0x48 长度
      const u48 = readU32BE(blob, r.bodyOffset + 0x48);
      if (u48 < 0x102 || r.bodyOffset + u48 > blob.length) continue;
      let sum = 0;
      for (let i = r.bodyOffset; i < r.bodyOffset + u48 - 2; i++) sum = (sum + blob[i]) & 0xffff;
      const stored = (out[r.bodyOffset + u48 - 2] << 8) | out[r.bodyOffset + u48 - 1];
      if (stored !== sum) { putU16BE(out, r.bodyOffset + u48 - 2, sum); changed = true; }
    }

    let pos = chainStart;
    let chainBytes = 0;
    for (const rec of a.chain) {
      const body = blob.subarray(rec.bodyOffset, rec.bodyOffset + rec.len);
      const isRaw = body.length > 0x4e && body[0x4e] === 0x94;
      let dataEnd = body.length - 2;
      if (!isRaw) {
        const count = body.length >= 0x102 ? readU16BE(body, 0x100) : 0;
        let epos = 0x102;
        let valid = count > 0;
        for (let i = 0; i < count; i++) {
          if (epos + 2 > body.length) { valid = false; break; }
          const sz = readU16BE(body, epos);
          if (epos + 2 + sz > body.length) { valid = false; break; }
          epos += 2 + sz;
        }
        if (valid) dataEnd = epos;
      } else {
        const u48 = readU32BE(body, 0x48);
        if (u48 >= 0x102 && u48 <= body.length) {
          let sum = 0;
          for (let i = 0; i < u48 - 2; i++) sum = (sum + body[i]) & 0xffff;
          const stored = (body[u48 - 2] << 8) | body[u48 - 1];
          if (stored === sum) dataEnd = u48 - 2;
        }
      }
      const need = dataEnd + 2; // 数据 + 校验和
      let total = need;
      while ((total & 3) !== 2) total++; // 4 字节对齐：prefix(2)+total ≡ 0 (mod 4)
      const newBody = new Uint8Array(total);
      newBody.set(body.subarray(0, dataEnd), 0);
      putU32BE(newBody, 0x48, need);
      let sum = 0;
      for (let i = 0; i < dataEnd; i++) sum = (sum + newBody[i]) & 0xffff;
      putU16BE(newBody, dataEnd, sum);
      if (pos + 2 + total > out.length) return { blob: blob, changed: false };
      putU16BE(out, pos, total);
      out.set(newBody, pos + 2);
      pos += 2 + total;
      chainBytes += 2 + total;
      changed = true;
    }
    const tailStart = a.chain[a.chain.length - 1].recEnd;
    if (tailStart < blob.length) {
      out.set(blob.subarray(tailStart), pos);
      pos += blob.length - tailStart;
    }
    const res = out.slice(0, pos);
    if (changed) putU32BE(res, 0xf20, chainBytes);
    return { blob: res, changed: changed };
  }

  /**
   * @param {Uint8Array} blob 解压后的 VDP blob
   * @param {object|null} arch PS.VdpArchive.parseArchive(blob) 结果（无档案结构时传 null）
   * @param {Array} targets 需要规范化的可编辑块（含 w/h/c/pal565/pixels，可选 offset 与 _slot）
   * @returns {{blob: Uint8Array, changed: boolean}}
   */
  function normalize(blob, arch, targets) {
    const list = (targets || []).filter((t) => t && (t.c | 0) < FIXED_COLORS);
    if (!list.length) return { blob: blob, changed: false };
    if (arch && arch.summary && arch.summary.countsMatch && arch.chain && arch.categories) {
      return normalizeArchive(blob, arch, list);
    }
    return normalizeLegacy(blob, list);
  }

  return {
    PAD_COLOR: PAD_COLOR,
    FIXED_COLORS: FIXED_COLORS,
    normalize: normalize,
    trimPad: trimPad,
    repairRecords: repairRecords,
    makeStdSlot: makeStdSlot,
  };
});
