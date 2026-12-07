// Funkier-Pacher! — separación visual entre "Spritesheet" y "Godot Descompacter".
// Este helper solo controla qué panel se muestra. No toca la lógica de app.js
// ni la de godot-input.js.
(() => {
  'use strict';

  document.addEventListener('DOMContentLoaded', () => {
    const toolSpritesheetBtn = document.getElementById('tool-spritesheet-btn');
    const toolGodotBtn = document.getElementById('method-godot-btn');
    const spritesheetTool = document.getElementById('spritesheet-tool');
    const zipPanel = document.getElementById('zip-upload-panel');
    const pngxmlPanel = document.getElementById('pngxml-upload-panel');
    const godotPanel = document.getElementById('godot-upload-panel');
    const methodZipBtn = document.getElementById('method-zip-btn');
    const methodPngXmlBtn = document.getElementById('method-pngxml-btn');
    const scaleConfig = document.getElementById('scale-config');

    if (!toolSpritesheetBtn || !toolGodotBtn || !spritesheetTool) return;

    let lastSpritesheetMode = methodPngXmlBtn?.classList.contains('active') ? 'packer' : 'zip';

    function setTopLevel(activeButton, inactiveButton) {
      activeButton?.classList.add('active');
      inactiveButton?.classList.remove('active');
    }

    function showScaleConfig(visible) {
      if (scaleConfig) scaleConfig.style.display = visible ? '' : 'none';
    }

    function showSpritesheet() {
      spritesheetTool.style.display = '';
      if (godotPanel) godotPanel.style.display = 'none';
      setTopLevel(toolSpritesheetBtn, toolGodotBtn);
      showScaleConfig(true);

      if (lastSpritesheetMode === 'packer') {
        if (zipPanel) zipPanel.style.display = 'none';
        if (pngxmlPanel) pngxmlPanel.style.display = 'block';
        methodZipBtn?.classList.remove('active');
        methodPngXmlBtn?.classList.add('active');
      } else {
        if (zipPanel) zipPanel.style.display = 'block';
        if (pngxmlPanel) pngxmlPanel.style.display = 'none';
        methodZipBtn?.classList.add('active');
        methodPngXmlBtn?.classList.remove('active');
      }
    }

    function showGodot() {
      spritesheetTool.style.display = 'none';
      if (zipPanel) zipPanel.style.display = 'none';
      if (pngxmlPanel) pngxmlPanel.style.display = 'none';
      if (godotPanel) godotPanel.style.display = 'block';
      setTopLevel(toolGodotBtn, toolSpritesheetBtn);
      showScaleConfig(false);
      methodZipBtn?.classList.remove('active');
      methodPngXmlBtn?.classList.remove('active');
    }

    toolSpritesheetBtn.addEventListener('click', showSpritesheet);
    toolGodotBtn.addEventListener('click', showGodot);

    methodZipBtn?.addEventListener('click', () => {
      lastSpritesheetMode = 'zip';
      setTopLevel(toolSpritesheetBtn, toolGodotBtn);
      showScaleConfig(true);
    });

    methodPngXmlBtn?.addEventListener('click', () => {
      lastSpritesheetMode = 'packer';
      setTopLevel(toolSpritesheetBtn, toolGodotBtn);
      showScaleConfig(true);
    });

    // Estado inicial coherente (los otros módulos ya hicieron su parte).
    showSpritesheet();
  });
})();
