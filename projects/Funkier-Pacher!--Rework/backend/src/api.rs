use std::path::PathBuf;

use axum::{
    extract::{DefaultBodyLimit, Multipart},
    http::{header, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get, post},
    Json, Router,
};
use base64::Engine;
use serde_json::json;
use tower_http::{
    cors::CorsLayer,
    services::ServeDir,
    trace::TraceLayer,
};

use crate::godot::pack as godot_pack;
use crate::models::PackResult;
use crate::spritesheet::{self, PackOptions};

#[derive(Debug)]
struct UploadField {
    name: String,
    filename: Option<String>,
    bytes: Vec<u8>,
}

#[derive(Debug)]
struct ApiError(anyhow::Error);

impl From<anyhow::Error> for ApiError {
    fn from(error: anyhow::Error) -> Self {
        Self(error)
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        let message = self.0.to_string();
        tracing::warn!("API error: {message}");
        (
            StatusCode::BAD_REQUEST,
            Json(json!({
                "ok": false,
                "error": message,
            })),
        )
            .into_response()
    }
}

fn field<'a>(fields: &'a [UploadField], names: &[&str]) -> Option<&'a UploadField> {
    fields
        .iter()
        .find(|field| names.iter().any(|name| field.name == *name))
}

fn text_field(fields: &[UploadField], names: &[&str]) -> Option<String> {
    fields
        .iter()
        .find(|field| field.filename.is_none() && names.iter().any(|name| field.name == *name))
        .map(|field| String::from_utf8_lossy(&field.bytes).trim().to_string())
        .filter(|value| !value.is_empty())
}

fn parse_options(fields: &[UploadField]) -> PackOptions {
    let scale = text_field(fields, &["scale"])
        .and_then(|value| value.parse::<f32>().ok())
        .unwrap_or(1.0)
        .clamp(0.25, 1.0);
    let remove_duplicates = text_field(fields, &["removeDuplicates", "remove_duplicates"])
        .map(|value| {
            matches!(
                value.trim().to_ascii_lowercase().as_str(),
                "1" | "true" | "yes" | "on"
            )
        })
        .unwrap_or(false);
    PackOptions {
        scale,
        remove_duplicates,
    }
}

async fn read_fields(mut multipart: Multipart) -> Result<Vec<UploadField>, ApiError> {
    let mut fields = Vec::new();
    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|error| ApiError(anyhow::anyhow!("Multipart inválido: {error}")))?
    {
        let name = field.name().unwrap_or("").to_string();
        let filename = field.file_name().map(str::to_string);
        let bytes = field
            .bytes()
            .await
            .map_err(|error| ApiError(anyhow::anyhow!("No se pudo leer el campo {name}: {error}")))?
            .to_vec();
        fields.push(UploadField {
            name,
            filename,
            bytes,
        });
    }
    Ok(fields)
}

fn header_filename(value: &str) -> String {
    value
        .replace(['\r', '\n', '"'], "_")
        .chars()
        .filter(|c| !c.is_control())
        .collect()
}

fn zip_response(result: PackResult) -> Response {
    let manifest = serde_json::to_vec(&result.previews).unwrap_or_else(|_| b"[]".to_vec());
    let manifest = base64::engine::general_purpose::STANDARD.encode(manifest);
    let filename = header_filename(&result.filename);
    let preview_count = result.previews.len();

    let mut response = (
        StatusCode::OK,
        [(header::CONTENT_TYPE, HeaderValue::from_static("application/zip"))],
        result.zip,
    )
        .into_response();

    let headers = response.headers_mut();
    if let Ok(value) = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\"")) {
        headers.insert(header::CONTENT_DISPOSITION, value);
    }
    if let Ok(value) = HeaderValue::from_str(&filename) {
        headers.insert("x-funkier-filename", value);
    }
    if let Ok(value) = HeaderValue::from_str(&manifest) {
        headers.insert("x-funkier-manifest", value);
    }
    if let Ok(value) = HeaderValue::from_str(&preview_count.to_string()) {
        headers.insert("x-funkier-preview-count", value);
    }
    headers.insert("x-funkier-engine", HeaderValue::from_static("rust"));
    response
}

async fn health() -> impl IntoResponse {
    Json(json!({
        "ok": true,
        "service": "funkier-pacher",
        "version": env!("CARGO_PKG_VERSION"),
        "formats": {
            "godot": [".tres", ".res"],
            "atlas": ["sparrow", "xml", "json", "plist", "atlas", "fnt"],
        }
    }))
}

async fn godot(multipart: Multipart) -> Result<Response, ApiError> {
    let fields = read_fields(multipart).await?;
    let options = parse_options(&fields);

    if let Some(zip) = field(&fields, &["zip", "archive"]) {
        let filename = zip.filename.as_deref().unwrap_or("godot.zip");
        let result = godot_pack::pack_zip(&zip.bytes, filename, &options)?;
        return Ok(zip_response(result));
    }

    let image = field(&fields, &["image", "spritesheet", "png"])
        .ok_or_else(|| ApiError(anyhow::anyhow!("Falta la imagen del spritesheet")))?;
    let sprite_frames = field(
        &fields,
        &["sprite_frames", "spriteFrames", "tres", "res", "file"],
    )
    .ok_or_else(|| ApiError(anyhow::anyhow!("Falta el archivo .tres o .res de Godot")))?;

    let result = godot_pack::pack_single(
        &image.bytes,
        &sprite_frames.bytes,
        sprite_frames.filename.as_deref().unwrap_or("sprite_frames.tres"),
        &options,
    )?;
    Ok(zip_response(result))
}

async fn spritesheet_zip(multipart: Multipart) -> Result<Response, ApiError> {
    let fields = read_fields(multipart).await?;
    let options = parse_options(&fields);
    let zip = field(&fields, &["zip", "archive"])
        .ok_or_else(|| ApiError(anyhow::anyhow!("Falta el ZIP de frames")))?;
    let result = spritesheet::pack_zip_archive(
        &zip.bytes,
        zip.filename.as_deref().unwrap_or("frames.zip"),
        &options,
    )?;
    Ok(zip_response(result))
}

async fn spritesheet_data(multipart: Multipart) -> Result<Response, ApiError> {
    let fields = read_fields(multipart).await?;
    let options = parse_options(&fields);
    let image = field(&fields, &["image", "spritesheet", "png"])
        .ok_or_else(|| ApiError(anyhow::anyhow!("Falta la imagen del spritesheet")))?;
    let data = field(&fields, &["data", "atlas", "xml", "json"])
        .ok_or_else(|| ApiError(anyhow::anyhow!("Falta el archivo de datos del atlas")))?;
    let result = spritesheet::pack_atlas_files(
        &image.bytes,
        image.filename.as_deref().unwrap_or("spritesheet.png"),
        &data.bytes,
        data.filename.as_deref().unwrap_or("atlas.xml"),
        &options,
    )?;
    Ok(zip_response(result))
}

pub fn router(static_root: PathBuf) -> Router {
    let static_files = ServeDir::new(static_root).append_index_html_on_directories(true);

    Router::new()
        .route("/api/health", get(health))
        .route("/api/godot", post(godot))
        .route("/api/spritesheet/zip", post(spritesheet_zip))
        .route("/api/spritesheet/data", post(spritesheet_data))
        .fallback_service(static_files)
        .layer(DefaultBodyLimit::max(512 * 1024 * 1024))
        .layer(CorsLayer::permissive())
        .layer(TraceLayer::new_for_http())
}
