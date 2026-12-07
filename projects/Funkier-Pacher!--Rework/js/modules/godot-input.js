// Funkier-Pacher! — Godot SpriteFrames (.tres) input
// Helper 100% aislado: NO modifica core.js ni app.js.
// Solo usa la API pública estable de FunkierCore (FTF) y JSZip (globales).
// Si algo aquí se rompe, el resto de la app sigue funcionando normal.
(() => {
  'use strict';

  // -----------------------------
  // 1. Parser de .tres (Godot SpriteFrames)
  // -----------------------------
  function round(v) { return Math.round(parseFloat(v)); }

  // Extrae los objetos "{ ... }" de nivel superior dentro de un array de texto,
  // respetando el anidado de llaves (Godot 4 anida un objeto por frame dentro
  // de "frames": [{...}, {...}], así que un regex simple "\{...?\}" cortaría
  // en el primer "}" interno en vez del cierre real de la animación).
  function splitTopLevelBraceObjects(text) {
    const out = [];
    let depth = 0, start = -1;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '{') { if (depth === 0) start = i; depth++; }
      else if (c === '}') {
        depth--;
        if (depth === 0 && start >= 0) { out.push(text.slice(start + 1, i)); start = -1; }
      }
    }
    return out;
  }

  // Extrae el contenido entre "[" y su "]" correspondiente (balanceado, no
  // el primer "]" que aparezca) empezando en fromIndex (que debe apuntar
  // exactamente al "[" de apertura). Necesario porque "animations = [...]"
  // trae arrays anidados adentro ("frames": [...] por animación) y un .tres
  // guardado sin saltos de línea (minificado, o reexportado por otra
  // herramienta) rompía la vieja detección basada en buscar "\n]".
  function extractBalancedBrackets(text, fromIndex) {
    let depth = 0;
    for (let i = fromIndex; i < text.length; i++) {
      const c = text[i];
      if (c === '[') depth++;
      else if (c === ']') {
        depth--;
        if (depth === 0) return text.slice(fromIndex + 1, i);
      }
    }
    return null;
  }

  // Mapea id de ExtResource -> nombre de archivo (basename, sin la ruta res://)
  // Puede haber UNO (spritesheet normal) o VARIOS (cutscenes con muchos PNG).
  // Acepta cualquier variante de tipo de textura (Texture2D, CompressedTexture2D,
  // PortableCompressedTexture2D, etc.) — antes solo aceptaba "Texture2D" a secas
  // y con .tres exportados desde versiones más nuevas de Godot esto quedaba
  // vacío, lo cual dejaba TODA la animación sin imagen resoluble -> zip vacío.
  function parseExtResources(text) {
    const map = {};
    const re = /\[ext_resource type="[^"]*Texture[^"]*"[^\]]*\]/g;
    let m;
    while ((m = re.exec(text)) !== null) {
      const line = m[0];
      const pathM = line.match(/path="([^"]+)"/);
      const idM   = line.match(/\bid="([^"]+)"/);
      if (!pathM || !idM) continue;
      const basename = pathM[1].split('/').pop();
      map[idM[1]] = basename;
    }
    return map;
  }

  function parseGodotTres(text) {
    const extResources = parseExtResources(text);
    // id por defecto cuando un AtlasTexture no trae "atlas = ExtResource(...)"
    // explícito (pasa en algunos .tres viejos). Antes se asumía el literal "1",
    // pero Godot 4 genera ids tipo "1_syx8w" — con eso el default nunca
    // coincidía con nada real y esos frames quedaban sin imagen resoluble.
    // Si solo hay UN ext_resource de textura, no hay ambigüedad: es ese.
    const extResourceIds = Object.keys(extResources);
    const defaultAtlasId = extResourceIds.length === 1 ? extResourceIds[0] : '1';

    // ---- Atlas: id -> { region, margin, atlasId } ----
    // Ojo: "margin" es opcional (formatos viejos no lo traen) y representa
    // el offset de recorte (trim) dentro del frame completo original.
    // "atlasId" indica de cuál ExtResource (cuál PNG) sale esta región —
    // en cutscenes puede haber uno distinto por cada frame.
    const atlasMap = {};
    const blockRe = /\[sub_resource type="AtlasTexture" id="([^"]+)"\]([\s\S]*?)(?=\n\[sub_resource|\n\[resource\]|$)/g;
    let m;
    while ((m = blockRe.exec(text)) !== null) {
      const id    = m[1];
      const block = m[2];
      const regionM = block.match(/region\s*=\s*Rect2\(\s*([\d.\-]+),\s*([\d.\-]+),\s*([\d.\-]+),\s*([\d.\-]+)\s*\)/);
      if (!regionM) continue;
      const marginM = block.match(/margin\s*=\s*Rect2\(\s*([\d.\-]+),\s*([\d.\-]+),\s*([\d.\-]+),\s*([\d.\-]+)\s*\)/);
      const atlasIdM = block.match(/atlas\s*=\s*ExtResource\(\s*"?([^")]+)"?\s*\)/);
      atlasMap[id] = {
        atlasId: atlasIdM ? atlasIdM[1] : defaultAtlasId,
        region: { x: round(regionM[1]), y: round(regionM[2]), w: round(regionM[3]), h: round(regionM[4]) },
        margin: marginM
          ? { x: round(marginM[1]), y: round(marginM[2]), w: round(marginM[3]), h: round(marginM[4]) }
          : { x: 0, y: 0, w: 0, h: 0 }
      };
    }
    if (Object.keys(atlasMap).length === 0) return null;

    // ---- Animaciones ----
    // Antes esto exigía el orden EXACTO frames -> loop -> name -> speed en el
    // mismo objeto de texto. Es el orden habitual (Godot lo serializa así en
    // la gran mayoría de versiones), pero cuando algún .tres traía las claves
    // en otro orden, o con espacios/formato ligeramente distinto, el regex
    // completo fallaba en silencio y "animations" quedaba vacío -> zip vacío
    // sin ningún aviso. Ahora se parte el array de animaciones en bloques
    // individuales por objeto "{ ... }" y se extrae cada clave por separado,
    // sin importar el orden.
    const animsStartM = text.match(/animations\s*=\s*\[/);
    const animations = [];
    if (animsStartM) {
      const openBracketIdx = animsStartM.index + animsStartM[0].length - 1;
      const body = extractBalancedBrackets(text, openBracketIdx);
      if (body !== null) {
        // separa por objetos de nivel superior "{ ... }" dentro del array,
        // respetando el anidado (ver splitTopLevelBraceObjects arriba)
        const objs = splitTopLevelBraceObjects(body);
        for (const obj of objs) {
          const framesM = obj.match(/"frames":\s*\[([\s\S]*?)\]/);
          const nameM   = obj.match(/"name":\s*&?"([^"]+)"/);
          if (!framesM) continue;
          const ids = [...framesM[1].matchAll(/SubResource\("([^"]+)"\)/g)].map(x => x[1]);
          const raw = ids.map(id => atlasMap[id]).filter(Boolean);
          if (!raw.length) continue;
          const frames = raw.map(f => ({ region: f.region, margin: f.margin, atlasId: f.atlasId }));
          animations.push({ name: (nameM && nameM[1].trim()) || 'animation', frames });
        }
      }
    }
    if (!animations.length) return null;

    const usedAtlasIds = [...new Set(Object.values(atlasMap).map(a => a.atlasId))];
    return { animations, extResources, usedAtlasIds };
  }

  function normalizeFrameCanvases(anim) {
    // canvas completo = región + margin de cada lado. Se calcula UNA sola vez
    // sobre TODO el grupo final (ya fusionado si aplica), no por mini-grupo,
    // porque si no cada frame trae su propio tamaño de lienzo y al centrarlos
    // en la cinta el contenido se desalinea entre frame y frame.
    let w = 0, h = 0;
    for (const f of anim.frames) {
      w = Math.max(w, f.region.w + f.margin.x + f.margin.w);
      h = Math.max(h, f.region.h + f.margin.y + f.margin.h);
    }
    anim.frames.forEach(f => { f.sourceW = w; f.sourceH = h; });
    return anim;
  }

  window.FunkierGodotParser = { parseTres: parseGodotTres };

  // -----------------------------
  // 1.5 Detectar "animaciones" de 1 solo frame nombradas prefijo-numero
  //     (típico de cutscenes exportadas frame-por-frame desde Godot) y
  //     fusionarlas en UNA sola cinta, en orden numérico natural — no
  //     alfabético. Sin esto salían 247 PNGs sueltos de 1 frame en vez
  //     de un spritesheet real, y encima desordenados (1, 10, 100, 11...).
  // -----------------------------
  function parseSeqName(name) {
    const m = name.match(/^(.*?)-(\d+(?:-\d+)*)\s*$/);
    if (!m) return null;
    return { prefix: m[1].trim() || 'sequence', key: m[2].split('-').map(Number) };
  }
  function cmpSeqKey(a, b) {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  }

  function regroupSequentialAnimations(animations) {
    const groups = {};      // prefix -> [{key, anim}]
    const standalone = [];
    for (const anim of animations) {
      const seq = parseSeqName(anim.name);
      if (seq) (groups[seq.prefix] = groups[seq.prefix] || []).push({ key: seq.key, anim });
      else standalone.push(anim);
    }

    const result = [];
    for (const prefix in groups) {
      const list = groups[prefix];
      // si solo hay 1, no era realmente una secuencia — se deja como estaba
      if (list.length < 2) { result.push(list[0].anim); continue; }
      list.sort((a, b) => cmpSeqKey(a.key, b.key));
      const frames = [].concat(...list.map(x => x.anim.frames));
      result.push({ name: prefix, frames, mergedFrom: list.length });
    }
    result.push(...standalone);
    return result;
  }

  // -----------------------------
  // 2. UI: tercera pestaña "Godot (.tres)"
  // -----------------------------
  document.addEventListener('DOMContentLoaded', () => {
    const core = window.FunkierCore;
    const JSZip = window.JSZip;
    if (!core || !JSZip) { console.warn('[godot-input] FunkierCore o JSZip no disponibles, tab Godot desactivada.'); return; }
    const { FTF, DEFAULTS } = core;

    const methodGodotBtn = document.getElementById('method-godot-btn');
    const godotPanel     = document.getElementById('godot-upload-panel');
    const methodZipBtn   = document.getElementById('method-zip-btn');
    const methodPngXmlBtn= document.getElementById('method-pngxml-btn');
    const zipPanel        = document.getElementById('zip-upload-panel');
    const pngxmlPanel     = document.getElementById('pngxml-upload-panel');
    if (!methodGodotBtn || !godotPanel) return; // markup no presente, no hacemos nada

    const imageInput  = document.getElementById('godot-image-input');
    const tresInput   = document.getElementById('godot-tres-input');
    const imageBtn    = document.getElementById('godot-image-btn');
    const tresBtn     = document.getElementById('godot-tres-btn');
    const generateBtn = document.getElementById('generate-btn-godot');
    const statusText  = document.getElementById('status-text-godot');

    const modeSingleBtn = document.getElementById('godot-mode-single');
    const modeZipBtn    = document.getElementById('godot-mode-zip');
    const singleInputs  = document.getElementById('godot-single-inputs');
    const zipInputs     = document.getElementById('godot-zip-inputs');
    const godotZipInput = document.getElementById('godot-zip-input');
    const godotZipBtn   = document.getElementById('godot-zip-btn');

    const resultPanel   = document.getElementById('result-panel');
    const resultContent = document.querySelector('#result-panel .result-content') || document.getElementById('result-panel');
    const downloadControls = document.getElementById('download-controls');
    const removeDuplicatesCheckbox = document.getElementById('remove-duplicates');

    let state = { imageFile: null, tresFile: null, zipFile: null, mode: 'single' };
    let createdURLs = [];
    const registerURL = u => { createdURLs.push(u); return u; };
    const revokeAll = () => { createdURLs.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) {} }); createdURLs = []; };

    modeSingleBtn?.addEventListener('click', () => {
      state.mode = 'single';
      modeSingleBtn.classList.add('active');
      modeZipBtn?.classList.remove('active');
      if (singleInputs) singleInputs.style.display = '';
      if (zipInputs) zipInputs.style.display = 'none';
      checkReady();
    });
    modeZipBtn?.addEventListener('click', () => {
      state.mode = 'zip';
      modeZipBtn.classList.add('active');
      modeSingleBtn?.classList.remove('active');
      if (singleInputs) singleInputs.style.display = 'none';
      if (zipInputs) zipInputs.style.display = '';
      checkReady();
    });

    function createFileListFromFile(file) {
      const dt = new DataTransfer();
      dt.items.add(file);
      return dt.files;
    }

    function makeDropZoneHandlers(dropEl, onFile) {
      if (!dropEl) return;
      const prevent = e => { e.preventDefault(); e.stopPropagation(); };
      dropEl.addEventListener('dragover', e => { prevent(e); dropEl.classList.add('dragover'); });
      dropEl.addEventListener('dragleave', e => { prevent(e); dropEl.classList.remove('dragover'); });
      dropEl.addEventListener('drop', e => {
        prevent(e); dropEl.classList.remove('dragover');
        const f = e.dataTransfer?.files?.[0];
        if (f) onFile(f);
      });
    }
    makeDropZoneHandlers(document.getElementById('godot-png-drop-zone'), file => {
      imageInput.files = createFileListFromFile(file);
      imageInput.dispatchEvent(new Event('change'));
    });
    makeDropZoneHandlers(document.getElementById('godot-tres-drop-zone'), file => {
      tresInput.files = createFileListFromFile(file);
      tresInput.dispatchEvent(new Event('change'));
    });
    makeDropZoneHandlers(document.getElementById('godot-zip-drop-zone'), file => {
      godotZipInput.files = createFileListFromFile(file);
      godotZipInput.dispatchEvent(new Event('change'));
    });

    godotZipBtn?.addEventListener('click', () => godotZipInput?.click());
    godotZipInput?.addEventListener('change', () => { state.zipFile = godotZipInput.files?.[0] || null; checkReady(); });

    imageBtn?.addEventListener('click', () => imageInput?.click());
    tresBtn?.addEventListener('click', () => tresInput?.click());

    function checkReady() {
      if (!generateBtn) return;
      if (state.mode === 'zip') {
        generateBtn.disabled = !state.zipFile;
        if (statusText) statusText.textContent = state.zipFile ? `Listo: ${state.zipFile.name}` : 'Selecciona el ZIP con el .tres/.res y todos los PNG que usa.';
        return;
      }
      generateBtn.disabled = !(state.imageFile && state.tresFile);
      if (!statusText) return;
      if (state.imageFile && state.tresFile) statusText.textContent = `Listo: ${state.imageFile.name} + ${state.tresFile.name}`;
      else if (state.imageFile) statusText.textContent = 'Falta el .tres/.res';
      else if (state.tresFile) statusText.textContent = 'Falta el spritesheet (PNG)';
      else statusText.textContent = 'Selecciona el PNG y el .tres/.res de Godot.';
    }

    imageInput?.addEventListener('change', () => { state.imageFile = imageInput.files?.[0] || null; checkReady(); });
    tresInput?.addEventListener('change', () => { state.tresFile = tresInput.files?.[0] || null; checkReady(); });

    // switcheo de pestaña — desactiva las otras dos sin tocar su código
    methodGodotBtn.addEventListener('click', () => {
      [zipPanel, pngxmlPanel].forEach(p => p && (p.style.display = 'none'));
      godotPanel.style.display = 'block';
      [methodZipBtn, methodPngXmlBtn].forEach(b => b?.classList.remove('active'));
      methodGodotBtn.classList.add('active');
      checkReady();
    });
    // si el usuario clickea las otras pestañas, esta se oculta y se desactiva
    [methodZipBtn, methodPngXmlBtn].forEach(btn => {
      btn?.addEventListener('click', () => {
        godotPanel.style.display = 'none';
        methodGodotBtn.classList.remove('active');
      });
    });

    function loadImage(file) {
      return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload  = () => { URL.revokeObjectURL(url); resolve(img); };
        img.onerror = e  => { URL.revokeObjectURL(url); reject(e); };
        img.src = url;
      });
    }

    function cropFrame(imageResolver, frame) {
      const img = imageResolver(frame.atlasId);
      const c = document.createElement('canvas');
      c.width  = frame.sourceW;
      c.height = frame.sourceH;
      const ctx = c.getContext('2d');
      // dibuja la región recortada del atlas en su posición real dentro del
      // frame completo (respeta el trim), en vez de pegarla en (0,0).
      ctx.drawImage(
        img,
        frame.region.x, frame.region.y, frame.region.w, frame.region.h,
        frame.margin.x, frame.margin.y, frame.region.w, frame.region.h
      );
      return new Promise(resolve => c.toBlob(resolve, 'image/png'));
    }

    // Busca dentro del zip un archivo cuyo nombre (sin ruta) coincida con basename.
    function findZipEntryByBasename(zipObj, basename) {
      const target = basename.toLowerCase();
      let found = null;
      zipObj.forEach((relPath, entry) => {
        if (found || entry.dir) return;
        if (relPath.toLowerCase().split('/').pop() === target) found = entry;
      });
      return found;
    }

    function updateProgress(current, total) {
      const fill = document.getElementById('progress-fill');
      const pct  = document.getElementById('progress-pct');
      const pw   = document.getElementById('progress-wrapper');
      const ratio = total > 0 ? Math.min(current / total, 1) : 0;
      const p = Math.round(ratio * 100);
      if (fill) fill.style.width = p + '%';
      if (pct) pct.textContent = p + '%';
      if (pw) { pw.style.display = 'flex'; pw.setAttribute('aria-valuenow', p); }
    }

    function clearResults() {
      if (resultContent) {
        resultContent.querySelectorAll('img[data-created-url]').forEach(img => {
          try { URL.revokeObjectURL(img.getAttribute('data-created-url')); } catch (e) {}
        });
        resultContent.innerHTML = '';
      }
      revokeAll();
      if (downloadControls) downloadControls.innerHTML = '';
    }

    function addDownloadButton(blob, fileName) {
      if (!downloadControls) return;
      const btn = document.createElement('button');
      btn.className = 'download-btn';
      btn.innerHTML = `<i class="fas fa-download"></i> Descargar ${fileName}`;
      btn.addEventListener('click', () => {
        const url = registerURL(URL.createObjectURL(blob));
        const a = document.createElement('a');
        a.href = url; a.download = fileName;
        document.body.appendChild(a); a.click(); document.body.removeChild(a);
      });
      downloadControls.appendChild(btn);
    }

    function createPreviewElement(preview) {
      const container = document.createElement('div');
      container.className = 'preview-container';
      const title = document.createElement('div');
      title.className = 'preview-title';
      title.textContent = preview.name;
      container.appendChild(title);
      const stripWrapper = document.createElement('div');
      stripWrapper.className = 'preview-strip-wrapper';
      const img = document.createElement('img');
      img.src = preview.url;
      img.setAttribute('data-created-url', preview.url);
      img.alt = `${preview.name} - cinta de frames`;
      img.loading = 'lazy';
      stripWrapper.appendChild(img);
      container.appendChild(stripWrapper);
      const label = document.createElement('div');
      label.className = 'preview-label';
      label.textContent = `${preview.frames} frame${preview.frames > 1 ? 's' : ''}`;
      container.appendChild(label);
      return container;
    }

    function createErrorBox(text) {
      const err = document.createElement('div');
      err.className = 'build-error-box';
      err.style.margin = '8px 0';
      err.innerHTML = `<div class="error-icon"><i class="fas fa-exclamation-triangle"></i></div><div class="error-text">${text}</div>`;
      return err;
    }

    async function renderBackendZipResult(result) {
      addDownloadButton(result.blob, result.filename || 'TJ-godot.zip');
      try {
        const zip = await JSZip.loadAsync(result.blob);
        const pngEntries = Object.values(zip.files).filter(entry => !entry.dir && /\.png$/i.test(entry.name));
        pngEntries.sort((a, b) => a.name.localeCompare(b.name));
        let done = 0;
        for (const entry of pngEntries) {
          done++;
          updateProgress(done, Math.max(pngEntries.length, 1));
          const blob = await entry.async('blob');
          const url = registerURL(URL.createObjectURL(blob));
          const bmp = await createImageBitmap(blob);
          const name = entry.name.replace(/\.png$/i, '').split('/').pop();
          const meta = (result.previews || []).find(preview => preview.name === name);
          resultContent && resultContent.appendChild(createPreviewElement({
            name,
            url,
            frames: meta?.frames || 0,
            width: bmp.width,
            height: bmp.height
          }));
          bmp.close?.();
        }
      } catch (error) {
        console.warn('[godot-input] No se pudieron renderizar previews del ZIP:', error);
      }
    }

    async function tryBackendGodot() {
      const backend = window.FunkierRustBackend;
      if (!backend || !(await backend.isAvailable())) return false;

      statusText && (statusText.textContent = 'Procesando con backend Rust...');
      updateProgress(10, 100);
      const form = new FormData();
      form.append('removeDuplicates', removeDuplicatesCheckbox?.checked ? '1' : '0');
      form.append('scale', String(window.currentScale || 1));
      if (state.mode === 'zip') {
        form.append('zip', state.zipFile, state.zipFile.name);
      } else {
        form.append('image', state.imageFile, state.imageFile.name);
        form.append('sprite_frames', state.tresFile, state.tresFile.name);
      }
      const result = await backend.post('/api/godot', form);
      updateProgress(80, 100);
      await renderBackendZipResult(result);
      statusText && (statusText.textContent = '¡Listo! (backend Rust)');
      return true;
    }

    async function runGodot() {
      try {
        // Si el backend Rust está disponible, úsalo (soporta .tres y .res).
        try {
          const usedBackend = await tryBackendGodot();
          if (usedBackend) return;
        } catch (backendError) {
          console.warn('[godot-input] Backend Rust falló, usando JS fallback:', backendError);
          statusText && (statusText.textContent = `Backend no disponible (${backendError.message}). Usando modo JS...`);
        }

        let tresText, imageResolver, baseName;

        let parsed;
        if (state.mode === 'zip') {
          statusText && (statusText.textContent = 'Leyendo ZIP...');
          const inZip = await JSZip.loadAsync(state.zipFile);

          const sfEntries = [];
          inZip.forEach((relPath, entry) => {
            if (entry.dir) return;
            if (/\.tres$/i.test(relPath) || /\.res$/i.test(relPath)) sfEntries.push(entry);
          });
          if (!sfEntries.length) {
            statusText && (statusText.textContent = 'No hay ningún .tres/.res dentro del ZIP.');
            return;
          }

          let chosenEntry = null;
          let parsedPeek = null;
          for (const entry of sfEntries) {
            try {
              if (/\.res$/i.test(entry.name)) {
                if (!window.FunkierGodotResParser) continue;
                const buf = new Uint8Array(await entry.async('arraybuffer'));
                const p = window.FunkierGodotResParser.parseRes(buf);
                if (p) { chosenEntry = entry; parsedPeek = p; break; }
              } else {
                const t = await entry.async('text');
                if (!/type="SpriteFrames"/.test(t)) continue;
                const p = parseGodotTres(t);
                if (p) { chosenEntry = entry; parsedPeek = p; tresText = t; break; }
              }
            } catch (_e) {
              // probar siguiente
            }
          }
          if (!chosenEntry || !parsedPeek) {
            statusText && (statusText.textContent = 'No encontré un SpriteFrames válido (.tres/.res) dentro del ZIP.');
            return;
          }

          const imageCache = {};
          const missing = [];
          for (const atlasId of parsedPeek.usedAtlasIds) {
            const basename = parsedPeek.extResources[atlasId];
            if (!basename) { missing.push(`(id ${atlasId} sin ext_resource)`); continue; }
            const entry = findZipEntryByBasename(inZip, basename);
            if (!entry) { missing.push(basename); continue; }
            const blob = await entry.async('blob');
            imageCache[atlasId] = await loadImage(blob);
          }
          if (missing.length) {
            statusText && (statusText.textContent = `Faltan imágenes en el ZIP: ${missing.join(', ')}`);
            return;
          }
          imageResolver = atlasId => imageCache[atlasId];
          baseName = chosenEntry.name.split('/').pop().replace(/\.[^/.]+$/, '');
          parsed = parsedPeek;
        } else {
          const isRes = /\.res$/i.test(state.tresFile.name);
          if (isRes) {
            if (!window.FunkierGodotResParser) {
              statusText && (statusText.textContent = 'No se encontró el parser de .res en el navegador.');
              return;
            }
            statusText && (statusText.textContent = 'Leyendo .res...');
            const buf = new Uint8Array(await state.tresFile.arrayBuffer());
            parsed = window.FunkierGodotResParser.parseRes(buf);
          } else {
            statusText && (statusText.textContent = 'Leyendo .tres...');
            tresText = await state.tresFile.text();
            parsed = parseGodotTres(tresText);
          }
          const img = await loadImage(state.imageFile);
          imageResolver = () => img; // un solo PNG, se usa para cualquier atlasId
          baseName = state.tresFile.name.replace(/\.[^/.]+$/, '');
        }

        if (!parsed) { statusText && (statusText.textContent = 'No reconocí el SpriteFrames (¿es un .tres/.res válido?).'); return; }

        if (state.mode === 'single' && parsed.usedAtlasIds.length > 1) {
          statusText && (statusText.textContent = `Este .tres usa ${parsed.usedAtlasIds.length} imágenes distintas — usa el modo "ZIP completo" en vez de PNG + .tres.`);
          return;
        }

        const animsToProcess = regroupSequentialAnimations(parsed.animations).map(normalizeFrameCanvases);
        const mergedCount = animsToProcess.filter(a => a.mergedFrom).length;
        if (mergedCount) {
          console.info(`[godot-input] ${mergedCount} secuencia(s) tipo "nombre-N" fusionadas en spritesheets únicos.`);
        }

        const removeDuplicates = !!removeDuplicatesCheckbox?.checked;
        const outZip = new JSZip();
        let addedAny = false;

        const total = animsToProcess.length;
        updateProgress(0, total || 1);
        let done = 0;

        for (const anim of animsToProcess) {
          done++;
          updateProgress(done, total);
          statusText && (statusText.textContent = `Procesando: ${anim.name} (${done}/${total})`);

          let blobs = [];
          for (const frame of anim.frames) blobs.push(await cropFrame(imageResolver, frame));

          if (removeDuplicates && blobs.length > 1) {
            const unique = [blobs[0]];
            for (let i = 1; i < blobs.length; i++) {
              try {
                const curBmp = await createImageBitmap(blobs[i]);
                const prevBmp = await createImageBitmap(unique[unique.length - 1]);
                const eq = await FTF.areBitmapsEqual(curBmp, prevBmp);
                if (!eq) unique.push(blobs[i]);
                curBmp.close?.(); prevBmp.close?.();
              } catch (e) { unique.push(blobs[i]); }
            }
            blobs = unique;
          }
          if (!blobs.length) continue;

          let sheetBlob;
          try {
            sheetBlob = await FTF.createStripFromBlobs(blobs, { autoScale: true, minScale: DEFAULTS.MIN_SCALE, scaleStep: DEFAULTS.SCALE_STEP });
          } catch (e) {
            resultContent && resultContent.appendChild(createErrorBox(`No se pudo generar ${anim.name}: ${e && e.message ? e.message : e}`));
            continue;
          }

          outZip.file(`${anim.name}.png`, sheetBlob);
          try {
            const webpBlob = await FTF.blobToWebp(sheetBlob);
            if (webpBlob) outZip.file(`${anim.name}.webp`, webpBlob);
          } catch (e) { console.warn('[godot-input] webp convert failed for', anim.name, e); }
          addedAny = true;
          const url = registerURL(URL.createObjectURL(sheetBlob));
          const bmp = await createImageBitmap(sheetBlob);
          resultContent && resultContent.appendChild(createPreviewElement({ name: anim.name, url, frames: blobs.length, width: bmp.width, height: bmp.height }));
          bmp.close?.();
        }

        if (!addedAny) {
          // Antes esto igual generaba y ofrecía un ZIP vacío sin avisar nada.
          // Si no se pudo meter ni una sola animación (frames sin imagen
          // resoluble, atlasId mal emparejado, etc.) hay que decirlo, no
          // entregar un .zip vacío como si hubiera salido bien.
          statusText && (statusText.textContent = 'No se generó ninguna animación — revisa que el PNG corresponda al .tres, o si es un caso con varias imágenes usa el modo "ZIP completo".');
          resultContent && resultContent.appendChild(createErrorBox('No se pudo generar ninguna cinta a partir de este .tres. Ninguna animación tenía sus frames resolubles contra la(s) imagen(es) dada(s).'));
          return;
        }

        const finalBlob = await outZip.generateAsync({ type: 'blob' });
        addDownloadButton(finalBlob, `TJ-godot-${baseName}.zip`);
        statusText && (statusText.textContent = '¡Listo!');
      } catch (err) {
        console.error('[godot-input] runGodot error', err);
        statusText && (statusText.textContent = `Error: ${err && err.message ? err.message : err}`);
      }
    }

    generateBtn?.addEventListener('click', async () => {
      clearResults();
      if (resultPanel) resultPanel.style.display = '';
      generateBtn.disabled = true;
      await runGodot();
      generateBtn.disabled = false;
      setTimeout(() => { const pw = document.getElementById('progress-wrapper'); if (pw) pw.style.display = 'none'; }, 700);
    });

    checkReady();
  });
})();
