# Backend Rust de Funkier-Pacher!

Backend HTTP en Rust para Funkier-Pacher!.

## Qué hace

- Sirve los archivos estáticos del repo.
- Expone API para procesar:
  - `POST /api/godot` (`.tres`/`.res` + imagen, o ZIP completo)
  - `POST /api/spritesheet/zip`
  - `POST /api/spritesheet/data`
  - `GET /api/health`

## Ejecutar

```bash
cargo run
```

Variables opcionales:

- `PORT` / `FUNKIER_PORT`: puerto (por defecto `8787`)
- `FUNKIER_ROOT`: raíz de archivos estáticos (por defecto detecta el repo)

No se hizo commit ni push.
