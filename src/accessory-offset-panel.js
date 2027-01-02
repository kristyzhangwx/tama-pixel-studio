// accessory-offset-panel.js — panel for the accessory overlay coordinate table
// (4 layer types × 14 frames) stored in doc.meta.accessoryOffsets.
// Classic board: visible for the accessory spec doc; imported accessories display
// the table parsed from their own resource record (TAMAGO 0x102); edits write back
// to doc.meta and feed preview + export.
// VDP designer: shares the panel through opts (isActive/isEditable/getFallbackTable/
// describe/hint/noTableText/sourceId/resetId) for the selected accessory block doc.
(function (PS) {
  'use strict';

  const GROUPS = 4;
  const FRAMES = 14;
  const ANCHOR_X = 0x40;
  const ANCHOR_Y = 0x32;
  const DX_MIN = -ANCHOR_X, DX_MAX = 0xFF - ANCHOR_X;
  const DY_MIN = -ANCHOR_Y, DY_MAX = 0xFF - ANCHOR_Y;

  function cloneTable(t) {
    if (!Array.isArray(t)) return null;
    return t.map(g => Array.isArray(g)
      ? g.map(p => Array.isArray(p) ? [p[0], p[1]] : p)
      : g);
  }

  function isTable(t) {
    if (!Array.isArray(t) || t.length !== GROUPS) return false;
    for (let g = 0; g < GROUPS; g++) {
      if (!Array.isArray(t[g]) || t[g].length !== FRAMES) return false;
      for (let f = 0; f < FRAMES; f++) {
        const p = t[g][f];
        if (!Array.isArray(p) || p.length < 2 || !isFinite(p[0]) || !isFinite(p[1])) return false;
      }
    }
    return true;
  }

  function normalizeTable(t) { return isTable(t) ? cloneTable(t) : null; }

  function sameTable(a, b) {
    if (!a || !b) return a === b;
    return JSON.stringify(a) === JSON.stringify(b);
  }

  function zeroTable() {
    const t = [];
    for (let g = 0; g < GROUPS; g++) {
      const grp = [];
      for (let f = 0; f < FRAMES; f++) grp.push([0, 0]);
      t.push(grp);
    }
    return t;
  }

  function templateTable() {
    const enc = PS.spriteEncoder;
    if (enc && enc.TEMPLATES && enc.TEMPLATES.accessory &&
        typeof enc.extractAccessoryOffsets === 'function') {
      return normalizeTable(enc.extractAccessoryOffsets(enc.TEMPLATES.accessory.prefix));
    }
    return null;
  }

  function mk(tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text != null) el.textContent = text;
    return el;
  }

  function createAccessoryOffsetPanel(opts) {
    const host = opts.host;
    const getDoc = opts.getDoc || (() => null);
    const notify = opts.onChange || function () {};
    const beforeEdit = opts.beforeEdit || function () {};
    const toast = opts.toast || function () {};
    const isClassicAccessory = (doc) => !!(doc && doc.specId === 'accessory');
    const isActive = opts.isActive || isClassicAccessory;
    const isEditable = opts.isEditable || ((doc) => isClassicAccessory(doc));
    const getFallbackTable = opts.getFallbackTable || templateTable;
    const describe = opts.describe || null;
    const hintText = opts.hint || '调整饰品在各帧上的位置；导入饰品时会带出原文件里的位置。';
    const noTableText = opts.noTableText || '该素材没有自带位置表。';
    const sourceId = opts.sourceId || 'accessoryOffsetSource';
    const resetId = opts.resetId || 'accessoryOffsetReset';

    let activeGroup = 0;
    let refs = {};

    function state() {
      const doc = getDoc();
      const meta = (doc && doc.meta) || {};
      const own = normalizeTable(meta.accessoryOffsets);
      const orig = normalizeTable(meta.accessoryOffsetsOriginal);
      const def = getFallbackTable(doc);
      const origin = meta.accessoryOffsetsOrigin || (own ? 'saved' : 'template');
      return {
        doc, meta, own: !!own, origin,
        table: cloneTable(own || orig || def || zeroTable()),
        orig: cloneTable(orig || (own ? null : def)),
        hasTable: !!(own || orig || def),
      };
    }

    function sourceLabel(st) {
      if (!st.own && !st.orig) return '默认模板值';
      let base;
      if (st.origin === 'resource') base = '资源值';
      else if (st.origin === 'template') base = '默认模板值';
      else base = '已保存值';
      if (st.orig && !sameTable(st.table, st.orig)) base += ' · 已修改';
      return base;
    }

    function describeLabel(st) {
      if (describe) return describe(st);
      return sourceLabel(st);
    }

    function ensureTable(doc) {
      if (!doc.meta) doc.meta = {};
      let t = normalizeTable(doc.meta.accessoryOffsets);
      if (!t) {
        t = normalizeTable(doc.meta.accessoryOffsetsOriginal) || getFallbackTable(doc) || zeroTable();
        doc.meta.accessoryOffsets = cloneTable(t);
        if (!doc.meta.accessoryOffsetsOriginal) doc.meta.accessoryOffsetsOriginal = cloneTable(t);
        if (!doc.meta.accessoryOffsetsOrigin) doc.meta.accessoryOffsetsOrigin = 'template';
      }
      return t;
    }

    function updateMetaText() {
      const st = state();
      if (refs.sub) refs.sub.textContent = describeLabel(st);
      if (refs.reset) {
        const orig = st.orig;
        refs.reset.disabled = !orig || sameTable(st.table, orig);
        refs.reset.textContent = st.origin === 'resource' ? '恢复资源值' : '恢复默认值';
      }
    }

    function renderGrid() {
      if (!refs.grid) return;
      const st = state();
      refs.grid.innerHTML = '';
      if (!st.doc || !st.hasTable) return;
      const editable = !!isEditable(st.doc, st);
      const group = st.table[activeGroup] || [];
      for (let f = 0; f < FRAMES; f++) {
        const pair = group[f] || [0, 0];
        const cell = mk('div', 'aop-cell');
        cell.dataset.group = String(activeGroup);
        cell.dataset.frame = String(f);
        const head = mk('div', 'aop-cell-head');
        head.appendChild(mk('span', '', '帧' + (f + 1)));
        const rawEl = mk('span', 'aop-raw', '横向 ' + pair[0] + ' / 纵向 ' + pair[1]);
        head.appendChild(rawEl);
        cell.appendChild(head);

        const inputs = mk('div', 'aop-cell-inputs');
        const dxIn = document.createElement('input');
        dxIn.type = 'number';
        dxIn.className = 'aop-input aop-dx';
        dxIn.step = '1';
        dxIn.min = String(DX_MIN);
        dxIn.max = String(DX_MAX);
        dxIn.value = String(pair[0]);
        dxIn.dataset.field = 'dx';
        dxIn.disabled = !editable;
        dxIn.setAttribute('aria-label', '第 ' + (activeGroup + 1) + ' 组 帧' + (f + 1) + ' 横向');
        const dyIn = document.createElement('input');
        dyIn.type = 'number';
        dyIn.className = 'aop-input aop-dy';
        dyIn.step = '1';
        dyIn.min = String(DY_MIN);
        dyIn.max = String(DY_MAX);
        dyIn.value = String(pair[1]);
        dyIn.dataset.field = 'dy';
        dyIn.disabled = !editable;
        dyIn.setAttribute('aria-label', '第 ' + (activeGroup + 1) + ' 组 帧' + (f + 1) + ' 纵向');
        inputs.appendChild(dxIn);
        inputs.appendChild(dyIn);
        cell.appendChild(inputs);
        refs.grid.appendChild(cell);

        const bind = (el, field) => {
          el.addEventListener('change', () => {
            const raw = String(el.value == null ? '' : el.value).trim();
            const lo = field === 'dx' ? DX_MIN : DY_MIN;
            const hi = field === 'dx' ? DX_MAX : DY_MAX;
            let n = Number(raw);
            const cur = state();
            const curPair = (cur.table[activeGroup] && cur.table[activeGroup][f]) || [0, 0];
            if (raw === '' || !isFinite(n)) {
              el.value = String(field === 'dx' ? curPair[0] : curPair[1]);
              toast('坐标必须是整数', 'warn');
              return;
            }
            n = Math.round(n);
            if (n < lo || n > hi) {
              const c = Math.max(lo, Math.min(hi, n));
              toast('位置超出范围 ' + lo + '–' + hi + '，已调整为 ' + c, 'warn');
              n = c;
            }
            const oldVal = field === 'dx' ? curPair[0] : curPair[1];
            if (oldVal === n) { el.value = String(n); return; }
            const doc = getDoc();
            if (!doc || !isEditable(doc, state())) return;
            beforeEdit();
            const table = ensureTable(doc);
            const target = table[activeGroup] && table[activeGroup][f];
            if (!target) { el.value = String(oldVal); return; }
            if (field === 'dx') target[0] = n; else target[1] = n;
            doc.meta.accessoryOffsets = table;
            el.value = String(n);
            rawEl.textContent = '横向 ' + target[0] + ' / 纵向 ' + target[1];
            updateMetaText();
            notify();
          });
        };
        bind(dxIn, 'dx');
        bind(dyIn, 'dy');
      }
    }

    function refresh() {
      const doc = getDoc();
      if (!host) return;
      const show = !!(doc && isActive(doc));
      host.hidden = !show;
      if (!show) { host.innerHTML = ''; refs = {}; return; }
      const st = state();
      if (activeGroup < 0 || activeGroup >= GROUPS) activeGroup = 0;
      host.innerHTML = '';
      refs = {};

      const head = mk('div', 'panel-head');
      head.appendChild(mk('h2', '', '饰品位置表'));
      const sub = mk('span', 'panel-sub', '');
      sub.id = sourceId;
      refs.sub = sub;
      head.appendChild(sub);
      host.appendChild(head);

      if (!st.hasTable) {
        host.appendChild(mk('div', 'aop-hint', noTableText));
        updateMetaText();
        return;
      }

      const tabs = mk('div', 'aop-tabs');
      tabs.setAttribute('role', 'tablist');
      for (let g = 0; g < GROUPS; g++) {
        const btn = mk('button', 'aop-tab' + (g === activeGroup ? ' active' : ''), '第 ' + (g + 1) + ' 组');
        btn.type = 'button';
        btn.dataset.group = String(g);
        btn.setAttribute('role', 'tab');
        btn.setAttribute('aria-selected', g === activeGroup ? 'true' : 'false');
        btn.addEventListener('click', () => {
          activeGroup = g;
          const all = host.querySelectorAll('.aop-tab');
          for (let i = 0; i < all.length; i++) {
            const on = Number(all[i].dataset.group) === activeGroup;
            all[i].classList.toggle('active', on);
            all[i].setAttribute('aria-selected', on ? 'true' : 'false');
          }
          renderGrid();
          updateMetaText();
        });
        tabs.appendChild(btn);
      }
      host.appendChild(tabs);

      const grid = mk('div', 'aop-grid');
      refs.grid = grid;
      host.appendChild(grid);

      const hint = mk('div', 'aop-hint', hintText);
      host.appendChild(hint);

      const actions = mk('div', 'aop-actions');
      const reset = mk('button', 'aop-reset', '恢复资源值');
      reset.type = 'button';
      reset.id = resetId;
      reset.addEventListener('click', () => {
        const d = getDoc();
        if (!d || !isEditable(d, state())) return;
        const st = state();
        if (!st.orig) return;
        beforeEdit();
        if (!d.meta) d.meta = {};
        d.meta.accessoryOffsets = cloneTable(st.orig);
        notify();
        refresh();
        toast(st.origin === 'resource' ? '已恢复导入时的位置' : '已恢复默认位置', 'ok');
      });
      refs.reset = reset;
      actions.appendChild(reset);
      host.appendChild(actions);

      renderGrid();
      updateMetaText();
    }

    return {
      refresh,
      getActiveGroup: () => activeGroup,
      setActiveGroup: (g) => { activeGroup = Math.max(0, Math.min(GROUPS - 1, g | 0)); refresh(); },
    };
  }

  PS.createAccessoryOffsetPanel = createAccessoryOffsetPanel;
})(window.PS = window.PS || {});
