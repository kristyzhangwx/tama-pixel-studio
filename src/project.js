// project.js — JSON project save/load + localStorage autosave.
(function (PS) {
  'use strict';

  const STORAGE_KEY = 'ps-studio-autosave-v1';
  const INDEX_KEY = 'ps-studio-autosave-index-v1';
  const VDP_STORAGE_KEY = 'ps-studio-vdp-stash-v1';
  const WORKSPACE_KEY = 'ps-studio-stash-workspace-v1';

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function saveProjectFile(doc) {
    const json = JSON.stringify(doc.serialize());
    const blob = new Blob([json], { type: 'application/json' });
    const name = (doc.name || 'ps-project').replace(/[^\w\u4e00-\u9fa5-]+/g, '_') + '.psstudio.json';
    downloadBlob(blob, name);
  }

  function loadProjectFile(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try { resolve(PS.PixelDocument.deserialize(JSON.parse(reader.result))); }
        catch (e) { reject(e); }
      };
      reader.onerror = () => reject(new Error('File read failed'));
      reader.readAsText(file);
    });
  }

  function autosave(doc) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(doc.serialize()));
      localStorage.setItem(INDEX_KEY, String(Date.now()));
      return true;
    } catch (e) {
      return false;
    }
  }

  function hasAutosave() {
    try { return !!localStorage.getItem(STORAGE_KEY); } catch (e) { return false; }
  }

  function loadAutosave() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return PS.PixelDocument.deserialize(JSON.parse(raw));
    } catch (e) {
      return null;
    }
  }

  function clearAutosave() {
    try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(INDEX_KEY); } catch (e) {}
  }

  function getAutosaveTime() {
    try {
      const n = Number(localStorage.getItem(INDEX_KEY) || 0);
      return n > 0 ? n : 0;
    } catch (e) { return 0; }
  }

  // 自制人物（VDP 设计器）暂存：保存画布快照与时间戳。
  function saveVdpStash(snapshot) {
    try {
      if (!snapshot) return 0;
      const savedAt = Date.now();
      localStorage.setItem(VDP_STORAGE_KEY, JSON.stringify({ ver: 1, savedAt, snapshot }));
      return savedAt;
    } catch (e) { return 0; }
  }

  function loadVdpStash() {
    try {
      const raw = localStorage.getItem(VDP_STORAGE_KEY);
      if (!raw) return null;
      const obj = JSON.parse(raw);
      if (!obj || obj.ver !== 1 || !obj.snapshot || typeof obj.snapshot.source !== 'string') return null;
      return obj;
    } catch (e) { return null; }
  }

  function clearVdpStash() {
    try { localStorage.removeItem(VDP_STORAGE_KEY); } catch (e) {}
  }

  function setStashWorkspace(ws) {
    try { localStorage.setItem(WORKSPACE_KEY, ws === 'designer' ? 'designer' : 'classic'); } catch (e) {}
  }

  function getStashWorkspace() {
    try { return localStorage.getItem(WORKSPACE_KEY) || ''; } catch (e) { return ''; }
  }

  PS.Project = {
    downloadBlob,
    saveProjectFile,
    loadProjectFile,
    autosave,
    hasAutosave,
    loadAutosave,
    clearAutosave,
    getAutosaveTime,
    saveVdpStash,
    loadVdpStash,
    clearVdpStash,
    setStashWorkspace,
    getStashWorkspace,
  };
})(window.PS = window.PS || {});
