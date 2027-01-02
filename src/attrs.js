// attrs.js — item attribute schema, defaults and validation for P's items.
//
// Physical fields written into the sprite prefix (TAMAGO-relative offsets,
// sprite starts at TAMAGO+0x4C):
//   price      u16 BE   TAMAGO+0x6C  (sprite+0x20, 0..65535)
//   hunger     u8       TAMAGO+0x70  (sprite+0x24, 0..6)
//   friendship u8       TAMAGO+0x71  (sprite+0x25, 0..100)
//   guts[5]    u8 x5    TAMAGO+174..178 (sprite+98..102, each 0..9)
//
// Extended user rows (key/value) are kept with the project and returned as
// export metadata only — they are NOT written into the resource JPG because
// no verified offset exists for them on the device.
(function (PS) {
  'use strict';

  const GUTS_KEYS = ['intelligence', 'style', 'charisma', 'gourmet', 'strength'];
  const GUTS_LABELS = {
    intelligence: '智力',
    style: '风格',
    charisma: '魅力',
    gourmet: '美食',
    strength: '力量',
  };

  const ITEM_SPECS = ['wallpaper', 'food', 'snack', 'accessory', 'toy', 'clothes'];

  const BASE_FIELDS = [
    { key: 'hunger', label: '饱腹度', min: 0, max: 6, step: 1, unit: '', tone: 'mint' },
    { key: 'friendship', label: '心情值', min: 0, max: 100, step: 1, unit: '', tone: 'pink' },
    { key: 'price', label: '价格', min: 0, max: 65535, step: 1, unit: 'G', tone: 'plain' },
  ];

  // Per-type defaults: meals focus on hunger, snacks on mood, accessories and
  // toys are mostly priced items with low/zero effects.
  const DEFAULTS = {
    // 壁纸价格/饱腹/心情/GUTS 字段同其它 item（写在 header 属性区）；
    // 模板默认 1000，069 ARBORETUM 壁纸实测 1500、GUTS [0,2,1,0,0]
    wallpaper: { price: 1000, hunger: 0, friendship: 0 },
    food: { price: 300, hunger: 2, friendship: 0 },
    snack: { price: 160, hunger: 0, friendship: 2 },
    accessory: { price: 1000, hunger: 0, friendship: 0 },
    toy: { price: 1000, hunger: 0, friendship: 1 },
    clothes: { price: 1000, hunger: 0, friendship: 0 },
  };

  const GUTS_RULE = { min: 0, max: 9, default: 0, experimental: true };
  const EXT_RULE = { maxRows: 8, maxNameLen: 16, min: 0, max: 65535, step: 1 };
  const PRICE_PRESETS = [80, 150, 300, 500, 1000];

  function isItemSpec(specId) {
    return ITEM_SPECS.indexOf(specId) >= 0;
  }

  function clamp(n, min, max) {
    return Math.max(min, Math.min(max, n));
  }

  function schemaFor(specId) {
    if (!isItemSpec(specId)) return null;
    const def = DEFAULTS[specId];
    const fields = BASE_FIELDS.map(f => Object.assign({}, f, { default: def[f.key] }));
    return {
      specId,
      fields,
      guts: {
        keys: GUTS_KEYS.slice(),
        labels: Object.assign({}, GUTS_LABELS),
        min: GUTS_RULE.min,
        max: GUTS_RULE.max,
        default: GUTS_RULE.default,
        experimental: true,
        write: GUTS_RULE.write,
      },
      ext: Object.assign({}, EXT_RULE),
      pricePresets: PRICE_PRESETS.slice(),
    };
  }

  function defaults(specId) {
    if (!isItemSpec(specId)) return {};
    const def = DEFAULTS[specId];
    const guts = {};
    GUTS_KEYS.forEach(k => { guts[k] = GUTS_RULE.default; });
    return { price: def.price, hunger: def.hunger, friendship: def.friendship, guts, ext: [] };
  }

  // Normalize raw persisted attrs: fill defaults, round to int, clamp to
  // range and collect human-readable warnings (shown in the panel footer and
  // toast when a value was clamped).
  function normalize(specId, raw) {
    const schema = schemaFor(specId);
    if (!schema) return { attrs: {}, warnings: [] };
    const warnings = [];
    const attrs = defaults(specId);
    if (!raw || typeof raw !== 'object') return { attrs, warnings };

    for (const f of schema.fields) {
      const input = raw[f.key];
      if (input == null || input === '') continue;
      const num = Number(input);
      if (!isFinite(num)) {
        warnings.push({ key: f.key, message: f.label + ' 不是有效数字，已使用默认值 ' + f.default });
        continue;
      }
      let v = Math.round(num);
      if (v < f.min || v > f.max) {
        const c = clamp(v, f.min, f.max);
        warnings.push({
          key: f.key,
          message: f.label + ' ' + v + ' 超出范围 ' + f.min + '–' + f.max + '，已调整为 ' + c,
        });
        v = c;
      }
      attrs[f.key] = v;
    }

    if (raw.guts && typeof raw.guts === 'object') {
      for (const k of GUTS_KEYS) {
        const input = raw.guts[k];
        if (input == null || input === '') continue;
        const num = Number(input);
        if (!isFinite(num)) continue;
        let v = Math.round(num);
        if (v < GUTS_RULE.min || v > GUTS_RULE.max) {
          const c = clamp(v, GUTS_RULE.min, GUTS_RULE.max);
          warnings.push({
            key: 'guts.' + k,
            message: '成长维度 ' + GUTS_LABELS[k] + ' ' + v + ' 超出范围 0–9，已调整为 ' + c,
          });
          v = c;
        }
        attrs.guts[k] = v;
      }
    }

    if (Array.isArray(raw.ext)) {
      for (const row of raw.ext) {
        if (attrs.ext.length >= EXT_RULE.maxRows) break;
        if (!row || typeof row !== 'object') continue;
        const name = String(row.name == null ? '' : row.name).trim().slice(0, EXT_RULE.maxNameLen);
        if (!name) continue;
        const num = Number(row.value);
        let v = isFinite(num) ? Math.round(num) : 0;
        if (v < EXT_RULE.min || v > EXT_RULE.max) {
          const c = clamp(v, EXT_RULE.min, EXT_RULE.max);
          warnings.push({
            key: 'ext.' + name,
            message: '自定义属性 ' + name + ' ' + v + ' 超出范围 ' + EXT_RULE.min + '–' + EXT_RULE.max + '，已调整为 ' + c,
          });
          v = c;
        }
        attrs.ext.push({ name, value: v });
      }
    }

    return { attrs, warnings };
  }

  PS.attrs = {
    ITEM_SPECS,
    GUTS_KEYS,
    GUTS_LABELS,
    EXT_RULE,
    PRICE_PRESETS,
    isItemSpec,
    schemaFor,
    defaults,
    normalize,
    clamp,
  };
})(window.PS = window.PS || {});
