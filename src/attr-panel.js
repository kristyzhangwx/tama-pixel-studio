// attr-panel.js — right-sidebar attribute card for item resources
// (food / snack / accessory / toy). Renders sliders + numeric inputs, price
// presets, collapsible extended fields (GUTS + custom key/value rows) and a
// footer hint that shows which resource bytes the attributes map to.
//
// The panel only touches doc.meta.attrs and local DOM nodes on input so
// dragging a slider never rebuilds the panel or loses focus.
(function (PS) {
  'use strict';

  function createAttrPanel(opts) {
    const host = opts.host;
    const getDoc = opts.getDoc;
    const notify = opts.onChange || function () {};
    const toast = opts.toast || function () {};

    let doc = null;
    let spec = null;
    let schema = null;
    let current = null;
    let refs = {};
    let extExpanded = false;

    function t(key, fallback) {
      const v = PS.i18n && PS.i18n.t ? PS.i18n.t(key) : key;
      return v === key ? (fallback || key) : v;
    }

    function mk(tag, cls, text) {
      const node = document.createElement(tag);
      if (cls) node.className = cls;
      if (text != null) node.textContent = text;
      return node;
    }

    function fieldByKey(key) {
      return schema.fields.find(f => f.key === key);
    }

    function refresh() {
      doc = getDoc ? getDoc() : null;
      spec = doc && doc.specId ? PS.getSpec(doc.specId) : null;
      schema = spec && PS.attrs ? PS.attrs.schemaFor(spec.id) : null;
      if (!doc || !spec || !spec.hasAttrs || !schema) {
        host.hidden = true;
        host.innerHTML = '';
        current = null;
        refs = {};
        return;
      }
      host.hidden = false;
      if (!doc.meta || typeof doc.meta !== 'object') doc.meta = {};
      const norm = PS.attrs.normalize(spec.id, doc.meta.attrs);
      doc.meta.attrs = norm.attrs;
      current = norm.attrs;
      build(norm.warnings);
    }

    function build(initialWarnings) {
      host.innerHTML = '';
      refs = { fields: {}, guts: {}, extRows: [] };

      // Header: title + type pill + reset button
      const head = mk('div', 'panel-head attr-head');
      const left = mk('div', 'attr-head-left');
      left.appendChild(mk('h2', null, t('attrTitle', '属性')));
      left.appendChild(mk('span', 'attr-pill attr-pill-' + spec.id, spec.label));
      head.appendChild(left);
      const resetBtn = mk('button', 'attr-reset', t('attrReset', '恢复默认'));
      resetBtn.type = 'button';
      resetBtn.title = '恢复该类型的默认属性';
      resetBtn.addEventListener('click', resetDefaults);
      head.appendChild(resetBtn);
      host.appendChild(head);

      // Numeric rows: hunger / friendship / price
      const rows = mk('div', 'attr-rows');
      schema.fields.forEach(f => {
        const row = mk('div', 'attr-row attr-row-' + f.tone);
        row.dataset.key = f.key;

        const label = mk('label', 'attr-row-label');
        label.htmlFor = 'attrNum-' + f.key;
        label.appendChild(mk('span', 'attr-dot dot-' + f.tone));
        label.appendChild(mk('span', 'attr-name', f.label));
        row.appendChild(label);

        const range = document.createElement('input');
        range.type = 'range';
        range.className = 'attr-range';
        range.min = f.min; range.max = f.max; range.step = f.step;
        range.setAttribute('aria-label', f.label);
        row.appendChild(range);

        const num = document.createElement('input');
        num.type = 'number';
        num.className = 'attr-num';
        num.id = 'attrNum-' + f.key;
        num.min = f.min; num.max = f.max; num.step = f.step;
        num.inputMode = 'numeric';
        num.setAttribute('aria-label', f.label);
        row.appendChild(num);

        if (f.unit) row.appendChild(mk('span', 'attr-unit', f.unit));

        range.addEventListener('input', () => {
          const v = PS.attrs.clamp(Math.round(Number(range.value) || 0), f.min, f.max);
          current[f.key] = v;
          syncField(f.key);
          pushAttrs();
        });
        num.addEventListener('input', () => {
          const raw = num.value.trim();
          if (raw === '') return;
          const n = Number(raw);
          if (!isFinite(n) || n < f.min || n > f.max) return; // wait for change to clamp
          const v = Math.round(n);
          current[f.key] = v;
          syncField(f.key);
          pushAttrs();
        });
        num.addEventListener('change', () => commitNumber(f.key, num));
        num.addEventListener('blur', () => commitNumber(f.key, num));

        refs.fields[f.key] = { range, num, row };
        rows.appendChild(row);
      });
      host.appendChild(rows);

      // Price presets
      const presets = mk('div', 'attr-presets');
      presets.appendChild(mk('span', 'attr-presets-label', t('attrPresets', '价格快捷')));
      const presetList = mk('div', 'attr-preset-list');
      schema.pricePresets.forEach(p => {
        const chip = mk('button', 'attr-chip', String(p));
        chip.type = 'button';
        chip.dataset.price = p;
        chip.addEventListener('click', () => setPricePreset(p));
        presetList.appendChild(chip);
      });
      refs.presetChips = () => presetList.querySelectorAll('.attr-chip');
      presets.appendChild(presetList);
      host.appendChild(presets);

      // Extended collapsible section
      const ext = mk('div', 'attr-ext');
      const toggle = mk('button', 'attr-ext-toggle');
      toggle.type = 'button';
      toggle.setAttribute('aria-expanded', extExpanded ? 'true' : 'false');
      const chev = mk('span', 'attr-chev', extExpanded ? '▾' : '▸');
      toggle.appendChild(chev);
      toggle.appendChild(mk('span', 'attr-ext-title', t('attrExtended', '扩展属性')));
      toggle.appendChild(mk('span', 'attr-ext-badge', t('attrExperimental', '实验性')));
      toggle.addEventListener('click', () => {
        extExpanded = !extExpanded;
        toggle.setAttribute('aria-expanded', extExpanded ? 'true' : 'false');
        chev.textContent = extExpanded ? '▾' : '▸';
        extBody.hidden = !extExpanded;
      });
      ext.appendChild(toggle);

      const extBody = mk('div', 'attr-ext-body');
      extBody.hidden = !extExpanded;

      // GUTS five dimensions (0..9)
      const gutsGrid = mk('div', 'attr-guts');
      schema.guts.keys.forEach(key => {
        const cell = mk('label', 'attr-guts-cell');
        cell.title = schema.guts.labels[key] + '（0–9）';
        cell.appendChild(mk('span', 'attr-guts-name', schema.guts.labels[key]));
        const input = document.createElement('input');
        input.type = 'number';
        input.className = 'attr-guts-input';
        input.min = schema.guts.min;
        input.max = schema.guts.max;
        input.step = 1;
        input.inputMode = 'numeric';
        input.setAttribute('aria-label', '成长维度 ' + schema.guts.labels[key]);
        input.addEventListener('input', () => {
          const raw = input.value.trim();
          if (raw === '') return;
          const n = Number(raw);
          if (!isFinite(n) || n < schema.guts.min || n > schema.guts.max) return;
          current.guts[key] = Math.round(n);
          pushAttrs();
        });
        input.addEventListener('change', () => {
          const raw = input.value.trim();
          const n = Number(raw);
          if (raw === '' || !isFinite(n)) {
            input.value = current.guts[key];
            return;
          }
          let v = Math.round(n);
          if (v < schema.guts.min || v > schema.guts.max) {
            const c = PS.attrs.clamp(v, schema.guts.min, schema.guts.max);
            toast('成长维度 ' + schema.guts.labels[key] + ' ' + v + ' 超出范围 0–9，已调整为 ' + c, 'warn');
            v = c;
          }
          current.guts[key] = v;
          input.value = v;
          pushAttrs();
        });
        cell.appendChild(input);
        gutsGrid.appendChild(cell);
        refs.guts[key] = input;
      });
      extBody.appendChild(gutsGrid);

      const customLabel = mk('div', 'attr-custom-head');
      customLabel.appendChild(mk('span', 'attr-custom-title', t('attrCustomTitle', '自定义属性')));
      customLabel.appendChild(mk('span', 'attr-custom-note', t('attrCustomNote', '仅随工程保存，不写入 JPG')));
      extBody.appendChild(customLabel);

      const list = mk('div', 'attr-custom-list');
      extBody.appendChild(list);
      refs.extList = list;

      const addBtn = mk('button', 'attr-add-row', t('attrAdd', '+ 添加属性'));
      addBtn.type = 'button';
      addBtn.addEventListener('click', addExtRow);
      extBody.appendChild(addBtn);

      ext.appendChild(extBody);
      host.appendChild(ext);

      // Footer hint + validation status
      const hint = mk('div', 'attr-hint');
      hint.appendChild(mk('div', 'attr-hint-fields',
        t('attrWriteHint', '导出时会写入价格、饱腹、心情等属性')));
      const status = mk('div', 'attr-hint-status');
      hint.appendChild(status);
      refs.hint = hint;
      refs.status = status;
      host.appendChild(hint);

      syncAll();
      updateStatus(initialWarnings);
    }

    function syncAll() {
      if (!schema) return;
      schema.fields.forEach(f => syncField(f.key));
      schema.guts.keys.forEach(k => { if (refs.guts[k]) refs.guts[k].value = current.guts[k]; });
      renderExtRows();
    }

    function syncField(key) {
      const f = refs.fields[key];
      const def = fieldByKey(key);
      if (!f || !def) return;
      const v = current[key];
      f.range.value = v;
      f.num.value = v;
      const pct = def.max === def.min ? 0 : ((v - def.min) / (def.max - def.min)) * 100;
      f.range.style.setProperty('--fill', pct.toFixed(1) + '%');
      f.num.classList.remove('invalid');
      if (refs.presetChips) {
        refs.presetChips().forEach(chip => {
          chip.classList.toggle('active', def.key === 'price' && +chip.dataset.price === v);
        });
      }
    }

    function commitNumber(key, input) {
      const f = fieldByKey(key);
      const raw = String(input.value).trim();
      const n = Number(raw);
      if (raw === '' || !isFinite(n)) {
        toast(f.label + ' 需为 ' + f.min + '–' + f.max + ' 的数字', 'warn');
        syncField(key);
        return;
      }
      let v = Math.round(n);
      if (v < f.min || v > f.max) {
        const c = PS.attrs.clamp(v, f.min, f.max);
        toast(f.label + ' ' + v + ' 超出范围 ' + f.min + '–' + f.max + '，已调整为 ' + c, 'warn');
        v = c;
      }
      if (current[key] === v && String(input.value) === String(v)) return;
      current[key] = v;
      syncField(key);
      input.value = v;
      pushAttrs();
    }

    function setPricePreset(price) {
      current.price = price;
      syncField('price');
      pushAttrs();
      toast('价格已设为 ' + price + ' G', 'ok');
    }

    function resetDefaults() {
      const res = PS.attrs.normalize(spec.id, PS.attrs.defaults(spec.id));
      current = res.attrs;
      doc.meta.attrs = current;
      syncAll();
      updateStatus([]);
      notify();
      toast('已恢复 ' + spec.label + ' 默认属性', 'ok');
    }

    function renderExtRows() {
      if (!refs.extList) return;
      refs.extList.innerHTML = '';
      refs.extRows = [];
      (current.ext || []).forEach((row, index) => {
        const rowEl = mk('div', 'attr-ext-row');
        const nameInput = document.createElement('input');
        nameInput.type = 'text';
        nameInput.className = 'attr-ext-name';
        nameInput.maxLength = schema.ext.maxNameLen;
        nameInput.placeholder = t('attrCustomName', '属性名称');
        nameInput.spellcheck = false;
        nameInput.value = row.name || '';
        nameInput.addEventListener('input', () => {
          row.name = nameInput.value;
          pushAttrs();
        });
        rowEl.appendChild(nameInput);

        const valInput = document.createElement('input');
        valInput.type = 'number';
        valInput.className = 'attr-ext-value';
        valInput.min = schema.ext.min;
        valInput.max = schema.ext.max;
        valInput.step = schema.ext.step;
        valInput.inputMode = 'numeric';
        valInput.placeholder = t('attrCustomValue', '数值');
        valInput.value = row.value == null ? 0 : row.value;
        valInput.addEventListener('input', () => {
          const raw = valInput.value.trim();
          if (raw === '') return;
          const n = Number(raw);
          if (!isFinite(n) || n < schema.ext.min || n > schema.ext.max) return;
          row.value = Math.round(n);
          pushAttrs();
        });
        valInput.addEventListener('change', () => {
          const raw = valInput.value.trim();
          const n = Number(raw);
          if (raw === '' || !isFinite(n)) {
            row.value = 0;
            valInput.value = 0;
            pushAttrs();
            return;
          }
          let v = Math.round(n);
          if (v < schema.ext.min || v > schema.ext.max) {
            const c = PS.attrs.clamp(v, schema.ext.min, schema.ext.max);
            toast('自定义属性数值 ' + v + ' 超出范围 ' + schema.ext.min + '–' + schema.ext.max + '，已调整为 ' + c, 'warn');
            v = c;
          }
          row.value = v;
          valInput.value = v;
          pushAttrs();
        });
        rowEl.appendChild(valInput);

        const delBtn = mk('button', 'attr-ext-del', '×');
        delBtn.type = 'button';
        delBtn.title = t('attrDelete', '删除属性');
        delBtn.setAttribute('aria-label', '删除属性');
        delBtn.addEventListener('click', () => {
          current.ext.splice(index, 1);
          renderExtRows();
          pushAttrs();
        });
        rowEl.appendChild(delBtn);
        refs.extList.appendChild(rowEl);
        refs.extRows.push(rowEl);
      });
    }

    function addExtRow() {
      if (current.ext.length >= schema.ext.maxRows) {
        toast('最多添加 ' + schema.ext.maxRows + ' 个自定义属性', 'warn');
        return;
      }
      const row = { name: '', value: 0 };
      current.ext.push(row);
      renderExtRows();
      pushAttrs();
      const rows = refs.extList.querySelectorAll('.attr-ext-row');
      const last = rows[rows.length - 1];
      if (last) {
        const input = last.querySelector('.attr-ext-name');
        if (input) input.focus();
      }
    }

    function updateStatus(warnings) {
      if (!refs.status) return;
      const list = warnings || PS.attrs.normalize(spec.id, current).warnings;
      if (list.length) {
        refs.hint.classList.add('attr-hint-warn');
        refs.status.className = 'attr-hint-status attr-status-warn';
        refs.status.textContent = '⚠ ' + list[0].message;
      } else {
        refs.hint.classList.remove('attr-hint-warn');
        refs.status.className = 'attr-hint-status attr-status-ok';
        refs.status.textContent = t('attrValid', '✓ 属性设置完成，导出时生效');
      }
    }

    function pushAttrs() {
      if (!doc) return;
      if (!doc.meta) doc.meta = {};
      doc.meta.attrs = current;
      updateStatus();
      notify();
    }

    function getWarnings() {
      if (!schema || !current) return [];
      return PS.attrs.normalize(spec.id, current).warnings;
    }

    return {
      refresh,
      getAttrs: () => current,
      getWarnings,
    };
  }

  PS.createAttrPanel = createAttrPanel;
})(window.PS = window.PS || {});
