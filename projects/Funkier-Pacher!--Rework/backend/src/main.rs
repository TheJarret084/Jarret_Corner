mod api;
mod godot;
mod image_util;
mod models;
mod spritesheet;
mod util;

use std::path::{Path, PathBuf};

use anyhow::Result;
use tokio::net::TcpListener;

fn find_static_root() -> PathBuf {
    if let Ok(value) = std::env::var("FUNKIER_ROOT") {
        let path = PathBuf::from(value);
        if path.exists() {
            return path;
        }
    }

    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    for candidate in cwd.ancestors() {
        if candidate.join("index.html").is_file()
            && candidate.join("main").join("Corner.json").is_file()
        {
            return candidate.to_path_buf();
        }
    }
    cwd
}

fn is_repo_root(path: &Path) -> bool {
    path.join("index.html").is_file() && path.join("main").join("Corner.json").is_file()
}

#[tokio::main]
async fn main() -> Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("info")),
        )
        .init();

    let root = find_static_root();
    if !is_repo_root(&root) {
        tracing::warn!(
            "No encontré index.html + main/Corner.json en {}. Sirvo esa carpeta igualmente.",
            root.display()
        );
    } else {
        tracing::info!("Sirviendo archivos estáticos desde {}", root.display());
    }

    let port = std::env::var("PORT")
        .or_else(|_| std::env::var("FUNKIER_PORT"))
        .ok()
        .and_then(|value| value.parse::<u16>().ok())
        .unwrap_or(8787);
    let address = format!("0.0.0.0:{port}");
    let listener = TcpListener::bind(&address).await?;

    println!("Funkier-Pacher backend en http://127.0.0.1:{port}/");
    println!("Abre /projects/Funkier-Pacher!--Rework/Funkier-Pacher!.html para usar la herramienta.");
    println!("API: /api/health, /api/godot, /api/spritesheet/zip, /api/spritesheet/data");

    axum::serve(listener, api::router(root)).await?;
    Ok(())
}
