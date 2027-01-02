// item-import.js — import a real P's item resource JPG (food/snack…) as frames.
//
// A classic item resource is `[JPEG thumbnail][TAMAGO record]`; the record's
// sprite section is:
//   [prefix (182 B for food/snack)][image block]×N
// and each image block is:
//   u16BE size | w h count 00 01 FF | count×BGR565 palette | w*h/2 pixels
// Pixels are 4bpp, LOW nibble = left/even-x pixel, index 0 = transparent
// (palette[0] = sentinel 0x07E0). Each block carries its own compacted
// palette, so a 3-frame food item can use 15/14/9 colours individually; the
// editor works with one global 16-slot palette, so frames are merged (lossless
// when the colour union fits 15) or quantised to 15 colours otherwise.
(function (PS) {
  'use strict';

  const SPRITE_OFFSET = 0x4c;
  const GUTS_KEYS = ['intelligence', 'style', 'charisma', 'gourmet', 'strength'];

  function u16be(b, o) { return (b[o] << 8) | b[o + 1]; }

  function bgr565ToHex(v) {
    const r = (v & 31) << 3;
    const g = ((v >> 5) & 63) << 2;
    const b = ((v >> 11) & 31) << 3;
    return '#' + [r, g, b].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
  }

  function hexToRGB(hex) {
    const h = String(hex || '#FFFFFF').replace('#', '');
    return [parseInt(h.slice(0, 2), 16) | 0, parseInt(h.slice(2, 4), 16) | 0, parseInt(h.slice(4, 6), 16) | 0];
  }

  // Locate the first image block inside the sprite section.
  function findFirstBlock(sprite) {
    for (let q = 100; q < sprite.length - 8; q++) {
      if (sprite[q + 5] !== 0 || sprite[q + 6] !== 1 || sprite[q + 7] !== 0xff) continue;
      const c = sprite[q + 4];
      if (c < 1 || c > 16) continue;
      const w = sprite[q + 2], h = sprite[q + 3];
      if (w < 1 || h < 1) continue;
      const size = u16be(sprite, q);
      if (size === 6 + 2 * c + Math.floor((w * h) / 2)) return q;
    }
    return -1;
  }

  function decodeBlock(sprite, p) {
    if (p + 8 > sprite.length) return null;
    const size = u16be(sprite, p);
    const w = sprite[p + 2], h = sprite[p + 3], c = sprite[p + 4];
    if (w < 1 || h < 1 || c < 1 || c > 16) return null;
    if (sprite[p + 5] !== 0 || sprite[p + 6] !== 1 || sprite[p + 7] !== 0xff) return null;
    if (size !== 6 + 2 * c + Math.floor((w * h) / 2)) return null;
    const end = p + 2 + size;
    if (end > sprite.length) return null;
    const palOff = p + 8;
    const pxOff = palOff + 2 * c;
    const palette565 = [];
    for (let i = 0; i < c; i++) palette565.push(u16be(sprite, palOff + i * 2));
    const pixels = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      const b = sprite[pxOff + (i >> 1)];
      pixels[i] = (i & 1) ? (b >> 4) : (b & 0x0f); // low nibble = left pixel
    }
    return { width: w, height: h, colors: c, palette565, pixels, next: end };
  }

  // Parse a classic item resource JPG: TAMAGO container + sprite blocks.
  function parseResourceJpg(input) {
    let bytes;
    try { bytes = PS.VdpFormat.toU8(input); } catch (e) {
      return { ok: false, error: '无法读取文件' };
    }
    const parsed = PS.VdpFormat.parse(bytes);
    if (!parsed || !parsed.ok) {
      return { ok: false, error: '文件中没有有效的资源数据（可能是普通图片）' };
    }
    const record = parsed.record;
    const totalLen = parsed.recordLength;
    if (totalLen < SPRITE_OFFSET + 2) return { ok: false, error: '资源数据过短' };
    const sprite = record.subarray(SPRITE_OFFSET, totalLen - 2);
    const start = findFirstBlock(sprite);
    if (start < 0) return { ok: false, error: '资源中找不到图像块' };
    const prefix = sprite.subarray(0, start);
    const blocks = [];
    let p = start;
    while (p + 8 <= sprite.length) {
      const blk = decodeBlock(sprite, p);
      if (!blk) break;
      blocks.push({ width: blk.width, height: blk.height, colors: blk.colors, palette565: blk.palette565, pixels: blk.pixels });
      p = blk.next;
    }
    if (!blocks.length) return { ok: false, error: '资源中没有可识别的图像块' };

    let attrsRaw = null;
    if (prefix.length >= 103) {
      attrsRaw = {
        price: u16be(prefix, 0x20),
        hunger: prefix[0x24],
        friendship: prefix[0x25],
        guts: {},
      };
      for (let i = 0; i < GUTS_KEYS.length; i++) attrsRaw.guts[GUTS_KEYS[i]] = prefix[98 + i];
    }
    // 饰品资源记录 [0x4e]==0x81 时自带叠加坐标表：记录 0x102 起 4 组 × 14 帧，
    // 每帧 2 字节 x/y（各减 0x40/0x32 即相对角色锚点 (0x40,0x32) 的偏移）；
    // 固件 0x240d1a2 按 (层型-1)*28 + 帧号*2 取用。其余资源类型为 null。
    let accessoryOffsets = null;
    if (PS.VdpArchive && typeof PS.VdpArchive.extractAccessoryOffsets === 'function') {
      const ext = PS.VdpArchive.extractAccessoryOffsets(record, { bodyOffset: 0 });
      accessoryOffsets = ext.hasTable ? ext.offsets : null;
    } else if (record[0x4e] === 0x81 && record.length >= 0x102 + 4 * 28) {
      accessoryOffsets = [];
      for (let g = 0; g < 4; g++) {
        const grp = [];
        for (let f = 0; f < 14; f++) {
          const o = 0x102 + g * 28 + f * 2;
          grp.push([record[o] - 0x40, record[o + 1] - 0x32]);
        }
        accessoryOffsets.push(grp);
      }
    }
    return {
      ok: true,
      name: parsed.name || '',
      id: parsed.id || '',
      meta: [record[0x32], record[0x33]],
      prefixLength: start,
      blocks,
      attrsRaw,
      accessoryOffsets,
    };
  }

  // Merge per-block palettes into the editor's global 16-slot palette and
  // produce one indexed frame per block. Lossless while the union of non-
  // transparent colours fits `maxColors`; otherwise quantise to maxColors via
  // the existing median-cut palette extractor.
  function mergeBlocksToFrames(blocks, width, height, maxColors) {
    maxColors = maxColors || 15;
    const list = Array.isArray(blocks) ? blocks : [];
    const pxCount = width * height;
    const warnings = [];

    // Collect distinct colours actually used by pixels (excluding transparent
    // index 0) in first-seen order.
    const colorOrder = [];
    const colorSet = new Set();
    for (const blk of list) {
      for (let i = 0; i < pxCount; i++) {
        const idx = blk.pixels[i];
        if (idx === 0) continue;
        const v = blk.palette565[idx];
        if (v == null) continue;
        if (!colorSet.has(v)) { colorSet.add(v); colorOrder.push(v); }
      }
    }
    const uniqueColors = colorOrder.length;

    if (uniqueColors <= maxColors) {
      const palette = [null];
      const map565 = new Map();
      for (const v of colorOrder) {
        map565.set(v, palette.length);
        palette.push(bgr565ToHex(v));
      }
      while (palette.length < 16) palette.push('#FFFFFF');
      const frames = list.map(blk => {
        const out = new Uint8Array(pxCount);
        for (let i = 0; i < pxCount; i++) {
          const idx = blk.pixels[i];
          if (idx === 0) { out[i] = 0; continue; }
          const v = blk.palette565[idx];
          out[i] = map565.has(v) ? map565.get(v) : 0;
        }
        return out;
      });
      return { frames, palette, quantized: false, uniqueColors, warnings };
    }

    // Too many colours: build an RGBA buffer for the existing median-cut tools
    // (transparent pixels alpha=0, opaque pixels carry their own frame colour).
    const rgba = new Uint8ClampedArray(pxCount * 4 * list.length);
    const perFrameRGB = [];
    for (let fi = 0; fi < list.length; fi++) {
      const blk = list[fi];
      const rgb = [];
      for (let i = 0; i < blk.colors; i++) rgb.push(hexToRGB(bgr565ToHex(blk.palette565[i])));
      perFrameRGB.push(rgb);
      const base = fi * pxCount * 4;
      for (let i = 0; i < pxCount; i++) {
        const idx = blk.pixels[i];
        const o = base + i * 4;
        if (idx === 0 || !rgb[idx]) continue; // alpha stays 0
        rgba[o] = rgb[idx][0];
        rgba[o + 1] = rgb[idx][1];
        rgba[o + 2] = rgb[idx][2];
        rgba[o + 3] = 255;
      }
    }
    const extracted = PS.quantize.extractPalette(rgba, maxColors);
    const palette = [null].concat(extracted);
    while (palette.length < 16) palette.push('#FFFFFF');
    const flat = PS.quantize.quantizeToPalette(rgba, palette, {});
    const frames = [];
    for (let fi = 0; fi < list.length; fi++) {
      frames.push(flat.slice(fi * pxCount, (fi + 1) * pxCount));
    }
    warnings.push('三帧合并共 ' + uniqueColors + ' 色，超过 15 色，已自动量化到 15 色（部分颜色会合并）');
    return { frames, palette, quantized: true, uniqueColors, warnings };
  }

  // Variable-size variant of mergeBlocksToFrames: each block produces one
  // frame sized blk.width × blk.height (clothes 28-block layout).
  function mergeVariableBlocksToFrames(blocks, maxColors) {
    maxColors = maxColors || 15;
    const list = Array.isArray(blocks) ? blocks : [];
    const sizes = list.map(b => b.width * b.height);
    const warnings = [];

    const colorOrder = [];
    const colorSet = new Set();
    for (const blk of list) {
      const pxCount = blk.width * blk.height;
      for (let i = 0; i < pxCount; i++) {
        const idx = blk.pixels[i];
        if (idx === 0) continue;
        const v = blk.palette565[idx];
        if (v == null) continue;
        if (!colorSet.has(v)) { colorSet.add(v); colorOrder.push(v); }
      }
    }
    const uniqueColors = colorOrder.length;

    if (uniqueColors <= maxColors) {
      const palette = [null];
      const map565 = new Map();
      for (const v of colorOrder) {
        map565.set(v, palette.length);
        palette.push(bgr565ToHex(v));
      }
      while (palette.length < 16) palette.push('#FFFFFF');
      const frames = list.map(blk => {
        const pxCount = blk.width * blk.height;
        const out = new Uint8Array(pxCount);
        for (let i = 0; i < pxCount; i++) {
          const idx = blk.pixels[i];
          if (idx === 0) { out[i] = 0; continue; }
          const v = blk.palette565[idx];
          out[i] = map565.has(v) ? map565.get(v) : 0;
        }
        return out;
      });
      return { frames, palette, quantized: false, uniqueColors, warnings };
    }

    let totalPx = 0;
    for (const s of sizes) totalPx += s;
    const rgba = new Uint8ClampedArray(totalPx * 4);
    let basePx = 0;
    for (const blk of list) {
      const pxCount = blk.width * blk.height;
      const rgb = [];
      for (let i = 0; i < blk.colors; i++) rgb.push(hexToRGB(bgr565ToHex(blk.palette565[i])));
      const base = basePx * 4;
      for (let i = 0; i < pxCount; i++) {
        const idx = blk.pixels[i];
        const o = base + i * 4;
        if (idx === 0 || !rgb[idx]) continue;
        rgba[o] = rgb[idx][0];
        rgba[o + 1] = rgb[idx][1];
        rgba[o + 2] = rgb[idx][2];
        rgba[o + 3] = 255;
      }
      basePx += pxCount;
    }
    const extracted = PS.quantize.extractPalette(rgba, maxColors);
    const palette = [null].concat(extracted);
    while (palette.length < 16) palette.push('#FFFFFF');
    const flat = PS.quantize.quantizeToPalette(rgba, palette, {});
    const frames = [];
    let off = 0;
    for (const s of sizes) {
      frames.push(flat.slice(off, off + s));
      off += s;
    }
    warnings.push('合并 ' + list.length + ' 块共 ' + uniqueColors + ' 色，超过 15 色，已自动量化到 15 色（部分颜色会合并）');
    return { frames, palette, quantized: true, uniqueColors, warnings };
  }

  // Import a fixed variable-size block layout (clothes: 4 sets × 7 blocks).
  // Every block index maps to one frame; 2×2 blocks are real "empty slot"
  // placeholders and are imported as blank frames (re-exported as 2×2 stubs).
  function importLayoutResource(parsed, spec) {
    const layout = spec.frameLayout;
    const expectedCount = layout.length;
    if (parsed.blocks.length !== expectedCount) {
      return {
        ok: false,
        error: spec.label + '资源需要 ' + expectedCount + ' 个图像块（4 套 × 7），当前文件为 ' + parsed.blocks.length + ' 个，可能不是' + spec.label + '资源',
      };
    }
    const warnings = [];
    const used = [];
    let emptySlots = 0;
    const setLabels = {};
    for (const s of (spec.sets || [])) setLabels[s.set] = s.label;
    for (let i = 0; i < expectedCount; i++) {
      const b = parsed.blocks[i];
      const exp = layout[i];
      if (b.width === 2 && b.height === 2) {
        emptySlots++;
        used.push({
          width: exp.w, height: exp.h, colors: 1, palette565: [0x07E0],
          pixels: new Uint8Array(exp.w * exp.h),
        });
      } else if (b.width === exp.w && b.height === exp.h) {
        used.push(b);
      } else {
        const setLabel = setLabels[exp.set] || ('套 ' + exp.set);
        return {
          ok: false,
          error: '第 ' + (i + 1) + ' 块尺寸不符（' + setLabel + (exp.role === 'base' ? ' 基础帧' : ' 展示帧') +
            ' 需要 ' + exp.w + '×' + exp.h + '，文件为 ' + b.width + '×' + b.height + '）',
        };
      }
    }
    const merged = mergeVariableBlocksToFrames(used, 15);
    for (const w of merged.warnings) warnings.push(w);
    if (emptySlots) {
      warnings.push('发现 ' + emptySlots + ' 处空白块，已按空白帧导入（导出时仍留空）');
    }

    let attrs = null;
    if (spec.hasAttrs && parsed.attrsRaw && PS.attrs) {
      const norm = PS.attrs.normalize(spec.id, parsed.attrsRaw);
      attrs = norm.attrs;
      for (const w of norm.warnings || []) warnings.push(w.message);
    }

    return {
      ok: true,
      frames: merged.frames,
      frameDims: used.map(b => [b.width, b.height]),
      palette: merged.palette,
      quantized: merged.quantized,
      uniqueColors: merged.uniqueColors,
      blocksUsed: expectedCount,
      emptySlots,
      totalBlocks: parsed.blocks.length,
      name: parsed.name,
      id: parsed.id,
      meta: parsed.meta,
      attrs,
      warnings,
    };
  }

  // Import a fixed variable-size frame table without clothes' 4-set semantics
  // (accessory: 3×30×20 base frames + 1×44×30 display block). Every block maps
  // 1:1 to spec.frameDims[i]; a 2×2 empty stub becomes a blank frame of the
  // expected size.
  function importVariableDimsResource(parsed, spec) {
    const dims = spec.frameDims;
    const expectedCount = dims.length;
    if (parsed.blocks.length !== expectedCount) {
      return {
        ok: false,
        error: spec.label + '资源需要 ' + expectedCount + ' 个图像块（' +
          dims.map(d => d[0] + '×' + d[1]).join(' + ') + '），当前文件为 ' + parsed.blocks.length + ' 个，可能不是' + spec.label + '资源',
      };
    }
    const warnings = [];
    const used = [];
    let emptySlots = 0;
    for (let i = 0; i < expectedCount; i++) {
      const b = parsed.blocks[i];
      const exp = dims[i];
      if (b.width === 2 && b.height === 2) {
        emptySlots++;
        used.push({
          width: exp[0], height: exp[1], colors: 1, palette565: [0x07E0],
          pixels: new Uint8Array(exp[0] * exp[1]),
        });
      } else if (b.width === exp[0] && b.height === exp[1]) {
        used.push(b);
      } else {
        return {
          ok: false,
          error: '第 ' + (i + 1) + ' 块尺寸不符（需要 ' + exp[0] + '×' + exp[1] + '，文件为 ' + b.width + '×' + b.height + '）',
        };
      }
    }
    const merged = mergeVariableBlocksToFrames(used, 15);
    for (const w of merged.warnings) warnings.push(w);
    if (emptySlots) {
      warnings.push('发现 ' + emptySlots + ' 处空白块，已按空白帧导入');
    }

    let attrs = null;
    if (spec.hasAttrs && parsed.attrsRaw && PS.attrs) {
      const norm = PS.attrs.normalize(spec.id, parsed.attrsRaw);
      attrs = norm.attrs;
      for (const w of norm.warnings || []) warnings.push(w.message);
    }

    return {
      ok: true,
      frames: merged.frames,
      frameDims: used.map(b => [b.width, b.height]),
      palette: merged.palette,
      quantized: merged.quantized,
      uniqueColors: merged.uniqueColors,
      blocksUsed: expectedCount,
      emptySlots,
      totalBlocks: parsed.blocks.length,
      name: parsed.name,
      id: parsed.id,
      meta: parsed.meta,
      attrs,
      accessoryOffsets: parsed.accessoryOffsets || null,
      warnings,
    };
  }

  // Full import pipeline for the classic canvas.
  function importResource(input, spec) {
    const parsed = parseResourceJpg(input);
    if (!parsed.ok) return parsed;
    if (!spec) return { ok: false, error: '缺少资源规格' };
    if (spec.frameLayout) return importLayoutResource(parsed, spec);
    if (spec.frameDims) return importVariableDimsResource(parsed, spec);
    const width = spec.width, height = spec.height;
    const frameCount = Math.max(1, spec.frames | 0);
    const warnings = [];

    const matched = parsed.blocks.filter(b => b.width === width && b.height === height);
    if (!matched.length) {
      const dims = parsed.blocks.map(b => b.width + '×' + b.height).join('、');
      return { ok: false, error: '图像块尺寸与当前规格不符（需要 ' + width + '×' + height + '，文件为 ' + dims + '）' };
    }
    if (matched.length > frameCount) {
      warnings.push('文件含 ' + matched.length + ' 个 ' + width + '×' + height + ' 图像块，仅取前 ' + frameCount + ' 帧');
    }
    const used = matched.slice(0, frameCount);
    if (used.length < frameCount) {
      warnings.push('仅解析到 ' + used.length + ' 帧，其余 ' + (frameCount - used.length) + ' 帧补为空帧');
    }
    const ignored = parsed.blocks.filter(b => !(b.width === width && b.height === height));
    if (ignored.length) {
      const dims = ignored.map(b => b.width + '×' + b.height).join('、');
      warnings.push('已忽略 ' + ignored.length + ' 个非 ' + width + '×' + height + ' 图像块（' + dims + '）；展示块导出时由第 1 帧放大派生');
    }
    const merged = mergeBlocksToFrames(used, width, height, 15);
    for (const w of merged.warnings) warnings.push(w);
    while (merged.frames.length < frameCount) merged.frames.push(new Uint8Array(width * height));
    if (merged.frames.length > frameCount) merged.frames.length = frameCount;

    let attrs = null;
    if (spec.hasAttrs && parsed.attrsRaw && PS.attrs) {
      const norm = PS.attrs.normalize(spec.id, parsed.attrsRaw);
      attrs = norm.attrs;
      for (const w of norm.warnings || []) warnings.push(w.message);
    }

    return {
      ok: true,
      frames: merged.frames,
      palette: merged.palette,
      quantized: merged.quantized,
      uniqueColors: merged.uniqueColors,
      blocksUsed: used.length,
      totalBlocks: parsed.blocks.length,
      name: parsed.name,
      id: parsed.id,
      meta: parsed.meta,
      attrs,
      accessoryOffsets: parsed.accessoryOffsets || null,
      warnings,
    };
  }

  PS.itemImport = {
    parseResourceJpg,
    mergeBlocksToFrames,
    mergeVariableBlocksToFrames,
    importResource,
    bgr565ToHex,
  };
})(window.PS = window.PS || {});
