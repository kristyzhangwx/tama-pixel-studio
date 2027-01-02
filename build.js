// Builds a single self-contained HTML file: dist/TamaPixelStudio.html (runs offline).
// Inlines CSS and JS sources into src/index.html via marker replacement.
// Usage: node build.js [output.html]
const fs = require('fs');
const path = require('node:path');
const vm = require('vm');

const root = __dirname;
const version = fs.readFileSync(path.join(root, 'VERSION'), 'utf8').trim();

const jsSources = [
  'specs.js',
  'document.js',
  'palette.js',
  'canvas.js',
  'tools.js',
  'quantize.js',
  'item-import.js',
  'classic-template-data.js',
  'persona/persona-format.js',
  'persona/persona-rle.js',
  'persona/persona-header-text.js',
  'persona/glyph-table.js',
  'persona/persona-item-text.js',
  'persona/persona-archive.js',
  'persona/persona-record-attrs.js',
  'persona/persona-palette16.js',
  'persona/persona-template-data.js',
  'persona/persona-builtin-character-data.js',
  'project.js',
  'zip.js',
  'exporters/preview-jpg.js',
  'attrs.js',
  'sprite-encoder.js',
  'persona/persona-record-builder.js',
  'exporters/resource-jpg.js',
  'persona/persona-character-anim.js',
  'persona/persona-designer.js',
  'ps-rom-importer.js',
  'i18n-table.js',
  'i18n.js',
  'attr-panel.js',
  'accessory-offset-panel.js',
  'app.js',
];

let html = fs.readFileSync(path.join(root, 'src/index.html'), 'utf8');
html = html.replace('__STUDIO_CSS__', () => fs.readFileSync(path.join(root, 'src/studio.css'), 'utf8'));

for (const file of jsSources) {
  const marker = '__JS_' + file.replace(/[/.\\-]/g, '_').toUpperCase() + '__';
  const source = fs.readFileSync(path.join(root, 'src', file), 'utf8');
  if (/<\/script/i.test(source)) throw new Error(file + ' contains a script end tag');
  try {
    new vm.Script(source, { filename: file });
  } catch (e) {
    throw new Error(file + ': ' + e.message);
  }
  if (!html.includes(marker)) throw new Error('missing marker ' + marker + ' for ' + file);
  html = html.replace(marker, () => source);
}

html = html.split('__VERSION__').join('v' + version);

const leftover = html.match(/__JS_[A-Z0-9_]+__|__STUDIO_CSS__|__VERSION__/g);
if (leftover) throw new Error('unreplaced markers: ' + [...new Set(leftover)].join(', '));

const args = process.argv.slice(2);
const output = args[0] ? path.resolve(args[0]) : path.join(root, 'dist/TamaPixelStudio.html');
fs.mkdirSync(path.dirname(output), { recursive: true });
fs.writeFileSync(output, html);
console.log('Built ' + output + ' (' + (Buffer.byteLength(html) / 1024).toFixed(1) + ' KB, ' + version + ')');
