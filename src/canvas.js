// canvas.js — canvas rendering layer: integer zoom, grid overlay, batched putImageData.
(function (PS) {
  'use strict';

  // Selection handles: 4 edge handles resize the marquee (range only), 4 corner
  // handles stretch the selected pixels (content scale, live preview).
  const SELECTION_HANDLES = [
    { id: 'n', cursor: 'ns-resize' },
    { id: 's', cursor: 'ns-resize' },
    { id: 'e', cursor: 'ew-resize' },
    { id: 'w', cursor: 'ew-resize' },
    { id: 'nw', corner: true, cursor: 'nwse-resize' },
    { id: 'ne', corner: true, cursor: 'nesw-resize' },
    { id: 'sw', corner: true, cursor: 'nesw-resize' },
    { id: 'se', corner: true, cursor: 'nwse-resize' },
  ];

  class CanvasView {
    constructor(canvas, doc) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d', { alpha: true });
      this.doc = doc;
      this.zoom = 8;
      this.showGrid = true;
      this.gridColor = 'rgba(0,0,0,0.08)';
      this._pending = false;
      this._gridCache = null;
      this._selectionCache = null;
      this._geomCache = null;
      this._handleEls = [];
      this.selectionHandles = false;
      this.onSelectionHandleDown = null;
      // Playback preview frame override (null = show doc.activeFrame).
      this.previewFrame = null;
      // Marquee selection in doc pixel coordinates, or null.
      this.selection = null;
      this.onRender = null;
    }

    setDoc(doc) {
      this.doc = doc;
      this.previewFrame = null;
      this.setSelection(null);
      this.applySize();
    }

    _frameSize(fi) {
      const d = this.doc;
      return [d.frameWidth(fi), d.frameHeight(fi)];
    }

    _syncCanvasSize(w, h) {
      if (this.canvas.width !== w) this.canvas.width = w;
      if (this.canvas.height !== h) this.canvas.height = h;
      this.canvas.style.width = (w * this.zoom) + 'px';
      this.canvas.style.height = (h * this.zoom) + 'px';
    }

    // Resize backing store to active frame pixel dimensions; CSS size scales by zoom.
    applySize() {
      const d = this.doc;
      const sz = this._frameSize(d.activeFrame);
      this._syncCanvasSize(sz[0], sz[1]);
      this.render();
    }

    setZoom(z) {
      this.zoom = Math.max(1, Math.min(32, z | 0));
      const sz = this._frameSize(this.doc.activeFrame);
      this.canvas.style.width = (sz[0] * this.zoom) + 'px';
      this.canvas.style.height = (sz[1] * this.zoom) + 'px';
      this._geomCache = null;
      this._drawGrid();
      this._drawSelection();
    }

    setGrid(on) { this.showGrid = !!on; this.render(); }
    setGridColor(c) { this.gridColor = c; }

    setSelection(rect) {
      this.selection = rect && rect.w > 0 && rect.h > 0
        ? { x: rect.x, y: rect.y, w: rect.w, h: rect.h }
        : null;
      this._geomCache = null;
      this._drawSelection();
    }

    // Show/hide the marquee resize/scale handles (only the select tool uses them).
    setSelectionHandles(on) {
      const next = !!on;
      if (this.selectionHandles === next) return;
      this.selectionHandles = next;
      this._drawSelection();
    }

    // Map a client-space point to pixel coordinates. Returns null if outside.
    clientToPixel(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (clientX < rect.left || clientX >= rect.right || clientY < rect.top || clientY >= rect.bottom) return null;
      const x = Math.floor((clientX - rect.left) / rect.width * this.doc.width);
      const y = Math.floor((clientY - rect.top) / rect.height * this.doc.height);
      if (!this.doc.inBounds(x, y)) return null;
      return { x, y };
    }

    // Same mapping as clientToPixel but clamps to the nearest pixel instead of
    // returning null, so handle drags keep working at/past the canvas edge.
    clientToPixelLoose(clientX, clientY) {
      const rect = this.canvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return null;
      const d = this.doc;
      const x = Math.max(0, Math.min(d.width - 1, Math.floor((clientX - rect.left) / rect.width * d.width)));
      const y = Math.max(0, Math.min(d.height - 1, Math.floor((clientY - rect.top) / rect.height * d.height)));
      return { x, y };
    }

    render() {
      if (this.onRender) this.onRender();
      const d = this.doc;
      const pf = this.previewFrame;
      const fi = (pf != null && pf >= 0 && pf < d.frameCount) ? pf : d.activeFrame;
      const w = d.frameWidth(fi), h = d.frameHeight(fi);
      // Read overlay geometry once per render (grid + selection share it).
      this._geomCache = null;
      this._syncCanvasSize(w, h);
      const rgba = d.toRGBA(fi);
      const img = new ImageData(rgba, w, h);
      this.ctx.clearRect(0, 0, w, h);

      // Checkerboard background behind transparency (drawn at pixel scale).
      this._drawCheckerboard(w, h);
      this.ctx.putImageData(img, 0, 0);

      if (this.showGrid) this._drawGrid();
      this._drawSelection();
    }

    // Canvas box relative to the wrap's padding box (layout read, cached for the
    // rest of this render so grid + selection overlays don't force extra reflows).
    _overlayGeom() {
      if (this._geomCache) return this._geomCache;
      const wrap = this.canvas.parentElement;
      if (!wrap) return null;
      const cr = this.canvas.getBoundingClientRect();
      const wr = wrap.getBoundingClientRect();
      this._geomCache = {
        left: cr.left - wr.left - wrap.clientLeft,
        top: cr.top - wr.top - wrap.clientTop,
        width: this.canvas.offsetWidth,
        height: this.canvas.offsetHeight,
      };
      return this._geomCache;
    }

    _drawCheckerboard(w, h) {
      const ctx = this.ctx;
      const cell = 4; // pixels per checker square in doc space
      ctx.save();
      for (let y = 0; y < h; y += cell) {
        for (let x = 0; x < w; x += cell) {
          const odd = ((x / cell) + (y / cell)) % 2 === 1;
          ctx.fillStyle = odd ? '#E8E4DE' : '#FFFFFF';
          ctx.fillRect(x, y, Math.min(cell, w - x), Math.min(cell, h - y));
        }
      }
      ctx.restore();
    }

    _drawGrid() {
      // Grid is drawn as a CSS overlay via a background layer to keep the
      // pixel backing store clean (important for correct image export).
      const wrap = this.canvas.parentElement;
      if (!wrap) return;
      let grid = this._gridCache;
      if (!grid) {
        grid = document.createElement('div');
        grid.className = 'canvas-grid';
        grid.style.pointerEvents = 'none';
        grid.style.position = 'absolute';
        wrap.appendChild(grid);
        this._gridCache = grid;
      }
      // Align the grid overlay exactly with the canvas box (works for both the
      // classic wrap with 14px padding and the designer wrap without padding).
      const g = this._overlayGeom();
      if (!g) return;
      grid.style.left = g.left + 'px';
      grid.style.top = g.top + 'px';
      grid.style.width = g.width + 'px';
      grid.style.height = g.height + 'px';
      const step = this.zoom; // one doc pixel = zoom CSS px
      grid.style.backgroundImage =
        'linear-gradient(to right, rgba(43,42,51,0.10) 1px, transparent 1px),' +
        'linear-gradient(to bottom, rgba(43,42,51,0.10) 1px, transparent 1px)';
      grid.style.backgroundSize = step + 'px ' + step + 'px';
      grid.style.borderRadius = '0';
      grid.style.display = this.showGrid ? 'block' : 'none';
    }

    _drawSelection() {
      const wrap = this.canvas.parentElement;
      if (!wrap) return;
      const sel = this.selection;
      let box = this._selectionCache;
      if (!box) {
        box = document.createElement('div');
        box.className = 'canvas-selection';
        box.style.pointerEvents = 'none';
        box.style.position = 'absolute';
        wrap.appendChild(box);
        this._selectionCache = box;
        this._ensureSelectionHandles(box);
      }
      if (!sel) { box.style.display = 'none'; return; }
      const g = this._overlayGeom();
      if (!g) return;
      box.style.display = 'block';
      box.style.left = (g.left + sel.x * this.zoom) + 'px';
      box.style.top = (g.top + sel.y * this.zoom) + 'px';
      box.style.width = (sel.w * this.zoom) + 'px';
      box.style.height = (sel.h * this.zoom) + 'px';
      const on = !!this.selectionHandles;
      for (const h of this._handleEls) h.el.style.display = on ? 'block' : 'none';
    }

    _ensureSelectionHandles(box) {
      if (this._handleEls.length) return;
      for (const def of SELECTION_HANDLES) {
        const el = document.createElement('div');
        el.className = 'sel-handle ' + (def.corner ? 'corner' : 'edge') +
          ' sel-handle-' + def.id;
        el.dataset.handle = def.id;
        el.style.cursor = def.cursor;
        el.addEventListener('pointerdown', (e) => {
          if (!this.selectionHandles) return;
          e.preventDefault();
          e.stopPropagation();
          if (this.onSelectionHandleDown) this.onSelectionHandleDown(e, def.id);
        });
        box.appendChild(el);
        this._handleEls.push({ def, el });
      }
    }

    // Coalesce rapid draw events into one animation frame.
    scheduleRender() {
      if (this._pending) return;
      this._pending = true;
      requestAnimationFrame(() => {
        this._pending = false;
        this.render();
      });
    }
  }

  PS.CanvasView = CanvasView;
})(window.PS = window.PS || {});
