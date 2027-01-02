// tools.js — drawing tools (pencil/eraser/fill/eyedropper/marquee) + snapshot undo/redo.
(function (PS) {
  'use strict';

  const TOOLS = [
    { id: 'pencil', label: '画笔', key: 'B',
      icon: '<path d="M4 20l4-1 11-11-3-3L5 16l-1 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' },
    { id: 'eraser', label: '橡皮', key: 'E',
      icon: '<path d="M7 20h10M4 15l7-9 8 7-5 6H9z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' },
    { id: 'fill', label: '填充', key: 'G',
      icon: '<path d="M6 11l6-6 8 8-6 6-8-8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M20 15c1 2 1 3 0 4s-2 1-2 0 1-2 2-4z" fill="currentColor"/>' },
    { id: 'picker', label: '吸管', key: 'I',
      icon: '<path d="M6 3l3 3-2 2-3-3 2-2zM9 6l9 9-3 3-9-9" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>' },
    { id: 'select', label: '框选', key: 'M',
      icon: '<rect x="4" y="4" width="16" height="16" rx="1" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/>' },
  ];

  const MAX_HISTORY = 50;

  class ToolController {
    constructor(doc, canvasView, opts) {
      opts = opts || {};
      this.doc = doc;
      this.view = canvasView;
      this.tool = 'pencil';
      this.color = 1; // palette index
      this.drawing = false;
      this.lastCell = null;
      this.history = [];
      this.future = [];
      this.selection = null; // { x, y, w, h, frame }
      this.selecting = false;
      this.selStart = null;
      this.moving = false;
      this.moveOrigin = null;
      this.selDrag = null; // live marquee handle drag: { mode:'resize'|'scale', ... }
      this.clipboard = null; // { w, h, pixels: Uint8Array }
      this.onChange = opts.onChange || function () {};
      this.onColorPicked = opts.onColorPicked || function () {};
      this.onHistoryChange = opts.onHistoryChange || function () {};
      this.onHistoryRestore = opts.onHistoryRestore || function () {};
      this.onSelectionChange = opts.onSelectionChange || function () {};
      this.onClipboardChange = opts.onClipboardChange || function () {};
      this.onBeforeEdit = opts.onBeforeEdit || function () {};
      this.view.onRender = () => this._checkSelection();
      if (this.view) this.view.onSelectionHandleDown = (e, handle) => this._selHandleDown(e, handle);
      this._bind();
      this._bindKeyboard();
      if (this.view && this.view.setSelectionHandles) this.view.setSelectionHandles(this.tool === 'select');
    }

    setDoc(doc) {
      this.doc = doc;
      this.view.doc = doc;
      this.history = [];
      this.future = [];
      this.selecting = false;
      this.moving = false;
      this.selDrag = null;
      this.selStart = null;
      this.moveOrigin = null;
      this.clearSelection();
      this.onHistoryChange();
    }

    setTool(id) {
      if (TOOLS.some(t => t.id === id)) this.tool = id;
      if (this.view && this.view.setSelectionHandles) this.view.setSelectionHandles(this.tool === 'select');
    }

    setColor(index) {
      if (index >= 0 && index < 16) this.color = index;
    }

    _bind() {
      const canvas = this.view.canvas;
      canvas.addEventListener('pointerdown', (e) => this._down(e));
      canvas.addEventListener('pointermove', (e) => this._move(e));
      window.addEventListener('pointerup', () => this._up());
      canvas.addEventListener('pointerleave', () => { this.lastCell = null; });
      canvas.addEventListener('contextmenu', (e) => e.preventDefault());
      // Handle drags may leave the canvas/handle (pointer capture keeps the
      // events coming); track them globally so the drag doesn't stall.
      window.addEventListener('pointermove', (e) => { if (this.selDrag) this._selDragMove(e); });
    }

    _down(e) {
      if (this.selDrag) return;
      const p = this.view.clientToPixel(e.clientX, e.clientY);
      if (!p) return;
      e.preventDefault();
      canvasSetPointerCapture(e);

      // Right-click acts as eyedropper regardless of active tool.
      if (e.button === 2) {
        this._pick(p.x, p.y);
        return;
      }

      if (this.tool === 'picker') { this._pick(p.x, p.y); return; }
      if (this.tool === 'fill') {
        this._pushHistory();
        this._floodFill(p.x, p.y, this.color);
        this.view.render();
        this._commit();
        return;
      }
      if (this.tool === 'select') {
        const sel = this._validSelection();
        if (sel && p.x >= sel.x && p.x < sel.x + sel.w && p.y >= sel.y && p.y < sel.y + sel.h) {
          // Drag inside an existing selection moves its pixels.
          this.moving = true;
          this.moveOrigin = {
            px: p.x, py: p.y,
            baseFrame: this.doc.frames[this.doc.activeFrame].slice(),
            pushed: false,
          };
        } else {
          this.selecting = true;
          this.selStart = p;
          this._setSelectionRect(p.x, p.y, p.x, p.y);
        }
        return;
      }

      // pencil / eraser
      this._pushHistory();
      this.drawing = true;
      this.lastCell = p;
      const value = this.tool === 'eraser' ? 0 : this.color;
      this.doc.setPixel(p.x, p.y, value);
      this.view.scheduleRender();
    }

    _move(e) {
      if (this.selDrag) return;
      const p = this.view.clientToPixel(e.clientX, e.clientY);
      if (this.onHover) this.onHover(p);
      if (this.selecting) {
        if (p && this.selStart) this._setSelectionRect(this.selStart.x, this.selStart.y, p.x, p.y);
        return;
      }
      if (this.moving) {
        if (p && this.moveOrigin) {
          const dx = p.x - this.moveOrigin.px, dy = p.y - this.moveOrigin.py;
          const sel = this._validSelection();
          if (sel && (dx || dy)) {
            const clamped = this._clampDelta(dx, dy);
            if (clamped[0] || clamped[1]) {
              if (!this.moveOrigin.pushed) { this._pushHistory(); this.moveOrigin.pushed = true; }
              this._moveSelectionBy(clamped[0], clamped[1], this.moveOrigin.baseFrame);
              this.view.render();
            }
          }
        }
        return;
      }
      if (!this.drawing || !p) { this.lastCell = p; return; }
      // interpolate line between lastCell and p to avoid gaps on fast drag
      if (this.lastCell) this._line(this.lastCell.x, this.lastCell.y, p.x, p.y);
      else this.doc.setPixel(p.x, p.y, this.tool === 'eraser' ? 0 : this.color);
      this.lastCell = p;
      this.view.scheduleRender();
    }

    _up() {
      if (this.selDrag) { this._endSelDrag(); return; }
      if (this.selecting) {
        this.selecting = false;
        this.selStart = null;
        this.onSelectionChange(this.selection);
        return;
      }
      if (this.moving) {
        const pushed = this.moveOrigin && this.moveOrigin.pushed;
        this.moving = false;
        this.moveOrigin = null;
        if (pushed) this._commit();
        return;
      }
      if (this.drawing) {
        this.drawing = false;
        this.lastCell = null;
        this._commit();
      }
    }

    _pick(x, y) {
      const idx = this.doc.getPixel(x, y);
      if (idx >= 0) this.onColorPicked(idx);
    }

    _line(x0, y0, x1, y1) {
      const value = this.tool === 'eraser' ? 0 : this.color;
      let dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
      let err = dx - dy;
      while (true) {
        this.doc.setPixel(x0, y0, value);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 > -dy) { err -= dy; x0 += sx; }
        if (e2 < dx) { err += dx; y0 += sy; }
      }
    }

    _floodFill(sx, sy, value) {
      const d = this.doc;
      const target = d.getPixel(sx, sy);
      if (target === value) return;
      const stack = [[sx, sy]];
      const seen = new Uint8Array(d.pixelCount);
      while (stack.length) {
        const [x, y] = stack.pop();
        if (!d.inBounds(x, y)) continue;
        const i = d.index(x, y);
        if (seen[i]) continue;
        seen[i] = 1;
        if (d.frames[d.activeFrame][i] !== target) continue;
        d.frames[d.activeFrame][i] = value;
        stack.push([x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]);
      }
    }

    _pushHistory() {
      this.onBeforeEdit();
      this.history.push(this.doc.snapshot());
      if (this.history.length > MAX_HISTORY) this.history.shift();
      this.future.length = 0;
    }

    _commit() {
      this.onChange();
      this.onHistoryChange();
    }

    // ---- Marquee selection: move / flip ----
    _validSelection() {
      const s = this.selection;
      if (!s) return null;
      const d = this.doc;
      if (s.frame !== d.activeFrame || s.x < 0 || s.y < 0 ||
          s.x + s.w > d.frameWidth(s.frame) || s.y + s.h > d.frameHeight(s.frame)) {
        this.clearSelection();
        return null;
      }
      return s;
    }

    _hasValidSelection() {
      const s = this.selection;
      if (!s) return false;
      const d = this.doc;
      return s.frame === d.activeFrame && s.x >= 0 && s.y >= 0 &&
        s.x + s.w <= d.frameWidth(s.frame) && s.y + s.h <= d.frameHeight(s.frame);
    }

    _checkSelection() { this._validSelection(); }

    _setSelectionRect(x0, y0, x1, y1) {
      const d = this.doc;
      const fw = d.frameWidth(), fh = d.frameHeight();
      const x = Math.max(0, Math.min(fw - 1, Math.min(x0, x1)));
      const y = Math.max(0, Math.min(fh - 1, Math.min(y0, y1)));
      const x2 = Math.max(0, Math.min(fw - 1, Math.max(x0, x1)));
      const y2 = Math.max(0, Math.min(fh - 1, Math.max(y0, y1)));
      this.selection = { x, y, w: x2 - x + 1, h: y2 - y + 1, frame: d.activeFrame };
      this.view.setSelection(this.selection);
      this.onSelectionChange(this.selection);
    }

    // ---- Marquee handles: edge = resize range, corner = scale pixels ----
    _selHandleDown(e, handle) {
      if (this.tool !== 'select' || !handle) return;
      const sel = this._validSelection();
      if (!sel) return;
      try { if (e.target && e.target.setPointerCapture) e.target.setPointerCapture(e.pointerId); } catch (_) {}
      const p0 = this.view.clientToPixelLoose(e.clientX, e.clientY);
      if (!p0) return;
      const isCorner = handle === 'nw' || handle === 'ne' || handle === 'sw' || handle === 'se';
      this.selDrag = {
        mode: isCorner ? 'scale' : 'resize',
        handle,
        startSel: { x: sel.x, y: sel.y, w: sel.w, h: sel.h, frame: sel.frame },
        startPx: p0,
        baseFrame: isCorner ? this.doc.frames[sel.frame].slice() : null,
        pushed: false,
        last: { x: sel.x, y: sel.y, w: sel.w, h: sel.h },
      };
    }

    _selDragMove(e) {
      const drag = this.selDrag;
      if (!drag) return;
      const p = this.view.clientToPixelLoose(e.clientX, e.clientY);
      if (!p) return;
      if (drag.mode === 'resize') this._resizeSelectionDrag(drag, p);
      else this._scaleSelectionDrag(drag, p);
    }

    // Edge handle drag: only changes the selection rectangle, pixels untouched.
    _resizeSelectionDrag(drag, p) {
      const s = drag.startSel;
      const d = this.doc;
      const fw = d.frameWidth(s.frame), fh = d.frameHeight(s.frame);
      const dx = p.x - drag.startPx.x, dy = p.y - drag.startPx.y;
      let x = s.x, y = s.y, w = s.w, h = s.h;
      if (drag.handle === 'e') {
        w = Math.max(1, Math.min(fw - s.x, s.w + dx));
      } else if (drag.handle === 'w') {
        x = Math.max(0, Math.min(s.x + s.w - 1, s.x + dx));
        w = s.x + s.w - x;
      } else if (drag.handle === 's') {
        h = Math.max(1, Math.min(fh - s.y, s.h + dy));
      } else if (drag.handle === 'n') {
        y = Math.max(0, Math.min(s.y + s.h - 1, s.y + dy));
        h = s.y + s.h - y;
      } else {
        return;
      }
      if (x === drag.last.x && y === drag.last.y && w === drag.last.w && h === drag.last.h) return;
      drag.last = { x, y, w, h };
      this.selection = { x, y, w, h, frame: s.frame };
      this.view.setSelection(this.selection);
      this.onSelectionChange(this.selection);
    }

    // Corner handle drag: stretch the selected pixels (nearest-neighbour) from
    // the opposite corner, with live preview on the frame. Committed on release.
    _scaleSelectionDrag(drag, p) {
      const s = drag.startSel;
      const d = this.doc, fi = s.frame;
      const fw = d.frameWidth(fi), fh = d.frameHeight(fi);
      let x = s.x, y = s.y, w = s.w, h = s.h;
      if (drag.handle === 'se' || drag.handle === 'ne') {
        w = Math.max(1, Math.min(fw - s.x, p.x - s.x + 1));
      } else {
        x = Math.max(0, Math.min(s.x + s.w - 1, p.x));
        w = s.x + s.w - x;
      }
      if (drag.handle === 'se' || drag.handle === 'sw') {
        h = Math.max(1, Math.min(fh - s.y, p.y - s.y + 1));
      } else {
        y = Math.max(0, Math.min(s.y + s.h - 1, p.y));
        h = s.y + s.h - y;
      }
      if (x === drag.last.x && y === drag.last.y && w === drag.last.w && h === drag.last.h) return;
      if (!drag.pushed) { this._pushHistory(); drag.pushed = true; }
      drag.last = { x, y, w, h };

      const frame = d.frames[fi];
      frame.set(drag.baseFrame);
      // Clear the source marquee, then write the scaled copy (transparent
      // source pixels leave the underlying frame untouched, like paste/move).
      for (let r = 0; r < s.h; r++) {
        const off = (s.y + r) * fw + s.x;
        frame.fill(0, off, off + s.w);
      }
      const src = drag.baseFrame;
      for (let r = 0; r < h; r++) {
        const sy = s.y + Math.min(s.h - 1, Math.floor(r * s.h / h));
        const srcRow = sy * fw;
        const dstRow = (y + r) * fw + x;
        for (let c = 0; c < w; c++) {
          const sx = s.x + Math.min(s.w - 1, Math.floor(c * s.w / w));
          const v = src[srcRow + sx];
          if (!v) continue;
          frame[dstRow + c] = v;
        }
      }
      this.selection = { x, y, w, h, frame: fi };
      this.view.setSelection(this.selection);
      this.onSelectionChange(this.selection);
      this.view.render();
    }

    _endSelDrag() {
      const drag = this.selDrag;
      this.selDrag = null;
      if (!drag) return;
      if (drag.mode === 'scale') {
        if (drag.pushed) this._commit();
      } else {
        this.onSelectionChange(this.selection);
      }
    }

    setSelection(rect) {
      if (!rect) { this.clearSelection(); return; }
      const d = this.doc;
      const fw = d.frameWidth(), fh = d.frameHeight();
      const x = Math.max(0, Math.min(fw - 1, rect.x | 0));
      const y = Math.max(0, Math.min(fh - 1, rect.y | 0));
      const w = Math.max(1, Math.min(fw - x, rect.w | 0));
      const h = Math.max(1, Math.min(fh - y, rect.h | 0));
      this.selection = { x, y, w, h, frame: d.activeFrame };
      this.view.setSelection(this.selection);
      this.onSelectionChange(this.selection);
    }

    clearSelection() {
      if (!this.selection) return;
      this.selection = null;
      this.view.setSelection(null);
      this.onSelectionChange(null);
    }

    selectAll() {
      const d = this.doc;
      this.setSelection({ x: 0, y: 0, w: d.frameWidth(), h: d.frameHeight() });
    }

    _clampDelta(dx, dy) {
      const s = this._validSelection();
      if (!s) return [0, 0];
      const d = this.doc;
      const fw = d.frameWidth(s.frame), fh = d.frameHeight(s.frame);
      return [
        Math.max(-s.x, Math.min(fw - s.w - s.x, dx | 0)),
        Math.max(-s.y, Math.min(fh - s.h - s.y, dy | 0)),
      ];
    }

    // Move selected pixels by (dx, dy). When fromBase is given, the frame is
    // restored from that snapshot first (used for live drag-move).
    _moveSelectionBy(dx, dy, fromBase) {
      const s = this._validSelection();
      if (!s) return false;
      const d = this.doc, fi = d.activeFrame;
      const fw = d.frameWidth(fi), fh = d.frameHeight(fi);
      const frame = d.frames[fi];
      const src = fromBase || frame.slice();
      const buf = new Uint8Array(s.w * s.h);
      for (let r = 0; r < s.h; r++) {
        const so = (s.y + r) * fw + s.x;
        for (let c = 0; c < s.w; c++) buf[r * s.w + c] = src[so + c];
      }
      if (fromBase) frame.set(fromBase);
      else {
        for (let r = 0; r < s.h; r++) {
          const off = (s.y + r) * fw + s.x;
          frame.fill(0, off, off + s.w);
        }
      }
      for (let r = 0; r < s.h; r++) {
        const ty = s.y + r + dy;
        if (ty < 0 || ty >= fh) continue;
        for (let c = 0; c < s.w; c++) {
          const v = buf[r * s.w + c];
          if (!v) continue;
          const tx = s.x + c + dx;
          if (tx < 0 || tx >= fw) continue;
          frame[ty * fw + tx] = v;
        }
      }
      this.selection = { x: s.x + dx, y: s.y + dy, w: s.w, h: s.h, frame: fi };
      this.view.setSelection(this.selection);
      this.onSelectionChange(this.selection);
      return true;
    }

    moveSelection(dx, dy) {
      const clamped = this._clampDelta(dx, dy);
      if (!this._validSelection() || (!clamped[0] && !clamped[1])) return false;
      this._pushHistory();
      this._moveSelectionBy(clamped[0], clamped[1]);
      this.view.render();
      this._commit();
      return true;
    }

    flipHorizontal() { return this._flip('h'); }
    flipVertical() { return this._flip('v'); }

    _flip(axis) {
      const d = this.doc, fi = d.activeFrame;
      const s = this._validSelection() || {
        x: 0, y: 0, w: d.frameWidth(fi), h: d.frameHeight(fi), frame: fi,
      };
      const fw = d.frameWidth(fi), frame = d.frames[fi];
      this._pushHistory();
      if (axis === 'h') {
        for (let r = 0; r < s.h; r++) {
          const row = (s.y + r) * fw + s.x;
          for (let c = 0; c < (s.w >> 1); c++) {
            const a = row + c, b = row + s.w - 1 - c;
            const t = frame[a]; frame[a] = frame[b]; frame[b] = t;
          }
        }
      } else {
        for (let r = 0; r < (s.h >> 1); r++) {
          const rowA = (s.y + r) * fw + s.x;
          const rowB = (s.y + s.h - 1 - r) * fw + s.x;
          for (let c = 0; c < s.w; c++) {
            const t = frame[rowA + c]; frame[rowA + c] = frame[rowB + c]; frame[rowB + c] = t;
          }
        }
      }
      this.view.render();
      this._commit();
      return true;
    }

    clearSelectionPixels() {
      const s = this._validSelection();
      if (!s) return false;
      const d = this.doc, fw = d.frameWidth(s.frame), frame = d.frames[s.frame];
      let any = false;
      for (let r = 0; r < s.h && !any; r++) {
        const off = (s.y + r) * fw + s.x;
        for (let c = 0; c < s.w; c++) if (frame[off + c]) { any = true; break; }
      }
      if (!any) return false;
      this._pushHistory();
      for (let r = 0; r < s.h; r++) {
        const off = (s.y + r) * fw + s.x;
        frame.fill(0, off, off + s.w);
      }
      this.view.render();
      this._commit();
      return true;
    }

    // ---- Clipboard: copy / cut / paste ----
    canCopy() { return this._hasValidSelection(); }
    canPaste() { return !!(this.clipboard && this.clipboard.w > 0 && this.clipboard.h > 0); }

    _captureSelectionPixels() {
      const s = this._validSelection();
      if (!s) return null;
      const d = this.doc, fw = d.frameWidth(s.frame), frame = d.frames[s.frame];
      const buf = new Uint8Array(s.w * s.h);
      let any = false;
      for (let r = 0; r < s.h; r++) {
        const so = (s.y + r) * fw + s.x;
        for (let c = 0; c < s.w; c++) {
          const v = frame[so + c];
          buf[r * s.w + c] = v;
          if (v) any = true;
        }
      }
      return { w: s.w, h: s.h, pixels: buf, any };
    }

    copySelection() {
      const cap = this._captureSelectionPixels();
      if (!cap) return false;
      this.clipboard = { w: cap.w, h: cap.h, pixels: cap.pixels };
      this.onClipboardChange();
      return true;
    }

    cutSelection() {
      const cap = this._captureSelectionPixels();
      if (!cap) return false;
      this.clipboard = { w: cap.w, h: cap.h, pixels: cap.pixels };
      this.onClipboardChange();
      if (!cap.any) return true;
      const s = this._validSelection();
      const d = this.doc, fw = d.frameWidth(s.frame), frame = d.frames[s.frame];
      this._pushHistory();
      for (let r = 0; r < s.h; r++) {
        const off = (s.y + r) * fw + s.x;
        frame.fill(0, off, off + s.w);
      }
      this.view.render();
      this._commit();
      return true;
    }

    // Paste clipboard pixels at `at` ({x,y}), at the current selection's top
    // left, or centered when there is no selection. Non-zero pixels overwrite.
    pasteSelection(at) {
      const clip = this.clipboard;
      if (!clip || !clip.w || !clip.h) return false;
      const d = this.doc, fi = d.activeFrame;
      const fw = d.frameWidth(fi), fh = d.frameHeight(fi), frame = d.frames[fi];
      let x, y;
      if (at) { x = at.x | 0; y = at.y | 0; }
      else {
        const s = this._validSelection();
        if (s) { x = s.x; y = s.y; }
        else { x = Math.floor((fw - clip.w) / 2); y = Math.floor((fh - clip.h) / 2); }
      }
      x = Math.max(0, Math.min(fw - 1, x));
      y = Math.max(0, Math.min(fh - 1, y));
      this._pushHistory();
      for (let r = 0; r < clip.h; r++) {
        const ty = y + r;
        if (ty < 0 || ty >= fh) continue;
        for (let c = 0; c < clip.w; c++) {
          const v = clip.pixels[r * clip.w + c];
          if (!v) continue;
          const tx = x + c;
          if (tx < 0 || tx >= fw) continue;
          frame[ty * fw + tx] = v;
        }
      }
      this.selection = {
        x, y, w: Math.min(clip.w, fw - x), h: Math.min(clip.h, fh - y), frame: fi,
      };
      this.view.setSelection(this.selection);
      this.onSelectionChange(this.selection);
      this.view.render();
      this._commit();
      return true;
    }

    _bindKeyboard() {
      window.addEventListener('keydown', (e) => {
        const c = this.view.canvas;
        if (!c || c.offsetParent === null || !c.getClientRects().length) return;
        const t = e.target;
        if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
        const k = (e.key || '').toLowerCase();
        if (e.ctrlKey || e.metaKey) {
          if (e.altKey || e.shiftKey) return;
          if (k === 'c' && this.canCopy()) { e.preventDefault(); this.copySelection(); return; }
          if (k === 'x' && this.canCopy()) { e.preventDefault(); this.cutSelection(); return; }
          if (k === 'v' && this.canPaste()) { e.preventDefault(); this.pasteSelection(); return; }
          if (k === 'a') { e.preventDefault(); this.selectAll(); return; }
          return;
        }
        if (e.altKey) return;
        const dirs = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] };
        if (dirs[k]) {
          const s = this._validSelection();
          if (!s) return;
          e.preventDefault();
          const step = e.shiftKey ? 4 : 1;
          this.moveSelection(dirs[k][0] * step, dirs[k][1] * step);
          return;
        }
        if (k === 'escape') {
          if (this.selection) { e.preventDefault(); this.clearSelection(); }
          return;
        }
        if (k === 'delete' || k === 'backspace') {
          if (this._validSelection()) { e.preventDefault(); this.clearSelectionPixels(); }
          return;
        }
        if (k === 'h') { e.preventDefault(); this.flipHorizontal(); return; }
        if (k === 'v') { e.preventDefault(); this.flipVertical(); return; }
      });
    }

    // Clear the active frame (one-click clear, undoable).
    clear() {
      const frame = this.doc.frames[this.doc.activeFrame];
      let any = false;
      for (let i = 0; i < frame.length; i++) { if (frame[i] !== 0) { any = true; break; } }
      if (!any) return false;
      this._pushHistory();
      this.doc.clear();
      this.view.render();
      this._commit();
      return true;
    }

    undo() {
      if (!this.history.length) return false;
      this.future.push(this.doc.snapshot());
      this.doc.restore(this.history.pop());
      this.view.applySize();
      this._checkSelection();
      this.onHistoryRestore();
      this.onChange();
      this.onHistoryChange();
      return true;
    }

    redo() {
      if (!this.future.length) return false;
      this.history.push(this.doc.snapshot());
      this.doc.restore(this.future.pop());
      this.view.applySize();
      this._checkSelection();
      this.onHistoryRestore();
      this.onChange();
      this.onHistoryChange();
      return true;
    }

    canUndo() { return this.history.length > 0; }
    canRedo() { return this.future.length > 0; }
  }

  function canvasSetPointerCapture(e) {
    try { e.target.setPointerCapture && e.target.setPointerCapture(e.pointerId); } catch (_) {}
  }

  PS.TOOLS = TOOLS;
  PS.ToolController = ToolController;
})(window.PS = window.PS || {});
