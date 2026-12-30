mod ai;
mod ai_settings;
mod airdrop;
mod album_cover;
mod album_directory;
mod app_updates;
mod backup;
mod book_export;
mod book_layout;
mod books;
pub mod cli;
mod cli_install;
mod collage;
mod content_refs;
mod context_menu;
mod credentials;
mod curation;
mod db;
mod groups;
mod link_import;
mod local_photo;
mod local_photo_picker;
mod locale;
mod model_profiles;
mod models;
mod music;
#[cfg(target_os = "macos")]
mod photo_fullscreen;
mod photo_metadata;
mod photos;
mod planning;
mod planning_export;
mod png_export;
mod restart_gate;
mod social;
mod work_directory;
mod works_map_covers;

use db::Store;
use locale::tr;
use models::{GroupInput, Snapshot};
use serde_json::Value;
use tauri::{AppHandle, Manager};

#[tauri::command]
async fn load_snapshot(app: AppHandle) -> Result<Snapshot, String> {
    db::with_connection(app, |conn| db::snapshot(conn)).await
}

#[tauri::command]
async fn snapshot_after_external_edit(
    app: AppHandle,
    known_version: Option<u32>,
) -> Result<(u32, Option<Snapshot>), String> {
    db::with_connection(app, move |conn| {
        let tx = conn.transaction().map_err(|error| error.to_string())?;
        let version: u32 = tx
            .pragma_query_value(None, "data_version", |row| row.get(0))
            .map_err(|error| error.to_string())?;
        let snapshot = if known_version == Some(version) {
            None
        } else {
            Some(db::snapshot(&tx)?)
        };
        Ok((version, snapshot))
    })
    .await
}

#[tauri::command]
async fn import_photos(
    app: AppHandle,
    paths: Vec<String>,
    library: String,
    group_id: Option<String>,
) -> Result<photos::ImportResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        let _active = store.restart_gate.require_work()?;
        photos::import_local(&store, paths, &library, group_id.as_deref()).map(|(result, _)| result)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn create_group(app: AppHandle, input: GroupInput) -> Result<Snapshot, String> {
    db::with_connection(app, move |conn| groups::create(conn, input)).await
}

#[tauri::command]
async fn edit_album_directory(
    app: AppHandle,
    edit: models::AlbumDirectoryEdit,
) -> Result<Snapshot, String> {
    db::with_connection(app, move |conn| album_directory::edit(conn, edit)).await
}

#[tauri::command]
async fn update_group(
    app: AppHandle,
    id: String,
    patch: Value,
    expected_cover: Option<models::AlbumCover>,
) -> Result<Snapshot, String> {
    let group_id = id.clone();
    let snapshot = db::with_connection(app.clone(), move |conn| {
        let cover = patch
            .as_object()
            .filter(|fields| fields.len() == 1)
            .and_then(|fields| fields.get("cover"))
            .ok_or(tr("无效相簿封面修改", "Invalid album cover change"))?;
        groups::save_cover(conn, &id, cover, expected_cover.as_ref())
    })
    .await?;
    album_cover::prewarm(app, &snapshot, group_id);
    Ok(snapshot)
}

#[tauri::command]
async fn delete_group(app: AppHandle, id: String) -> Result<Snapshot, String> {
    work_directory::runtime::delete_group(app, id).await
}

#[tauri::command]
async fn update_photo(
    app: AppHandle,
    id: String,
    patch: Value,
    expected: Value,
) -> Result<Snapshot, String> {
    db::with_connection(app, move |conn| {
        photos::update_from_baseline(conn, &id, patch, expected)
    })
    .await
}

#[tauri::command]
async fn set_photo_regions(
    app: AppHandle,
    photos: Vec<photos::PhotoRegionBaseline>,
    region_id: String,
    group_id: Option<String>,
) -> Result<Snapshot, String> {
    db::with_connection(app, move |conn| {
        photos::set_location_regions(conn, &photos, &region_id, group_id.as_deref())
    })
    .await
}

#[tauri::command]
async fn set_works_map_region_cover(
    app: AppHandle,
    region_id: String,
    photo_id: Option<String>,
) -> Result<(), String> {
    db::with_connection(app, move |conn| {
        works_map_covers::save(conn, &region_id, photo_id.as_deref())
    })
    .await
}

#[tauri::command]
async fn add_photos_to_group(
    app: AppHandle,
    group_id: String,
    photo_ids: Vec<String>,
) -> Result<Snapshot, String> {
    db::with_connection(app, move |conn| groups::add(conn, &group_id, &photo_ids)).await
}

