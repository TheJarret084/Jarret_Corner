#Funkier-pacher! V2

copia mas decende que hice de la maquina de abelito
nota: si funciona

Funkier-pacher! V2.1

Ui mas decente, nav-bar arriba, cambio en todo lo que es insertar material (Imagen,XML y zip)

Funkier-pacher! V2.2 

arreglo de UI boton arriba y barra de carga


Funkier-pacher! V2.3...

uso de no se que oara que haga no de que... tengo sueño despues detallo esto...

Funkier-pacher! V2.4

Dividido en dos herramientas claras: Spritesheet (ZIP / PNG + Data) y Godot Descompacter (.tres). El CSS ahora usa el mismo tema oscuro y minimalista de la wiki principal.

## Backend Rust (implementado)

Se agregó un backend en Rust dentro de `backend/` para procesar:

- Godot `SpriteFrames` en `.tres` (texto) y `.res` (binario Godot 4, `RSCC` + `zstd`).
- Spritesheet por ZIP de frames.
- Spritesheet por imagen + data (`XML/JSON/PLIST/atlas/fnt`).

El frontend intenta usar el backend cuando `/api/health` responde; si no está disponible, usa el modo JS.

### Soporte en GitHub Pages (web estática)

- Sí funciona en GitHub Pages para el flujo JS del navegador.
- `.tres` y `.res` ahora también se pueden leer en el navegador (el `.res` se descomprime con `fzstd` y se parsea en JS).
- El backend Rust queda como opción local/servidor para procesamiento por API.

### Cómo ejecutar el backend (opcional)

```bash
cd projects/Funkier-Pacher!--Rework/backend
cargo run
```

Luego abre:

`http://127.0.0.1:8787/projects/Funkier-Pacher!--Rework/Funkier-Pacher!.html`

### Notas

- El `.tres` y el `.res` de referencia se probaron con el backend y ambos generaron el ZIP correctamente.
- El `.res` se parsea como binario Godot 4 (`RSCC` + `zstd`).
- No se hizo commit ni push de estos cambios.
