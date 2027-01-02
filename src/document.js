// document.js — generic multi-frame indexed pixel document.
// Pixel data is Uint8Array of palette indices 0..15; dimensions come from spec.
// Specs with a frameLayout (clothes) have per-frame dimensions: frames[i] has
// frameDims[i] = [w, h]; width/height always mirror the active frame.
(function (PS) {
  'use strict';

  function makeFrame(width, height) {
    return new Uint8Array(width * height);
  }

  function cloneOffsetTable(t) {
    if (!Array.isArray(t)) return null;
    return t.map(g => Array.isArray(g)
      ? g.map(p => Array.isArray(p) ? p.slice() : p)
      : g);
  }

  function hasInk(frame) {
    for (let i = 0; i < frame.length; i++) if (frame[i]) return true;
    return false;
  }

  // Uniform nearest-neighbour fit + centre, used when a set-1 frame is copied
  // into an undrawn set whose block has different dimensions.
  function resampleNearest(src, sw, sh, dw, dh) {
    const out = new Uint8Array(dw * dh);
    const scale = Math.min(dw / sw, dh / sh);
    const rw = Math.max(1, Math.round(sw * scale));
    const rh = Math.max(1, Math.round(sh * scale));
    const ox = Math.floor((dw - rw) / 2);
    const oy = Math.floor((dh - rh) / 2);
    for (let y = 0; y < rh; y++) {
      const sy = Math.min(sh - 1, Math.floor((y * sh) / rh));
      for (let x = 0; x < rw; x++) {
        const sx = Math.min(sw - 1, Math.floor((x * sw) / rw));
        out[(oy + y) * dw + (ox + x)] = src[sy * sw + sx];
      }
    }
    return out;
  }

  class PixelDocument {
    constructor(spec) {
      spec = spec || PS.getSpec(PS.DEFAULT_SPEC_ID);
      this.specId = spec.id;
      this.frameLayout = Array.isArray(spec.frameLayout)
        ? spec.frameLayout.map(f => ({ set: f.set, role: f.role, w: f.w, h: f.h }))
        : null;
      this.frameRoles = Array.isArray(spec.frameRoles) ? spec.frameRoles.slice() : null;
      if (this.frameLayout) {
        this.width = this.frameLayout[0].w;
        this.height = this.frameLayout[0].h;
        this.frameCount = this.frameLayout.length;
        this.frames = this.frameLayout.map(f => makeFrame(f.w, f.h));
        this.frameDims = this.frameLayout.map(f => [f.w, f.h]);
      } else if (Array.isArray(spec.frameDims) && spec.frameDims.length) {
        // Variable-size frames without clothes' 4-set semantics (accessory:
        // 3×30×20 base frames + 1×44×30 display block).
        this.frameDims = spec.frameDims.map(d => [d[0], d[1]]);
        this.width = this.frameDims[0][0];
        this.height = this.frameDims[0][1];
        this.frameCount = this.frameDims.length;
        this.frames = this.frameDims.map(d => makeFrame(d[0], d[1]));
      } else {
        this.width = spec.width;
        this.height = spec.height;
        this.frameCount = Math.max(1, spec.frames | 0);
        this.frames = [];
        for (let i = 0; i < this.frameCount; i++) this.frames.push(makeFrame(this.width, this.height));
        this.frameDims = null;
      }
      this.activeFrame = 0;
      this.palette = (PS.DEFAULT_PALETTE || []).slice();
      this.name = '';
      this.meta = {};
    }

    get frame() { return this.frames[this.activeFrame]; }
    get pixelCount() { return this.width * this.height; }

    frameWidth(i) {
      i = i == null ? this.activeFrame : i;
      if (this.frameLayout && this.frameLayout[i]) return this.frameLayout[i].w;
      if (this.frameDims && this.frameDims[i]) return this.frameDims[i][0];
      return this.width;
    }

    frameHeight(i) {
      i = i == null ? this.activeFrame : i;
      if (this.frameLayout && this.frameLayout[i]) return this.frameLayout[i].h;
      if (this.frameDims && this.frameDims[i]) return this.frameDims[i][1];
      return this.height;
    }

    framePixelCount(i) { return this.frameWidth(i) * this.frameHeight(i); }

    _syncActiveDims() {
      if (this.frameLayout && this.frameLayout[this.activeFrame]) {
        const f = this.frameLayout[this.activeFrame];
        this.width = f.w;
        this.height = f.h;
      } else if (this.frameDims && this.frameDims[this.activeFrame]) {
        const d = this.frameDims[this.activeFrame];
        this.width = d[0];
        this.height = d[1];
      }
    }

    inBounds(x, y, frameIndex) {
      return x >= 0 && y >= 0 && x < this.frameWidth(frameIndex) && y < this.frameHeight(frameIndex);
    }

    index(x, y, frameIndex) {
      return y * this.frameWidth(frameIndex) + x;
    }

    getPixel(x, y, frameIndex) {
      frameIndex = frameIndex == null ? this.activeFrame : frameIndex;
      if (!this.inBounds(x, y, frameIndex)) return -1;
      return this.frames[frameIndex][this.index(x, y, frameIndex)];
    }

    setPixel(x, y, value, frameIndex) {
      frameIndex = frameIndex == null ? this.activeFrame : frameIndex;
      if (!this.inBounds(x, y, frameIndex)) return false;
      const i = this.index(x, y, frameIndex);
      const v = value & 0x0f;
      if (this.frames[frameIndex][i] === v) return false;
      this.frames[frameIndex][i] = v;
      return true;
    }

    setFrame(frameIndex, pixels) {
      if (frameIndex < 0 || frameIndex >= this.frameCount) return;
      const expected = this.framePixelCount(frameIndex);
      if (pixels instanceof Uint8Array && pixels.length === expected) {
        this.frames[frameIndex] = pixels;
      }
    }

    setActiveFrame(i) {
      if (i >= 0 && i < this.frameCount) {
        this.activeFrame = i;
        this._syncActiveDims();
      }
    }

    addFrame() {
      this.frames.push(makeFrame(this.width, this.height));
      if (this.frameDims) this.frameDims.push([this.width, this.height]);
      this.frameCount = this.frames.length;
      return this.frameCount - 1;
    }

    clear(frameIndex) {
      frameIndex = frameIndex == null ? this.activeFrame : frameIndex;
      this.frames[frameIndex].fill(0);
    }

    // ---- Clothes 4-set helpers (frameLayout with set/role) ----
    // The firmware selects one of the 4 sets by character body type; an undrawn
    // set inherits set 1's artwork (nearest-neighbour resampled per block).
    setFrameIndices(set) {
      if (!this.frameLayout) return [];
      const out = [];
      for (let i = 0; i < this.frameLayout.length; i++) {
        if (this.frameLayout[i].set === set) out.push(i);
      }
      return out;
    }

    isSetDrawn(set) {
      return this.setFrameIndices(set).some(i => hasInk(this.frames[i]));
    }

    // A set other than 1 with no authored ink inherits set 1 entirely,
    // provided set 1 itself has ink. Set 1 is the fill source.
    isSetInherited(set) {
      return !!(this.frameLayout && set !== 1 && !this.isSetDrawn(set) && this.isSetDrawn(1));
    }

    // Effective pixels for display/export: authored sets are used as-is;
    // an inherited set's 7 frames come from set 1's matching frame (same role
    // + position within that role), nearest-neighbour resampled to the frame's
    // own size (an empty set-1 frame yields an empty full-size frame).
    effectiveFrame(i) {
      const f = this.frameLayout && this.frameLayout[i];
      if (!f || !this.isSetInherited(f.set)) return this.frames[i];
      const layout = this.frameLayout;
      let pos = 0;
      for (let k = 0; k < i; k++) {
        if (layout[k].set === f.set && layout[k].role === f.role) pos++;
      }
      let src = -1, seen = 0;
      for (let k = 0; k < layout.length; k++) {
        if (layout[k].set === 1 && layout[k].role === f.role) {
          if (seen === pos) { src = k; break; }
          seen++;
        }
      }
      if (src < 0) return this.frames[i];
      const sw = layout[src].w, sh = layout[src].h;
      const dw = f.w, dh = f.h;
      const srcFrame = this.frames[src] || new Uint8Array(sw * sh);
      if (sw === dw && sh === dh) return srcFrame;
      return resampleNearest(srcFrame, sw, sh, dw, dh);
    }

    effectiveFrames() {
      if (!this.frameLayout) return this.frames;
      return this.frames.map((_, i) => this.effectiveFrame(i));
    }

    // Copy set-1 fill into an inherited set so it becomes independently editable.
    // Returns the number of frames materialised.
    materializeSet(set) {
      if (!this.isSetInherited(set)) return 0;
      const idx = this.setFrameIndices(set);
      let n = 0;
      for (const i of idx) {
        const eff = this.effectiveFrame(i);
        if (eff !== this.frames[i]) { this.frames[i] = eff.slice(); n++; }
      }
      return n;
    }

    // Clear every frame of a set (undoable through the normal history snapshot).
    clearSet(set) {
      const idx = this.setFrameIndices(set);
      for (const i of idx) this.frames[i].fill(0);
      return idx.length;
    }

    // Resize to a new spec (re-create frames). Used when switching resource type.
    static fromSpec(spec) { return new PixelDocument(spec); }

    // Render frame to an ImageData-compatible RGBA buffer using palette.
    toRGBA(frameIndex, opts) {
      opts = opts || {};
      frameIndex = frameIndex == null ? this.activeFrame : frameIndex;
      const transparentIndex = opts.transparentIndex == null ? 0 : opts.transparentIndex;
      const forceOpaque = !!opts.forceOpaque;
      const bg = opts.background || null;
      const src = opts.pixels || this.frames[frameIndex];
      const count = this.framePixelCount(frameIndex);
      const out = new Uint8ClampedArray(count * 4);
      const pal = this.palette;
      for (let i = 0; i < src.length; i++) {
        const idx = src[i];
        const o = i * 4;
        if (idx === transparentIndex && !forceOpaque) {
          if (bg) { out[o] = bg[0]; out[o+1] = bg[1]; out[o+2] = bg[2]; out[o+3] = 255; }
          else { out[o] = 0; out[o+1] = 0; out[o+2] = 0; out[o+3] = 0; }
          continue;
        }
        const col = parseHexToRGB(pal[idx] || '#FFFFFF');
        out[o] = col[0]; out[o+1] = col[1]; out[o+2] = col[2]; out[o+3] = 255;
      }
      return out;
    }

    // Snapshot all frames plus palette and accessory-table state for undo/redo.
    // Cheap: <= 9KB per frame; the 4×14 offset table is a tiny nested array.
    snapshot() {
      const meta = this.meta || {};
      return {
        frames: this.frames.map(f => f.slice()),
        frameDims: this.frameDims ? this.frameDims.map(d => d.slice()) : null,
        activeFrame: this.activeFrame,
        palette: Array.isArray(this.palette) ? this.palette.slice() : null,
        palettePreset: meta.palettePreset || null,
        accessoryOffsets: cloneOffsetTable(meta.accessoryOffsets),
        accessoryOffsetsOriginal: cloneOffsetTable(meta.accessoryOffsetsOriginal),
        accessoryOffsetsOrigin: meta.accessoryOffsetsOrigin || null,
      };
    }

    restore(snap) {
      if (!snap || !snap.frames) return;
      this.frames = snap.frames.map(f => f.slice());
      if (Array.isArray(snap.frameDims)) this.frameDims = snap.frameDims.map(d => d.slice());
      this.frameCount = this.frames.length;
      if (typeof snap.activeFrame === 'number') this.activeFrame = Math.min(snap.activeFrame, this.frameCount - 1);
      this._syncActiveDims();
      if (Array.isArray(snap.palette)) this.palette = snap.palette.slice();
      if (!this.meta) this.meta = {};
      if (snap.palettePreset != null) this.meta.palettePreset = snap.palettePreset;
      if (Object.prototype.hasOwnProperty.call(snap, 'accessoryOffsets')) {
        this.meta.accessoryOffsets = cloneOffsetTable(snap.accessoryOffsets);
      }
      if (Object.prototype.hasOwnProperty.call(snap, 'accessoryOffsetsOriginal')) {
        this.meta.accessoryOffsetsOriginal = cloneOffsetTable(snap.accessoryOffsetsOriginal);
      }
      if (Object.prototype.hasOwnProperty.call(snap, 'accessoryOffsetsOrigin')) {
        this.meta.accessoryOffsetsOrigin = snap.accessoryOffsetsOrigin || null;
      }
    }

    serialize() {
      const obj = {
        format: 'ps-studio-doc',
        version: 1,
        specId: this.specId,
        width: this.width,
        height: this.height,
        frameCount: this.frameCount,
        name: this.name,
        meta: this.meta,
        palette: this.palette,
        frames: this.frames.map(f => bytesToBase64(f)),
      };
      if (this.frameDims) obj.frameDims = this.frameDims.map(d => d.slice());
      if (this.frameRoles) obj.frameRoles = this.frameRoles.slice();
      return obj;
    }

    static deserialize(obj) {
      if (!obj || obj.format !== 'ps-studio-doc') throw new Error('Unsupported project format');
      const spec = PS.getSpec(obj.specId) || {
        id: obj.specId || 'custom', width: obj.width, height: obj.height,
        frames: obj.frameCount || 1, palette: { size: 16, transparentIndex: 0 },
      };
      const doc = new PixelDocument(spec);
      doc.name = obj.name || '';
      doc.meta = obj.meta || {};
      if (Array.isArray(obj.palette) && obj.palette.length >= 16) doc.palette = obj.palette.slice();
      if (Array.isArray(obj.frames)) {
        const layout = doc.frameLayout;
        const fw = obj.width || doc.width, fh = obj.height || doc.height;
        const dims = layout
          ? layout.map(f => [f.w, f.h])
          : (Array.isArray(obj.frameDims) && obj.frameDims.length === obj.frames.length
            ? obj.frameDims.map(d => [d[0], d[1]])
            : (doc.frameDims ? doc.frameDims.map(d => d.slice()) : null));
        const targetFrames = dims ? dims.length : Math.max(1, spec.frames | 0);
        const out = [];
        for (let i = 0; i < targetFrames; i++) {
          const w = dims ? dims[i][0] : fw;
          const h = dims ? dims[i][1] : fh;
          const b64 = obj.frames[i];
          if (typeof b64 === 'string') {
            const bytes = base64ToBytes(b64);
            out.push(bytes.length === w * h ? bytes : makeFrame(w, h));
          } else {
            out.push(makeFrame(w, h));
          }
        }
        doc.frames = out;
        doc.frameCount = out.length;
        doc.frameDims = dims;
        doc.activeFrame = 0;
        doc._syncActiveDims();
      }
      return doc;
    }

    usedColors(frameIndex) {
      frameIndex = frameIndex == null ? this.activeFrame : frameIndex;
      const seen = new Set(this.frames[frameIndex]);
      seen.delete(0);
      return [...seen].sort((a, b) => a - b);
    }

    usedColorsAll() {
      const seen = new Set();
      for (const f of this.frames) for (const v of f) if (v !== 0) seen.add(v);
      return [...seen].sort((a, b) => a - b);
    }
  }

  function parseHexToRGB(hex) {
    if (typeof hex !== 'string') return [255, 255, 255];
    let h = hex.trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    if (h.length !== 6) return [255, 255, 255];
    const n = parseInt(h, 16);
    if (isNaN(n)) return [255, 255, 255];
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function bytesToBase64(bytes) {
    let s = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    return btoa(s);
  }

  function base64ToBytes(b64) {
    const s = atob(b64);
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  }

  PS.PixelDocument = PixelDocument;
  PS.parseHexToRGB = parseHexToRGB;
})(window.PS = window.PS || {});
