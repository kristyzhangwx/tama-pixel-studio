// palette.js — 16-slot palette model; index 0 is transparent and pinned to top.
(function (PS) {
  'use strict';

  const PALETTE_SIZE = 16;
  const TRANSPARENT_INDEX = 0;

  function normalizeHex(value) {
    if (typeof value !== 'string') return null;
    let h = value.trim().replace(/^#/, '');
    if (h.length === 3) h = h.split('').map(c => c + c).join('');
    if (!/^[0-9a-fA-F]{6}$/.test(h)) return null;
    return '#' + h.toLowerCase();
  }

  class Palette {
    constructor(colors) {
      this.colors = new Array(PALETTE_SIZE).fill(null);
      const src = Array.isArray(colors) ? colors : PS.DEFAULT_PALETTE;
      for (let i = 0; i < PALETTE_SIZE; i++) {
        this.colors[i] = i === TRANSPARENT_INDEX ? null : normalizeHex(src && src[i]) || '#FFFFFF';
      }
    }

    get size() { return PALETTE_SIZE; }
    get transparentIndex() { return TRANSPARENT_INDEX; }

    isTransparent(index) { return index === TRANSPARENT_INDEX; }

    getColor(index) {
      if (index === TRANSPARENT_INDEX) return null;
      return this.colors[index] || '#FFFFFF';
    }

    setColor(index, hex) {
      if (index === TRANSPARENT_INDEX) return false; // transparent slot is locked
      const h = normalizeHex(hex);
      if (!h) return false;
      this.colors[index] = h;
      return true;
    }

    toArray() { return this.colors.slice(); }

    // Find the palette slot closest to a given RGB colour (within slots 1..15).
    nearestIndex(r, g, b, skipTransparent) {
      let best = 1, bestDist = Infinity;
      const start = skipTransparent === false ? 0 : 1;
      for (let i = start; i < PALETTE_SIZE; i++) {
        const c = this.colors[i];
        if (!c) continue;
        const rgb = PS.parseHexToRGB(c);
        const dr = rgb[0] - r, dg = rgb[1] - g, db = rgb[2] - b;
        const dist = dr * dr + dg * dg + db * db;
        if (dist < bestDist) { bestDist = dist; best = i; }
      }
      return best;
    }
  }

  PS.Palette = Palette;
  PS.normalizeHex = normalizeHex;
})(window.PS = window.PS || {});
