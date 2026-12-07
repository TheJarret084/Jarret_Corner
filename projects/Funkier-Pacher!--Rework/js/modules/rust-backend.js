// Cliente opcional del backend Rust de Funkier-Pacher!.
// Si el backend está corriendo (sirve /api/health), el frontend lo usa para
// procesar .tres/.res y para los modos de spritesheet. Si no, se mantiene
// el comportamiento JS original (solo .tres en Godot).
(() => {
  'use strict';

  let available = null;
  let availablePromise = null;

  async function isAvailable() {
    if (available !== null) return available;
    if (availablePromise) return availablePromise;
    availablePromise = (async () => {
      try {
        const response = await fetch('/api/health', { cache: 'no-store' });
        if (!response.ok) {
          available = false;
          return false;
        }
        const data = await response.json().catch(() => null);
        available = !!(data && data.ok);
        return available;
      } catch (_error) {
        available = false;
        return false;
      } finally {
        availablePromise = null;
      }
    })();
    return availablePromise;
  }

  async function post(endpoint, formData) {
    const response = await fetch(endpoint, {
      method: 'POST',
      body: formData,
    });

    if (!response.ok) {
      let message = `Error ${response.status}`;
      try {
        const data = await response.json();
        if (data && typeof data.error === 'string' && data.error.trim()) {
          message = data.error;
        }
      } catch (_error) {
        try {
          const text = await response.text();
          if (text.trim()) message = text.trim();
        } catch (_innerError) {
          // ignore
        }
      }
      throw new Error(message);
    }

    const blob = await response.blob();
    const filename = response.headers.get('x-funkier-filename') || 'TJ-output.zip';
    let previews = [];
    const manifest = response.headers.get('x-funkier-manifest');
    if (manifest) {
      try {
        previews = JSON.parse(atob(manifest));
      } catch (_error) {
        previews = [];
      }
    }

    return {
      blob,
      filename,
      previews,
      engine: response.headers.get('x-funkier-engine') || 'rust',
    };
  }

  window.FunkierRustBackend = { isAvailable, post };
})();
