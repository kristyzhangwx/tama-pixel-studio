// exporters/preview-jpg.js — render indexed frame to a preview JPG (visual, any size).
(function (PS) {
  'use strict';

  const EXPORTERS = PS.exporters = PS.exporters || {};

  function renderToCanvas(doc, frameIndex, opts) {
    opts = opts || {};
    const scale = opts.scale || 1;
    const bg = opts.background || '#FFFFFF';
    const c = document.createElement('canvas');
    c.width = doc.width * scale;
    c.height = doc.height * scale;
    const ctx = c.getContext('2d');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
    const rgba = doc.toRGBA(frameIndex, { forceOpaque: false, background: PS.parseHexToRGB(bg) });
    const img = new ImageData(rgba, doc.width, doc.height);
    if (scale === 1) {
      ctx.putImageData(img, 0, 0);
    } else {
      const tmp = document.createElement('canvas');
      tmp.width = doc.width; tmp.height = doc.height;
      tmp.getContext('2d').putImageData(img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(tmp, 0, 0, c.width, c.height);
    }
    return c;
  }

  function exportPreviewJpg(doc, spec, opts) {
    opts = opts || {};
    const quality = opts.quality == null ? 0.95 : opts.quality;
    const canvas = renderToCanvas(doc, opts.frameIndex == null ? doc.activeFrame : opts.frameIndex, opts);
    return new Promise((resolve) => {
      canvas.toBlob((blob) => resolve(blob), 'image/jpeg', quality);
    });
  }

  EXPORTERS.preview = { export: exportPreviewJpg, renderToCanvas };
})(window.PS = window.PS || {});
