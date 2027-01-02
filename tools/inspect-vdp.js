#!/usr/bin/env node
// inspect-vdp.js — 查看一张 VDP JPG 里的「零食/食物记录 ID」与角色块变身触发 (+0x2A/+0x2C/+0x06)。
// 用法：node tools/inspect-vdp.js path/to/小麻美.jpg
// 用途：排查「吃零食变身偶发失败」——确认每个角色槽 +0x2C 指向哪条零食/食物记录、
//       是否多个槽指向同一 ID、以及各槽性别 (+0x06) 是否一致。
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// 三个 persona 模块都是纯 JS、无 DOM 依赖，挂到同一个 PS 命名空间即可
const root = path.join(__dirname, '..');
const ctx = { console, Uint8Array, ArrayBuffer, Math, String, Number, Object, Array, Error, RegExp, setTimeout, globalThis: null };
ctx.window = ctx;
ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of [
  'src/persona/persona-format.js',
  'src/persona/persona-rle.js',
  'src/persona/persona-archive.js',
]) {
  vm.runInContext(fs.readFileSync(path.join(root, f), 'utf8'), ctx, { filename: f });
}
const { VdpFormat, VdpRle, VdpArchive } = ctx.PS;

const file = process.argv[2];
if (!file) {
  console.error('用法：node tools/inspect-vdp.js path/to/card.jpg');
  process.exit(1);
}
const bytes = new Uint8Array(fs.readFileSync(path.resolve(file)));
const parsed = VdpFormat.parse(bytes);
if (!parsed.ok || !parsed.record) {
  console.error('解析失败：' + (parsed.error || '无 TAMAGO 记录'));
  process.exit(1);
}
const decoded = VdpRle.decode(parsed.record);
if (!decoded.ok && !decoded.blob) {
  console.error('RLE 解码失败');
  process.exit(1);
}
const blob = decoded.blob;
const arch = VdpArchive.parseArchive(blob);
const charCount = (arch.header && arch.header.charCount) || 1;
const hex = (n) => '0x' + n.toString(16).toUpperCase().padStart(4, '0');
const sig = (b, o) => [b[o + 0x4e], b[o + 0x4f], b[o + 0x51]].map((x) => x.toString(16).padStart(2, '0')).join(' ');
const recId = (b, o) => (b[o + 0x5a] << 8) | b[o + 0x5b];
const recName = (b, o) => {
  let s = '';
  for (let i = 0x06; i < 0x16; i++) { const c = b[o + i]; if (c < 0x20 || c > 0x7e) break; s += String.fromCharCode(c); }
  return s;
};

console.log('文件：' + path.basename(file) + '  作品名：' + (parsed.name || '') + '  角色槽数 charCount=' + charCount);
console.log('');
console.log('【角色块：变身触发配置】偏移 0x1c + slot*0x180');
console.log('slot | 角色ID(+0x02) | 性别(+0x06) | 触发类型(+0x2A) | 触发记录ID(+0x2C)');
const cbType = { 0: '食物(cat4)', 1: '零食(cat5)', 2: '玩具(cat6)' };
for (let i = 0; i < charCount; i++) {
  const cb = 0x1c + i * 0x180;
  if (cb + 0x2e > blob.length) break;
  const rid = blob[cb + 0x02] | (blob[cb + 0x03] << 8);
  const g = blob[cb + 0x06];
  const t = blob[cb + 0x2a] | (blob[cb + 0x2b] << 8);
  const tid = blob[cb + 0x2c] | (blob[cb + 0x2d] << 8);
  console.log(`  ${i}   | ${hex(rid)}        | ${g ? '女(1)' : '男(0)'}      | ${t} (${cbType[t] || '其他'}) | ${hex(tid)}`);
}

console.log('');
console.log('【食物 / 零食记录 ID】= 记录体 +0x5A..+0x5B 大端 u16（即角色块 +0x2C 应填的值）');
for (const cat of (arch.categories || [])) {
  if (cat.index !== 4 && cat.index !== 5) continue;
  console.log(`  类别 ${cat.index}（${cat.index === 4 ? '食物' : '零食'}）：`);
  for (const rec of (cat.records || [])) {
    const b = rec.bodyOffset;
    if (typeof b !== 'number' || b + 0x5c > blob.length) continue;
    // 记录体需有 TAMAGO 头（+0x4E 签名 / +0x5A ID）；极短 raw 记录没有这些字段，跳过
    if (blob[b + 0x4e] !== 0x81 || blob[b + 0x4f] !== 0x01) continue;
    console.log(`    ID=${hex(recId(blob, b))}  路线签名=${sig(blob, b)}  名字=${recName(blob, b)}`);
  }
}
