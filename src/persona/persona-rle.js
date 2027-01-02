// persona-rle.js — VDP record payload codec (S1C33 installer RLE / LZ-RLE).
//
// 背景（docs/research/vdp-status.md §121）：
//   一条 TAMAGO 记录 = [TAMAGO 头 0x4c][S1C33 安装代码 0x104..][脚本][2B 校验和]。
//   安装代码会把自己的脚本（按 16 位字）RLE 解压到 0x7c1000，再整块拷到 0x2d0000
//   （镜像）。解压产物称 blob：内含「已展开」的 VDP 素材块（4bpp 原始像素），
//   这才是固件渲染/目的地数据真正用的东西。
//
//   脚本有三种变体（由安装代码里的小段指令特征区分）：
//     A：字节命令 + 重复字节 run（cmd 1..127 → 后随 1 字节填 (cmd+1) 字）+ 字面量
//        （cmd 128..255 → |cmd| 个字面字，2..128）
//     B：16 位 LE 命令（>0 字面量字数；<0 → 高字节 (hi&0x7f)+1 个字节填充；0 结束）
//     C：A 的语法 + 0x00 转义：[0x00][n][v] → 从 out 往前 (0x1000 - (n&0xF)<<8 - v)
//        处拷贝 ((n>>4)+1) 个字（LZ 回拷贝，距离 0x101..0x1000）
//
// 解码结果已与真机链接后存档的 0x7c1000 区逐字节核对一致（vdp-014，60662 字节）。
(function (PS) {
  'use strict';

  const ANCHOR = [0x00, 0x01, 0xff];

  function writeU8(b, o, v) { b[o] = v & 0xff; }
  function read16(b, o) { return b[o] | (b[o + 1] << 8); }

  // ---- 从安装代码里读脚本起点 & 变体 ------------------------------------
  // 脚本起点来自 `mov r1,#imm32`（p=3, op1=3(mov), rd=1, 带 2 个 ext 字）；
  // 变体特征：B 含 `ld.h r2,[r1],inc`（字 0x2912）；C 含 `or r10,#imm`（p=3,op1=5,rd=10）。
  function scriptInfo(record) {
    if (!record || record.length < 0x260) return null;
    const limit = Math.min(0x260, record.length);
    let scriptOffset = -1;
    let a = 0x104;
    while (a + 2 <= limit) {
      let w = read16(record, a);
      let n = 0;
      let e0 = 0, e1 = 0;
      while ((w >> 13) === 6 && n < 2) {
        if (n === 0) e0 = w & 0x1fff; else e1 = w & 0x1fff;
        n++;
        a += 2;
        if (a + 2 > limit) break;
        w = read16(record, a);
      }
      const p = w >> 13;
      if (p === 3 && ((w >> 10) & 7) === 3 && (w & 0xf) === 1 && n === 2) {
        const imm6 = (w >> 4) & 0x3f;
        const imm = (((e0 << 19) | (e1 << 6) | imm6) >>> 0);
        if (imm > 0x02000000 && imm < 0x02000400) scriptOffset = imm - 0x02000000;
      }
      a += 2;
    }
    if (scriptOffset < 0) return null;
    let variant = 'A';
    for (let i = 0x104; i + 2 <= limit; i += 2) {
      const w = read16(record, i);
      if (w === 0x2912) { variant = 'B'; break; }
      if ((w >> 13) === 3 && ((w >> 10) & 7) === 5 && (w & 0xf) === 10) variant = 'C';
    }
    return { scriptOffset: scriptOffset, variant: variant };
  }

  // ---- 三种变体的解码 ---------------------------------------------------
  function decodeA(script, start, end) {
    const out = [];
    let i = start;
    while (i < end) {
      const c = script[i++];
      if (c === 0) break;
      if (c < 128) {
        const cnt = c + 1;
        const b = script[i++];
        for (let k = 0; k < cnt * 2; k++) out.push(b);
      } else {
        const cnt = 256 - c;
        if (i + cnt * 2 > end) return { ok: false, error: 'literal-overrun' };
        for (let k = 0; k < cnt * 2; k++) out.push(script[i++]);
      }
    }
    return { ok: true, blob: Uint8Array.from(out), used: i };
  }

  function decodeB(script, start, end) {
    const out = [];
    let i = start;
    while (i + 2 <= end) {
      let v = read16(script, i); i += 2;
      if (v & 0x8000) v -= 0x10000;
      if (v === 0) break;
      if (v < 0) {
        const lo = v & 0xff;
        const cnt = ((v >> 8) & 0x7f) + 1;
        for (let k = 0; k < cnt * 2; k++) out.push(lo);
      } else {
        if (i + v * 2 > end) return { ok: false, error: 'literal-overrun' };
        for (let k = 0; k < v * 2; k++) out.push(script[i++]);
      }
    }
    return { ok: true, blob: Uint8Array.from(out), used: i };
  }

  function decodeC(script, start, end) {
    const out = [];
    let i = start;
    while (i < end) {
      const c = script[i++];
      if (c === 0) {
        if (i >= end) break;
        const n = script[i++];
        if (n === 0) break;
        const v = script[i++];
        let src = out.length + ((n & 0x0f) << 8 | v) - 0x1000;
        const cnt = (n >> 4) + 1;
        for (let k = 0; k < cnt * 2; k++) {
          if (src < 0 || src >= out.length) return { ok: false, error: 'backref-out-of-range' };
          out.push(out[src++]);
        }
        continue;
      }
      if (c < 128) {
        const cnt = c + 1;
        const b = script[i++];
        for (let k = 0; k < cnt * 2; k++) out.push(b);
      } else {
        const cnt = 256 - c;
        if (i + cnt * 2 > end) return { ok: false, error: 'literal-overrun' };
        for (let k = 0; k < cnt * 2; k++) out.push(script[i++]);
      }
    }
    return { ok: true, blob: Uint8Array.from(out), used: i };
  }

  function decode(record) {
    const info = scriptInfo(record);
    if (!info) return { ok: false, error: 'no-script-info' };
    const end = record.length - 2; // 末尾 2 字节是记录校验和
    const fn = { A: decodeA, B: decodeB, C: decodeC }[info.variant];
    const r = fn(record, info.scriptOffset, end);
    if (!r.ok) return { ok: false, error: r.error, info: info };
    return {
      ok: true, variant: info.variant, scriptOffset: info.scriptOffset,
      scriptUsed: r.used, scriptEnd: end, blob: r.blob,
    };
  }

  // ---- 三种变体的编码（贪心；与原始脚本长度几乎一致） ----------------------
  // 共用：找“同字节 run”（长度≥4 才值得编码成 run）。
  function runLen(blob, i, n) {
    const b = blob[i];
    let j = i;
    while (j < n && blob[j] === b && j - i < 254) j++;
    return j - i;
  }
  // 字面量段最大 128 字（256 字节）；遇到 4 连相同字节处停下，交给 run 分支。
  function literalChunk(blob, i, n) {
    let k = i, cnt = 0;
    while (k + 2 <= n && cnt < 128) {
      if (k + 4 <= n && blob[k] === blob[k + 1] && blob[k + 1] === blob[k + 2] && blob[k + 2] === blob[k + 3]) break;
      cnt++; k += 2;
    }
    if (cnt === 0) { cnt = 1; k = i + 2; }
    return { cnt: cnt, next: k };
  }

  function encodeA(blob) {
    const out = [];
    const n = blob.length;
    let i = 0;
    while (i < n) {
      const L = runLen(blob, i, n);
      if (L >= 4) {
        const words = Math.min(L >> 1, 128);
        out.push(words - 1, blob[i]);
        i += words * 2;
        continue;
      }
      const ch = literalChunk(blob, i, n);
      out.push(256 - ch.cnt);
      for (let k = 0; k < ch.cnt * 2; k++) out.push(blob[i + k]);
      i = ch.next;
    }
    out.push(0);
    return Uint8Array.from(out);
  }

  function encodeB(blob) {
    const out = [];
    const n = blob.length;
    let i = 0;
    while (i < n) {
      const L = runLen(blob, i, n);
      if (L >= 4) {
        const words = Math.min(L >> 1, 128);
        const v = ((0x80 | (words - 1)) << 8) | blob[i];
        out.push(v & 0xff, (v >> 8) & 0xff);
        i += words * 2;
        continue;
      }
      let cnt = 0, k = i;
      while (k + 2 <= n && cnt < 4096) {
        if (k + 4 <= n && blob[k] === blob[k + 1] && blob[k + 1] === blob[k + 2] && blob[k + 2] === blob[k + 3]) break;
        cnt++; k += 2;
      }
      if (cnt === 0) { cnt = 1; k = i + 2; }
      out.push(cnt & 0xff, (cnt >> 8) & 0xff);
      for (let t = 0; t < cnt * 2; t++) out.push(blob[i + t]);
      i = k;
    }
    out.push(0, 0);
    return Uint8Array.from(out);
  }

  // C 变体的最优解析（DP，按“字”=2 字节推进）：
  //   字面量  [256-cnt][2cnt 字节]     1..128 字，费用 1+2cnt
  //   run     [words-1][byte]          2..128 字（cmd 0 是转义前缀，不能用 1 字 run），费用 2
  //   LZ 回拷 [00][n][v]               1..16 字，费用 3；n=(cnt-1)<<4|(val>>8)，val=0x1000-dist
  //            cnt=1 时要求 n!=0 ⇒ dist<=0xF00；cnt>=2 时 dist 可到 0x1000。
  // 贪心解析在图像数据上会明显偏大（027/030/037/057 会撑爆 32KB 槽位），DP 才能压回原大小。
  function encodeC(blob) {
    const n = blob.length;
    const w = n >> 1;
    const INF = 0x3fffffff;
    const cost = new Int32Array(w + 1).fill(INF);
    const parent = new Int32Array(w + 1).fill(-1);
    const kind = new Uint8Array(w + 1); // 0=lit 1=run 2=match
    const aux = new Int32Array(w + 1);  // lit: cnt; run: byte; match: dist
    const tab = new Map();              // 2 字节 key -> 最近若干位置
    function keyAt(pos) { return pos + 2 <= n ? ((blob[pos] << 8) | blob[pos + 1]) : -1; }
    function add(pos) {
      const key = keyAt(pos);
      if (key < 0) return;
      let l = tab.get(key);
      if (!l) { l = []; tab.set(key, l); }
      l.push(pos);
      if (l.length > 256) l.shift();
    }
    function relax(j, c, k, a, from) {
      if (c < cost[j]) { cost[j] = c; parent[j] = from; kind[j] = k; aux[j] = a; }
    }
    cost[0] = 0;
    for (let i = 0; i < w; i++) {
      const ci = cost[i];
      if (ci === INF) continue;
      const base = i * 2;
      // 1) 字面量
      const maxLit = Math.min(128, w - i);
      for (let cnt = 1; cnt <= maxLit; cnt++) relax(i + cnt, ci + 1 + cnt * 2, 0, cnt, i);
      // 2) 同字节 run（至少 2 字 = 4 字节）
      const b = blob[base];
      if (blob[base + 1] === b) {
        let r = 1;
        while (r < 128 && base + r * 2 + 1 < n && blob[base + r * 2] === b && blob[base + r * 2 + 1] === b) r++;
        for (let k = 2; k <= r; k++) relax(i + k, ci + 2, 1, b, i);
      }
      // 3) LZ 回拷
      const key = keyAt(base);
      const cand = key < 0 ? null : tab.get(key);
      if (cand) {
        let bestLen = 0, bestDist = 0, nearLen = 0, nearDist = 0;
        for (let q = cand.length - 1; q >= 0; q--) {
          const pos = cand[q];
          const dist = base - pos;
          if (dist > 0x1000) break;
          if (dist <= 0) continue;
          let l = 0;
          while (l < 32 && base + l < n && blob[pos + l] === blob[base + l]) l++;
          if (l > bestLen) { bestLen = l; bestDist = dist; }
          if (dist <= 0xf00 && l > nearLen) { nearLen = l; nearDist = dist; }
          if (bestLen === 32) break;
        }
        const maxWords = Math.min(16, bestLen >> 1, w - i);
        if (nearLen >= 2) relax(i + 1, ci + 3, 2, nearDist, i); // 1 字匹配要求 dist<=0xF00
        for (let cw = 2; cw <= maxWords; cw++) relax(i + cw, ci + 3, 2, bestDist, i);
      }
      add(base);
    }
    // 回溯生成脚本
    const tokens = [];
    let p = w;
    while (p > 0) {
      const from = parent[p];
      if (from < 0) throw new Error('encodeC: traceback failed');
      tokens.push({ from: from, to: p, k: kind[p], a: aux[p] });
      p = from;
    }
    tokens.reverse();
    const out = [];
    for (const t of tokens) {
      if (t.k === 0) {
        const cnt = t.a;
        out.push(256 - cnt);
        for (let i = 0; i < cnt * 2; i++) out.push(blob[t.from * 2 + i]);
      } else if (t.k === 1) {
        out.push((t.to - t.from) - 1, t.a);
      } else {
        const cw = t.to - t.from;
        const val = 0x1000 - t.a;
        out.push(0, ((cw - 1) << 4) | ((val >> 8) & 0x0f), val & 0xff);
      }
    }
    out.push(0, 0);
    return Uint8Array.from(out);
  }

  function encode(blob, variant) {
    if (variant === 'B') return encodeB(blob);
    if (variant === 'C') return encodeC(blob);
    return encodeA(blob);
  }

  // ---- blob 里的素材块（4bpp 原始像素，无每块压缩） ------------------------
  // 块头：[u16 大端 size(槽位长度-2，可 0=未保存)][u8 w][u8 h][u8 c][00 01 FF]
  //       + c × u16 大端调色板 + w*h/2 字节 4bpp 像素。
  // 调色板是 BGR565：高 5 位=蓝、中 6 位=绿、低 5 位=红。
  // 像素 nibble 顺序：偶像素 = 低 4 位、奇像素 = 高 4 位（低 nibble 在前）。
  // 注意：palette[0] 并不总是 0x07E0（哨兵）。例如 vdp-027 的底部 128×28 横条
  // palette[0]=0x05DF、附带壁纸条目 128×72 palette[0]=0xFE48；旧版把 0x07E0 当作
  // 锚点的一部分，会漏扫这些块。现在锚点只看 00 01 FF，非哨兵块再用
  // 「像素 nibble 全 < c」+「sz 与理论槽长一致」做合法性校验，避免像素流误报。

  // BGR565 → [r,g,b] (0..255)
  function bgr565ToRgb(v) {
    const r = v & 31, g = (v >> 5) & 63, b = (v >> 11) & 31;
    return [(r << 3) | (r >> 2), (g << 2) | (g >> 4), (b << 3) | (b >> 2)];
  }

  function scanBlobBlocks(blob) {
    const out = [];
    const n = blob.length;
    for (let i = 0; i + 3 <= n; i++) {
      if (blob[i] !== ANCHOR[0] || blob[i + 1] !== ANCHOR[1] || blob[i + 2] !== ANCHOR[2]) continue;
      const s = i - 5;
      if (s < 0) continue;
      const w = blob[s + 2], h = blob[s + 3], c = blob[s + 4];
      if (w < 1 || h < 1 || w > 128 || h > 128 || c < 1 || c > 16) continue;
      const palOff = s + 8;
      const pixOff = palOff + c * 2;
      const pixBytes = Math.ceil(w * h / 2);
      if (pixOff + pixBytes > n) continue;
      const sz = (blob[s] << 8) | blob[s + 1];
      const pal0 = (blob[palOff] << 8) | blob[palOff + 1];
      if (pal0 !== 0x07e0) {
        // 非哨兵 palette[0] 的块：sz 非 0 时必须接近理论槽长（8+2c+pixBytes-2）
        const need = 6 + 2 * c + pixBytes;
        if (sz !== 0 && (sz < need - 2 || sz > need + 64)) continue;
        // c<16 时所有像素索引必须 < c，可排掉像素流中偶然出现的 00 01 FF
        if (c < 16) {
          let ok = true;
          for (let p = 0; p < w * h; p++) {
            const byte = blob[pixOff + (p >> 1)];
            const v = (p & 1) ? (byte >> 4) : (byte & 0x0f);
            if (v >= c) { ok = false; break; }
          }
          if (!ok) continue;
        }
      }
      const palette565 = [];
      for (let k = 0; k < c; k++) palette565.push((blob[palOff + k * 2] << 8) | blob[palOff + k * 2 + 1]);
      const pixels = new Uint8Array(w * h);
      for (let p = 0; p < w * h; p++) {
        const b = blob[pixOff + (p >> 1)];
        pixels[p] = (p & 1) ? (b >> 4) : (b & 0x0f); // 低 nibble 在左
      }
      out.push({
        offset: s, width: w, height: h, cByte: c,
        sizeField: sz,
        paletteOffset: palOff, palette565: palette565,
        pixelOffset: pixOff, pixels: pixels,
        empty: (w === 2 && h === 2 && c === 1), // 占位槽
      });
      i += 4;
    }
    return out;
  }

  // 直接解一段脚本（用于往返校验）。
  function decodeScript(bytes, variant) {
    const fn = { A: decodeA, B: decodeB, C: decodeC }[variant] || decodeA;
    return fn(bytes, 0, bytes.length);
  }

  PS.VdpRle = {
    ANCHOR,
    bgr565ToRgb,
    scriptInfo, decode, decodeScript, encode, encodeA, encodeB, encodeC,
    scanBlobBlocks,
  };
})(window.PS = window.PS || {});
