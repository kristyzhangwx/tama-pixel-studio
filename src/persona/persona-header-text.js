// persona-header-text.js — VDP blob 头部「台词文案 + 角色名」的解码与编码（§121.7）
//
// 依据 docs/research/vdp-status.md §121.7 与全 50 卡实测：
//   blob 的 0x4a..0xf2 是 7 个固定起点、零填充对齐的文本槽：
//     slot0 0x4a  birthday（固定 "birthday."）
//     slot1 0x62  求婚台词（长时可跨到 0x7a，即 0x62..0x91 共 48B）
//     slot2 0x7a  饿了/食物台词（slot1 未跨槽时独立存在，否则并入 slot1）
//     slot3 0x92  零食台词
//     slot4 0xaa  玩台词
//     slot5 0xc2  装扮台词
//     slot6 0xda  角色名（如 ichigotchi）
//   0xf2..0x104 为 0xFF 填充；槽之间以 0x00 零填充分隔。
//
// 字符码表（自定义，非 ASCII）：
//   0xE0..0xF9 -> a..z (ch = 0x61 + code - 0xE0)
//   0x6C       -> 空格
//   0x5C/0x5D/0x52 -> 句点 '.'
//   0x6E/0x6F/0x70/0x53 -> 音符 '♪'
//   0x61/0x62/0x63/0x64/0x65/0x71/0x5A 等 -> 标点/装饰符（未完全定名，保留 {xx}）
//
// 注意：上述码表用于台词文案与角色名槽（0x4a..0xf1，后接 0x00 00 与 0xFF 填充；块0 是
// 0x1c 起 384B 角色块的一部分）。食物/零食/饰品等名称与价格在安装脚本解压后的 blob 记录链里：
// 记录 body +0x5E 起为字形码名字（普通记录最多 9B；类别 10 为 8B），+0x6C 为价格 u16BE
// （类别 4/5/6/8/9/13）；字形码 0x61=▽、0x63=★，详见 docs/research/vdp-single-card-structure.md、
// docs/research/vdp-items-decoded.md（工具 tools/decode-vdp-items.js）与 vdp-mapping.md §3.8。
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else {
    root.PS = root.PS || {};
    root.PS.VdpHeaderText = factory();
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  const TEXT_START = 0x4a;
  const TEXT_END = 0xf2;
  const SLOT_STARTS = [0x4a, 0x62, 0x7a, 0x92, 0xaa, 0xc2, 0xda];
  const SLOT_NAMES = [
    'birthday', 'proposal', 'hungry', 'snack', 'play', 'dress', 'name'
  ];
  const SLOT_LABELS = [
    '生日台词', '求婚台词', '饿了/食物台词', '零食台词', '玩台词', '装扮台词', '角色名'
  ];
  // 短路名（角色名截断，如 ichigotch）：0x1060 起，后接 0 填充；0x1058..0x1060 为二进制头不可碰
  const SHORT_NAME_START = 0x1060;
  const SHORT_NAME_END = 0x106e;

  const CHAR_PUNCT = { 0x6c: ' ', 0x5c: '.', 0x5d: '.', 0x52: '.',
                       0x6e: '♪', 0x6f: '♪', 0x70: '♪', 0x53: '♪' };
  const ENC_PUNCT = { ' ': 0x6c, '.': 0x5c, '♪': 0x6e };

  function decodeByte(c) {
    if (c >= 0xe0 && c <= 0xf9) return String.fromCharCode(0x61 + c - 0xe0);
    if (Object.prototype.hasOwnProperty.call(CHAR_PUNCT, c)) return CHAR_PUNCT[c];
    return null; // 未知/控制字节
  }

  function encodeChar(ch) {
    if (ch >= 'a' && ch <= 'z') return 0xe0 + (ch.charCodeAt(0) - 0x61);
    if (Object.prototype.hasOwnProperty.call(ENC_PUNCT, ch)) return ENC_PUNCT[ch];
    return null;
  }

  function decodeText(bytes) {
    let out = '';
    const unknown = [];
    for (let i = 0; i < bytes.length; i++) {
      const c = bytes[i];
      if (c === 0x00 || c === 0xff) continue;
      const d = decodeByte(c);
      if (d === null) {
        unknown.push(c);
        out += '{' + (c < 16 ? '0' : '') + c.toString(16) + '}';
      } else {
        out += d;
      }
    }
    return { text: out.trim(), unknown: unknown };
  }

  function encodeText(text) {
    const out = [];
    const s = String(text);
    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      // `{xx}` placeholder emitted by decodeText() for unknown bytes -> raw byte.
      if (ch === '{') {
        const m = /^\{([0-9a-fA-F]{2})\}/.exec(s.slice(i));
        if (m) {
          out.push(parseInt(m[1], 16));
          i += 3;
          continue;
        }
        throw new Error('花括号占位符格式不正确: ' + JSON.stringify(s.slice(i)));
      }
      const b = encodeChar(ch);
      if (b === null) throw new Error('角色名/台词只支持 a-z、空格、句点、音符 ♪: ' + JSON.stringify(ch));
      out.push(b);
    }
    return Uint8Array.from(out);
  }

  /**
   * 解析 blob 的 7 个文本槽。返回 { ok, slots: [{ index, key, label, offset, end, text, raw, unknown }] }
   * 每个槽的范围是 [SLOT_STARTS[k], SLOT_STARTS[k+1] 或 TEXT_END)，槽内取首个零分隔的非空段
   * （slot1 的求婚台词可跨到 slot2，此时 slot2 为己用，标记 mergedInto=1）。
   */
  function parseHeaderTexts(blob) {
    const b = blob instanceof Uint8Array ? blob : new Uint8Array(blob);
    if (b.length < TEXT_END) return { ok: false, error: '文件内容不完整，无文本区' };
    const slots = [];
    for (let k = 0; k < SLOT_STARTS.length; k++) {
      const start = SLOT_STARTS[k];
      const end = k + 1 < SLOT_STARTS.length ? SLOT_STARTS[k + 1] : TEXT_END;
      // 跳过前导零，取到第一个零或 0xFF 为止
      let i = start;
      while (i < end && b[i] === 0x00) i++;
      let j = i;
      while (j < TEXT_END && b[j] !== 0x00 && b[j] !== 0xff) j++;
      const raw = b.subarray(i, j);
      const dec = decodeText(raw);
      slots.push({
        index: k, key: SLOT_NAMES[k], label: SLOT_LABELS[k],
        offset: start, end: end, dataOffset: i, dataEnd: j,
        text: dec.text, raw: raw, unknown: dec.unknown,
        mergedInto: null
      });
    }
    // 检测 slot1 跨槽：若 slot1 的 dataEnd 超过 slot2 起点，则 slot2 并入 slot1
    if (slots[1].dataEnd > SLOT_STARTS[2]) {
      slots[2].mergedInto = 1;
      slots[2].text = '';
      slots[2].raw = new Uint8Array(0);
      slots[2].unknown = [];
    }
    // 短路名 0x1060..0x106e：47/50 为纯文本截断名，其余为二进制/空
    let snRaw = b.subarray(SHORT_NAME_START, SHORT_NAME_END);
    let snEnd = snRaw.length;
    for (let i = 0; i < snRaw.length; i++) {
      if (snRaw[i] === 0x00 || snRaw[i] === 0xff) { snEnd = i; break; }
    }
    const snDec = decodeText(snRaw.subarray(0, snEnd));
    const shortNameEditable = snDec.unknown.length === 0 && snDec.text.length >= 3;
    return {
      ok: true,
      slots: slots,
      name: slots[6].text,
      birthday: slots[0].text,
      shortName: shortNameEditable ? snDec.text : '',
      shortNameEditable: shortNameEditable,
      lines: slots.slice(0, 6).map(function (s) { return s.text; })
    };
  }

  /**
   * 把编辑后的文本写回 blob 副本。只改 0x4a..0xf2 与短路名 0x1060..0x106e，零填充对齐。
   * 采用「按段起点原位写回、不得超过该槽区间」的保守策略，以防止新文本覆盖相邻槽；
   * 若超出则返回 error（不修改 blob）。跨槽的 proposal 可写满 slot1+slot2 区间（0x62..0x92），
   * 此时 hungry 槽已并入 proposal，须跳过 hungry 字段。
   *
   * @param {Uint8Array} blob 原始解压 blob
   * @param {Object} fields { birthday, proposal, hungry, snack, play, dress, name, shortName }
   * @returns {{ok:boolean, blob?:Uint8Array, error?:string}}
   */
  function buildEditedBlob(blob, fields) {
    const b = new Uint8Array(blob);
    if (b.length < TEXT_END) return { ok: false, error: '文件内容不完整' };
    const parsed = parseHeaderTexts(b);
    if (!parsed.ok) return parsed;
    const merged = parsed.slots[2].mergedInto === 1;
    const keyToSlot = {
      birthday: 0, proposal: 1, hungry: 2, snack: 3, play: 4, dress: 5, name: 6
    };
    for (const key of Object.keys(fields)) {
      if (fields[key] === undefined || fields[key] === null) continue;
      if (key === 'shortName') {
        if (!parsed.shortNameEditable) {
          return { ok: false, error: '该卡片的短路名不支持编辑' };
        }
        let snEnc;
        try {
          snEnc = encodeText(String(fields.shortName));
        } catch (e) {
          return { ok: false, error: e.message };
        }
        const snCap = SHORT_NAME_END - SHORT_NAME_START - 1;
        if (snEnc.length > snCap) {
          return { ok: false, error: '短路名过长（最多 ' + snCap + ' 字，当前 ' + snEnc.length + ' 字）' };
        }
        b.fill(0x00, SHORT_NAME_START, SHORT_NAME_END);
        b.set(snEnc, SHORT_NAME_START);
        continue;
      }
      const k = keyToSlot[key];
      if (k === undefined) continue;
      const slot = parsed.slots[k];
      if (slot.mergedInto !== null) {
        return { ok: false, error: '该台词已与前一段长台词合并，暂不支持单独编辑' };
      }
      let enc;
      try {
        enc = encodeText(String(fields[key]));
      } catch (e) {
        return { ok: false, error: e.message };
      }
      // 可用终界：跨槽 proposal 覆盖 slot1+slot2（0x62..0x92）；否则到下一槽起点（或 TEXT_END）
      const limit = (k === 1 && merged) ? SLOT_STARTS[3]
        : (k + 1 < SLOT_STARTS.length ? SLOT_STARTS[k + 1] : TEXT_END);
      const cap = limit - slot.offset - 1;
      if (enc.length > cap) {
        return { ok: false, error: '台词过长（最多 ' + cap + ' 字，当前 ' + enc.length + ' 字）' };
      }
      // 清槽（零填充）再写入
      b.fill(0x00, slot.offset, limit);
      b.set(enc, slot.offset);
    }
    return { ok: true, blob: b };
  }

  return {
    TEXT_START: TEXT_START, TEXT_END: TEXT_END,
    SHORT_NAME_START: SHORT_NAME_START, SHORT_NAME_END: SHORT_NAME_END,
    SLOT_STARTS: SLOT_STARTS, SLOT_NAMES: SLOT_NAMES, SLOT_LABELS: SLOT_LABELS,
    decodeText: decodeText, encodeText: encodeText,
    parseHeaderTexts: parseHeaderTexts, buildEditedBlob: buildEditedBlob
  };
});
