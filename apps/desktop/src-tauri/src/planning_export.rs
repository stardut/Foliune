use crate::locale::tr;
use crate::png_export::write_jpeg;
use std::{
    io::{Cursor, Write},
    path::{Path, PathBuf},
};
use tauri::Manager;

const MAX_BYTES: usize = 64 * 1024 * 1024;
const MAX_EDGE: u32 = 32_768;
const MAX_PIXELS: u64 = 40_000_000;

pub fn export_jpeg(directory: &Path, title: &str, bytes: &[u8]) -> Result<PathBuf, String> {
    if bytes.is_empty() || bytes.len() > MAX_BYTES {
        return Err(tr(
            "策划长图不能为空，且不能超过 64 MiB",
            "The shoot plan JPEG must contain data and be at most 64 MiB",
        )
        .into());
    }
    if image::guess_format(bytes).map_err(|_| {
        tr(
            "策划长图须为有效 JPEG 图片",
            "Export the shoot plan as a valid JPEG image",
        )
    })? != image::ImageFormat::Jpeg
    {
        return Err(tr(
            "策划长图须为有效 JPEG 图片",
            "Export the shoot plan as a valid JPEG image",
        )
        .into());
    }
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(MAX_EDGE);
    limits.max_image_height = Some(MAX_EDGE);
    limits.max_alloc = Some(MAX_PIXELS * 8);
    let mut reader = image::ImageReader::with_format(Cursor::new(bytes), image::ImageFormat::Jpeg);
    reader.limits(limits.clone());
    let (width, height) = reader
        .into_dimensions()
        .map_err(|_| tr("策划长图尺寸无效", "Invalid shoot plan image dimensions"))?;
    if width == 0
        || height == 0
        || width > MAX_EDGE
        || height > MAX_EDGE
        || u64::from(width) * u64::from(height) > MAX_PIXELS
    {
        return Err(tr(
            "策划长图单边最多 32768 像素，总像素最多 4000 万",
            "The shoot plan image can be up to 32,768 pixels per side and 40 megapixels total",
        )
        .into());
    }
    let mut reader = image::ImageReader::with_format(Cursor::new(bytes), image::ImageFormat::Jpeg);
    reader.limits(limits);
    reader.decode().map_err(|_| {
        tr(
            "策划长图 JPEG 数据损坏或无法解码",
            "The shoot plan JPEG is damaged or could not be decoded",
        )
    })?;
    write_jpeg(
        directory,
        title,
        tr("拍摄策划", "Shoot Plan"),
        |writer| writer.write_all(bytes).map_err(|error| error.to_string()),
    )
}

#[derive(serde::Deserialize)]
#[serde(deny_unknown_fields)]
struct ExportMetadata {
    directory: String,
    title: String,
}

/// A little-endian JSON length, UTF-8 metadata, then unmodified JPEG bytes.
pub fn export_jpeg_payload(payload: &[u8]) -> Result<PathBuf, String> {
    let invalid = || {
        tr(
            "策划长图导出请求无效",
            "Invalid shoot plan JPEG export request",
        )
        .to_string()
    };
    let length_bytes: [u8; 4] = payload
        .get(..4)
        .ok_or_else(invalid)?
        .try_into()
        .map_err(|_| invalid())?;
    let metadata_end = 4usize
        .checked_add(u32::from_le_bytes(length_bytes) as usize)
        .filter(|end| *end <= payload.len())
        .ok_or_else(invalid)?;
    let metadata: ExportMetadata =
        serde_json::from_slice(&payload[4..metadata_end]).map_err(|_| invalid())?;
    export_jpeg(
        Path::new(&metadata.directory),
        &metadata.title,
        &payload[metadata_end..],
    )
}

#[tauri::command]
pub async fn plans_export_jpeg(
    app: tauri::AppHandle,
    request: tauri::ipc::Request<'_>,
) -> Result<PathBuf, String> {
    let payload = match request.body() {
        tauri::ipc::InvokeBody::Raw(bytes) => bytes.clone(),
        _ => {
            return Err(tr(
                "策划长图导出须使用二进制请求",
                "The shoot plan JPEG export requires a binary request",
            )
            .into())
        }
    };
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<crate::db::Store>();
        let _active = store.restart_gate.require_work()?;
        export_jpeg_payload(&payload)
    })
    .await
    .map_err(|e| e.to_string())?
}