#[tauri::command]
async fn set_membership_statuses(
    app: AppHandle,
    group_id: String,
    photo_ids: Vec<String>,
    status: String,
) -> Result<Snapshot, String> {
    db::with_connection(app, move |conn| {
        groups::set_statuses(conn, &group_id, &photo_ids, &status)
    })
    .await
}

#[tauri::command]
async fn relink_photo(app: AppHandle, photo_id: String, path: String) -> Result<Snapshot, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        let _active = store.restart_gate.require_work()?;
        photos::relink(&store, &photo_id, std::path::Path::new(&path))
    })
    .await
    .map_err(|e| e.to_string())?
}

fn desktop_context() -> tauri::Context<tauri::Wry> {
    tauri::generate_context!()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .register_asynchronous_uri_scheme_protocol("work-photo", work_directory::serve)
        .setup(|app| {
            #[cfg(target_os = "macos")]
            context_menu::observe(app)?;
            #[cfg(target_os = "macos")]
            photo_fullscreen::observe(app)?;
            let root = app.path().app_data_dir()?;
            let store = Store::open(root).map_err(std::io::Error::other)?;
            app.manage(store);
            app.manage(curation::CurationStore::default());
            app.manage(link_import::LinkImportStore::default());
            app.manage(music::MusicCache::default());
            work_directory::start_monitor(app.handle()).map_err(std::io::Error::other)?;
            app_updates::setup(app.handle());
            Ok(())
        })
        .invoke_handler(restart_gate::protect_invocations(tauri::generate_handler![
            app_updates::app_update_info,
            app_updates::check_app_update,
            app_updates::install_app_update,
            context_menu::popup_context_menu,
            #[cfg(target_os = "macos")]
            photo_fullscreen::set_book_titlebar,
            cli_install::cli_install_status,
            cli_install::install_cli,
            locale::set_interface_locale,
            load_snapshot,
            snapshot_after_external_edit,
            import_photos,
            create_group,
            edit_album_directory,
            update_group,
            album_cover::read_album_cover,
            delete_group,
            update_photo,
            set_photo_regions,
            set_works_map_region_cover,
            photo_metadata::read_photo_metadata,
            add_photos_to_group,
            set_membership_statuses,
            airdrop::share_album_airdrop,
            relink_photo,
            local_photo_picker::choose_local_photo_sources,
            curation::prepare_import,
            link_import::prepare_link_import,
            link_import::cancel_link_import,
            curation::save_album_info,
            curation::prepare_group_curation,
            curation::commit_curation,
            curation::cancel_curation,
            collage::export_collage_png,
            model_profiles::models_list,
            model_profiles::models_save,
            model_profiles::models_delete,
            planning::plans_list,
            planning::plans_save,
            planning::plans_delete,
            planning_export::plans_export_jpeg,
            social::social_list,
            social::social_save,
            social::social_delete,
            books::books_list,
            books::books_get,
            books::books_create,
            books::books_save_version,
            books::books_rename,
            books::books_delete,
            books::books_append_photos,
            book_export::books_export,
            ai::ai_settings,
            ai::ai_save_settings,
            ai::ai_remove_settings,
            ai::ai_list_analyses,
            ai::ai_analyze_photo,
            ai::ai_run_text,
            backup::backup_create,
            backup::backup_restore,
            music::music_import,
            work_directory::runtime::get_work_directory,
            work_directory::runtime::bind_work_directory,
            work_directory::runtime::relink_work_directory,
            work_directory::runtime::unbind_work_directory,
            work_directory::runtime::resolve_work_directory,
            work_directory::runtime::retry_work_directory_job,
            music::music_release
        ]))
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main"
                    && window
                        .try_state::<Store>()
                        .is_some_and(|store| store.restart_gate.is_locked())
                {
                    api.prevent_close();
                }
            }
        })
        .build(desktop_context())
        .expect("Foliune 桌面运行失败")
        .run(|app, event| {
            if let tauri::RunEvent::ExitRequested { api, .. } = event {
                if app
                    .try_state::<Store>()
                    .is_some_and(|store| store.restart_gate.is_installing())
                {
                    api.prevent_exit();
                }
            }
        });
}

#[cfg(test)]
mod backup_tests;
#[cfg(test)]
mod book_tests;
#[cfg(test)]
mod curation_tests;
#[cfg(test)]
mod tests;

#[cfg(test)]
mod editorial_tests;

#[cfg(test)]
mod collage_tests;

#[cfg(test)]
mod planning_tests;
