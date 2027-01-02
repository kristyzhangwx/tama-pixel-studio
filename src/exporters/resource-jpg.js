// exporters/resource-jpg.js — encode a transferable P's resource JPG.
//
// STATUS (stage 2): The real iDmakeDL resource-JPG container format is not yet
// reverse engineered. The export契约 is defined here so UI and tests are stable.
// Until the encoder is implemented, export() falls back to a 4-bit indexed BMP
// (transparent index 0 pinned first) that can be fed directly into iDmakeDL2.
//
// See docs/research/pps-resource-format.md for reverse-engineering findings.
(function (PS) {
  'use strict';

  const EXPORTERS = PS.exporters = PS.exporters || {};

  // Build a 4-bit indexed BMP: 16-entry BGRA palette (index 0 = transparent),
  // rows padded to 4 bytes, bottom-up row order (BMP convention).
  function build4BitBMP(doc, frameIndex) {
    frameIndex = frameIndex == null ? doc.activeFrame : frameIndex;
    const w = doc.width, h = doc.height;
    const rowBytes = Math.floor((w + 1) / 2);           // 4 bits per pixel
    const paddedRowBytes = Math.ceil(rowBytes / 4) * 4; // DWORD aligned
    const paletteBytes = 16 * 4;
    const pixelOffset = 14 + 40 + paletteBytes;
    const pixelBytes = paddedRowBytes * h;
    const total = pixelOffset + pixelBytes;

    const buf = new ArrayBuffer(total);
    const dv = new DataView(buf);
    const u8 = new Uint8Array(buf);
    let o = 0;

    // BITMAPFILEHEADER
    dv.setUint8(o++, 0x42); dv.setUint8(o++, 0x4D); // 'BM'
    dv.setUint32(o, total, true); o += 4;
    dv.setUint16(o, 0, true); o += 2;
    dv.setUint16(o, 0, true); o += 2;
    dv.setUint32(o, pixelOffset, true); o += 4;

    // BITMAPINFOHEADER
    dv.setUint32(o, 40, true); o += 4;
    dv.setInt32(o, w, true); o += 4;
    dv.setInt32(o, h, true); o += 4;
    dv.setUint16(o, 1, true); o += 2;
    dv.setUint16(o, 4, true); o += 2;   // 4-bit
    dv.setUint32(o, 0, true); o += 4;   // BI_RGB
    dv.setUint32(o, pixelBytes, true); o += 4;
    dv.setInt32(o, 0, true); o += 4;
    dv.setInt32(o, 0, true); o += 4;
    dv.setUint32(o, 16, true); o += 4;  // all 16 colours used
    dv.setUint32(o, 16, true); o += 4;  // clrImportant

    // Palette (BGRA). Index 0 = transparent placeholder (magenta sentinel).
    for (let i = 0; i < 16; i++) {
      const hex = doc.palette[i];
      const rgb = i === 0 ? [255, 0, 255] : PS.parseHexToRGB(hex || '#FFFFFF');
      u8[o++] = rgb[2]; u8[o++] = rgb[1]; u8[o++] = rgb[0]; u8[o++] = 0;
    }

    // Pixel data: bottom-up rows, 2 pixels/byte, high nibble = left pixel.
    const src = doc.frames[frameIndex];
    for (let y = h - 1; y >= 0; y--) {
      const rowStart = pixelOffset + (h - 1 - y) * paddedRowBytes;
      for (let x = 0; x < w; x += 2) {
        const hi = src[y * w + x] & 0x0f;
        const lo = (x + 1 < w ? src[y * w + x + 1] : 0) & 0x0f;
        u8[rowStart + (x >> 1)] = (hi << 4) | lo;
      }
    }
    return new Blob([buf], { type: 'image/bmp' });
  }

  // Render one doc frame to a JPEG thumbnail (visually identical to the sprite).
  function renderThumbnail(doc, quality, frameIndex) {
    frameIndex = frameIndex == null ? doc.activeFrame : frameIndex;
    const w = doc.frameWidth(frameIndex), h = doc.frameHeight(frameIndex);
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    const img = ctx.createImageData(w, h);
    const frame = doc.frames[frameIndex];
    const palette = doc.palette;
    const rgb = PS.spriteEncoder.hexToRGB;
    for (let i = 0; i < frame.length; i++) {
      const idx = frame[i];
      const o = i * 4;
      if (idx === 0 || !palette[idx]) {
        img.data[o] = 255; img.data[o + 1] = 255; img.data[o + 2] = 255; img.data[o + 3] = 255;
      } else {
        const c = rgb(palette[idx]);
        img.data[o] = c[0]; img.data[o + 1] = c[1]; img.data[o + 2] = c[2]; img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return new Promise((resolve) => {
      cv.toBlob((b) => {
        const fr = new FileReader();
        fr.onload = () => resolve(new Uint8Array(fr.result));
        fr.readAsArrayBuffer(b);
      }, 'image/jpeg', quality || 0.95);
    });
  }

  // Compact JSON digest for the user's records: which fields were physically
  // written into the resource JPG and which remain metadata-only.
  function buildAttrsSidecar(spec, attrs) {
    if (!attrs) return null;
    return {
      spec: spec.id,
      written: {
        price: attrs.price,
        hunger: attrs.hunger,
        friendship: attrs.friendship,
      },
      guts: attrs.guts ? Object.assign({}, attrs.guts) : null,
      extended: Array.isArray(attrs.ext)
        ? attrs.ext.map(r => ({ name: r.name, value: r.value }))
        : [],
      note: '价格/饱腹度/心情值/成长维度写入资源 JPG；自定义扩展属性仅随工程与摘要保存，不写入 JPG。',
    };
  }

  // Contract: export(doc, spec, meta, opts) -> Promise<{ blob, filename, ... }>
  // Real encoder uses the net-room sprite encoder for supported specs; other
  // specs fall back to the 4-bit BMP path for iDmakeDL2.
  function exportResourceJpg(doc, spec, meta, opts) {
    opts = opts || {};
    const enc = PS.spriteEncoder;
    const supported = enc && enc.TEMPLATES && enc.TEMPLATES[spec.id];
    if (!supported) {
      const blob = build4BitBMP(doc, opts.frameIndex == null ? doc.activeFrame : opts.frameIndex);
      return Promise.resolve({
        fallback: '4bit-bmp', blob,
        reason: '该资源类型暂不支持导出为资源 JPG，已导出为通用图片格式。',
      });
    }
    let attrs = null;
    let warnings = [];
    if (PS.attrs && (spec.hasAttrs || PS.attrs.isItemSpec(spec.id))) {
      const raw = opts.attrs != null ? opts.attrs : (doc.meta && doc.meta.attrs);
      const norm = PS.attrs.normalize(spec.id, raw);
      attrs = norm.attrs;
      warnings = norm.warnings;
    }
    return renderThumbnail(doc, 0.95, spec.frameLayout ? 0 : doc.activeFrame).then((thumbBytes) => {
      const result = enc.encodeResourceJpg(doc, spec, meta || {}, thumbBytes, attrs);
      const blob = new Blob([result.bytes], { type: 'image/jpeg' });
      const out = {
        blob,
        filename: (meta && meta.name) || 'resource.jpg',
        bytes: result.bytes.length,
        encoder: 'netroom-v1',
        warnings,
      };
      if (attrs) {
        out.attrs = attrs;
        out.attrsSidecar = buildAttrsSidecar(spec, attrs);
      }
      return out;
    });
  }

  EXPORTERS.resource = {
    export: exportResourceJpg,
    build4BitBMP,
    isReady() { return !!(PS.spriteEncoder && PS.spriteEncoder.TEMPLATES); },
  };
})(window.PS = window.PS || {});
