use crate::{
    book_export,
    books::{self, BookChapter, CreateBookInput},
    db::Store,
    groups,
    models::GroupInput,
    photos,
};
use base64::{engine::general_purpose::STANDARD, Engine};
use image::{Rgb, RgbImage};

fn store() -> (tempfile::TempDir, Store) {
    let root = tempfile::tempdir().unwrap();
    let store = Store::open(root.path().join("managed")).unwrap();
    books::init(&store.connection.lock().unwrap()).unwrap();
    (root, store)
}
fn photo(root: &tempfile::TempDir, store: &Store, name: &str, library: &str) -> String {
    let path = root.path().join(name);
    RgbImage::from_pixel(80, 60, Rgb([12, 48, 96]))
        .save(&path)
        .unwrap();
    photos::import(store, vec![path.to_str().unwrap().into()], library, None)
        .unwrap()
        .imported_ids[0]
        .clone()
}
pub(crate) fn input(ids: Vec<String>) -> CreateBookInput {
    CreateBookInput {
        title: "海岸 <script> & 旅途".into(),
        template: "white".into(),
        page_width: 1200,
        page_height: 900,
        chapters: vec![BookChapter {
            x: None,
            y: None,
            id: "chapter-1".into(),
            title: "第一章".into(),
            photo_ids: ids,
        }],
    }
}

#[test]
fn album_deletion_hides_history_only_photo_and_preserves_current_book_on_restore() {
    let (root, store) = store();
    let history_photo = photo(&root, &store, "history.png", "collection");
    let current_photo = photo(&root, &store, "current.png", "collection");
    let mut conn = store.connection.lock().unwrap();
    let album = groups::create(
        &conn,
        GroupInput {
            folder_id: None,
            library: "collection".into(),
            name: "删除画册素材相簿".into(),
            description: String::new(),
            capacity: None,
        },
    )
    .unwrap()
    .groups[0]
        .id
        .clone();
    groups::add(
        &mut conn,
        &album,
        &[history_photo.clone(), current_photo.clone()],
    )
    .unwrap();
    let first = books::create(&mut conn, input(vec![history_photo.clone()])).unwrap();
    let mut replacement = crate::book_layout::generate(
        input(vec![current_photo.clone()]).chapters,
        "full",
        1200,
        900,
    )
    .unwrap();
    replacement.pages[0].caption = "保留当前编辑".into();
    let saved = books::save_version(
        &mut conn,
        &first.book.id,
        &first.book.current_version_id,
        replacement,
    )
    .unwrap();
    let current_id = &saved.book.current_version_id;
    let history_id = &first.book.current_version_id;
    conn.execute(
        "UPDATE book_versions SET data=json_set(data,'$.reflowUndoId',?1) WHERE id=?2",
        [history_id, current_id],
    )
    .unwrap();
    let rows_before_delete = stored_rows(&conn, &saved.book.id);

    let state = crate::work_directory::runtime::delete_album(&mut conn, &album).unwrap();
    assert_eq!(state.hidden_photo_ids, [history_photo.clone()]);
    assert!(state.photos.iter().any(|p| p.id == current_photo));
    assert!(books::create(&mut conn, input(vec![history_photo.clone()])).is_err());
    assert!(books::append_photos(&mut conn, &saved.book.id, vec![history_photo.clone()]).is_err());
    assert!(book_export::document(
        &conn,
        &saved.book.id,
        history_id,
        crate::locale::Locale::Chinese,
        &mut Vec::new()
    )
    .is_err());
    assert_eq!(stored_rows(&conn, &saved.book.id), rows_before_delete);

    let original: String = conn
        .query_row(
            "SELECT original_path FROM photos WHERE id=?1",
            [&history_photo],
            |row| row.get(0),
        )
        .unwrap();
    let original_bytes = std::fs::read(original).unwrap();
    drop(conn);
    let archive = root.path().join("book-backup.zip");
    assert_eq!(
        crate::backup::create(&store, &archive).unwrap().photo_count,
        1
    );
    let target = Store::open(root.path().join("target")).unwrap();
    let restored = crate::backup::restore(&target, &archive).unwrap();
    assert_eq!(restored.photo_count, 1);
    assert_eq!(restored.snapshot.hidden_photo_ids, [history_photo.clone()]);
    let mut conn = target.connection.lock().unwrap();
    assert_eq!(stored_rows(&conn, &saved.book.id), rows_before_delete);
    let detail = books::get(&conn, &saved.book.id).unwrap();
    assert_eq!(&detail.book.current_version_id, current_id);
    assert_eq!(
        detail.book.cover_photo_id.as_deref(),
        Some(current_photo.as_str())
    );
    assert_eq!(detail.versions[0].input.pages[0].caption, "保留当前编辑");
    let original: String = conn
        .query_row(
            "SELECT original_path FROM photos WHERE id=?1",
            [&history_photo],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(std::fs::read(original).unwrap(), original_bytes);
    let edited = books::save_version(
        &mut conn,
        &saved.book.id,
        current_id,
        current_input(&detail),
    )
    .unwrap();
    let rows_after_save = stored_rows(&conn, &saved.book.id);
    assert!(rows_before_delete
        .iter()
        .all(|row| rows_after_save.contains(row)));
    let new_data = &rows_after_save
        .iter()
        .find(|row| row.0 == edited.book.current_version_id)
        .unwrap()
        .3;
    assert!(!new_data.contains("reflowUndoId"));
}

#[test]
fn archive_restore_rejects_hidden_current_book_references() {
    let (root, store) = store();
    let current_photo = photo(&root, &store, "current.png", "collection");
    let mut conn = store.connection.lock().unwrap();
    books::create(&mut conn, input(vec![current_photo.clone()])).unwrap();
    conn.execute(
        "UPDATE photos SET hidden_after_album_delete=1 WHERE id=?1",
        [&current_photo],
    )
    .unwrap();
    drop(conn);
    let archive = root.path().join("hidden-current.zip");
    crate::backup::create(&store, &archive).unwrap();
    let error = crate::backup::restore(&store, &archive).err().unwrap();
    assert!(error.contains(&format!("选片不存在：{current_photo}")));
}

#[test]
fn book_uses_both_libraries_and_survives_group_discard_and_reopen() {
    let (root, store) = store();
    let collection = photo(&root, &store, "collection.jpg", "collection");
    let work = photo(&root, &store, "work.png", "work");
    let mut conn = store.connection.lock().unwrap();
    let group = groups::create(
        &conn,
        GroupInput {
            folder_id: None,
            library: "collection".into(),
            name: "收藏组".into(),
            description: String::new(),
            capacity: None,
        },
    )
    .unwrap()
    .groups[0]
        .id
        .clone();
    groups::add(&mut conn, &group, &[collection.clone()]).unwrap();
    let detail = books::create(&mut conn, input(vec![collection.clone(), work.clone()])).unwrap();
    assert_eq!(
        detail.book.cover_photo_id.as_deref(),
        Some(collection.as_str())
    );
    groups::set_statuses(&mut conn, &group, &[collection.clone()], "discarded").unwrap();
    assert_eq!(
        books::list(&conn).unwrap()[0].cover_photo_id.as_deref(),
        Some(collection.as_str())
    );
    assert_eq!(
        books::get(&conn, &detail.book.id).unwrap().versions[0]
            .input
            .chapters[0]
            .photo_ids,
        vec![collection, work]
    );
    let id = detail.book.id;
    drop(conn);
    drop(store);
    let reopened = Store::open(root.path().join("managed")).unwrap();
    let conn = reopened.connection.lock().unwrap();
    assert_eq!(books::get(&conn, &id).unwrap().book.photo_count, 2);
}

#[test]
fn shelf_cover_follows_current_reading_order_and_skips_unavailable_files() {
    let (root, store) = store();
    let first = photo(&root, &store, "first.jpg", "collection");
    let second = photo(&root, &store, "second.png", "work");
    let third = photo(&root, &store, "third.jpg", "work");
    let mut conn = store.connection.lock().unwrap();
    let created = books::create(
        &mut conn,
        input(vec![first.clone(), second.clone(), third.clone()]),
    )
    .unwrap();
    let mut reordered = created.versions[0].input.clone();
    reordered.pages.swap(0, 1);
    reordered.chapters[0].photo_ids.swap(0, 1);
    let saved = books::save_version(
        &mut conn,
        &created.book.id,
        &created.book.current_version_id,
        reordered,
    )
    .unwrap();
    assert_eq!(saved.book.cover_photo_id.as_deref(), Some(second.as_str()));
    let listed = books::list(&conn).unwrap();
    assert_eq!(listed[0].cover_photo_id, saved.book.cover_photo_id);
    assert_eq!((listed[0].version_count, listed[0].photo_count), (2, 3));

    let original: String = conn
        .query_row(
            "SELECT original_path FROM photos WHERE id=?1",
            [&second],
            |row| row.get(0),
        )
        .unwrap();
    std::fs::remove_file(original).unwrap();
    assert_eq!(
        books::list(&conn).unwrap()[0].cover_photo_id.as_deref(),
        Some(first.as_str())
    );
    let thumbnail: String = conn
        .query_row(
            "SELECT thumbnail_path FROM photos WHERE id=?1",
            [&first],
            |row| row.get(0),
        )
        .unwrap();
    std::fs::remove_file(thumbnail).unwrap();
    assert_eq!(
        books::get(&conn, &created.book.id)
            .unwrap()
            .book
            .cover_photo_id
            .as_deref(),
        Some(third.as_str())
    );
    let original: String = conn
        .query_row(
            "SELECT original_path FROM photos WHERE id=?1",
            [&third],
            |row| row.get(0),
        )
        .unwrap();
    std::fs::remove_file(original).unwrap();
    let listed = books::list(&conn).unwrap();
    assert_eq!(listed[0].cover_photo_id, None);
    assert_eq!(listed[0].photo_count, 3);
}

#[test]
fn new_book_layout_respects_selected_template() {
    let (root, store) = store();
    let a = photo(&root, &store, "a.jpg", "collection");
    let b = photo(&root, &store, "b.jpg", "work");
    let mut conn = store.connection.lock().unwrap();
    let mut create = input(vec![a, b]);
    create.template = "pair".into();
    let created = books::create(&mut conn, create).unwrap();
    assert_eq!(created.book.version_count, 1);
    let layout = &created.versions[0].input;
    assert_eq!(layout.template, "pair");
    assert_eq!(layout.pages.len(), 1);
    assert_eq!(layout.pages[0].items.len(), 2);
}

#[test]
fn invalid_layout_and_missing_references_leave_versions_unchanged() {
    let (root, store) = store();
    let a = photo(&root, &store, "a.jpg", "work");
    let mut conn = store.connection.lock().unwrap();
    assert!(books::create(&mut conn, input(vec!["missing-photo".into()])).is_err());
    assert!(books::list(&conn).unwrap().is_empty());
    let mut invalid_template = input(vec![a.clone()]);
    invalid_template.template = "invented".into();
    assert!(books::create(&mut conn, invalid_template).is_err());
    let detail = books::create(&mut conn, input(vec![a])).unwrap();
    let mut invalid = detail.versions[0].input.clone();
    invalid.pages[0].items[0].x = 99.0;
    assert!(books::save_version(
        &mut conn,
        &detail.book.id,
        &detail.book.current_version_id,
        invalid
    )
    .is_err());
    let after = books::get(&conn, &detail.book.id).unwrap();
    assert_eq!(after.book.version_count, 1);
    assert_eq!(after.versions[0].input.pages[0].items[0].x, 10.0);
}

#[test]
fn html_contains_original_images_utf8_and_escaped_text() {
    let (root, store) = store();
    let path = root.path().join("a.png");
    RgbImage::from_pixel(80, 60, Rgb([12, 48, 96]))
        .save(&path)
        .unwrap();
    let (imported, _) = photos::import_local(
        &store,
        vec![path.to_str().unwrap().into()],
        "collection",
        None,
    )
    .unwrap();
    let a = &imported.imported_ids[0];
    let mut conn = store.connection.lock().unwrap();
    let detail = books::create(&mut conn, input(vec![a.clone()])).unwrap();
    assert_eq!(detail.book.cover_photo_id.as_deref(), Some(a.as_str()));
    let mut manual = detail.versions[0].input.clone();
    manual.pages[0].caption = "说明 </script> & \"文本\"".into();
    let detail = books::save_version(
        &mut conn,
        &detail.book.id,
        &detail.book.current_version_id,
        manual,
    )
    .unwrap();
    let original = std::fs::read(&path).unwrap();
    let mut out = Vec::new();
    book_export::document(
        &conn,
        &detail.book.id,
        &detail.book.current_version_id,
        crate::locale::Locale::English,
        &mut out,
    )
    .unwrap();
    let html = String::from_utf8(out).unwrap();
    assert!(html.contains("<html lang=\"en\">"));
    assert!(html.contains("<meta charset=\"utf-8\">"));
    assert!(html.contains("1 page"));
    assert!(html.contains("Toggle Single Page / Spread"));
    assert!(!html.contains("<span class=\"book-surface\""));
    assert!(!html.contains("data-material=\"paper\""));
    assert!(html.contains("aria-label=\"Page 1\""));
    assert!(html.contains("data:image/png;base64,"));
    assert!(html.contains(&STANDARD.encode(original)));
    assert!(html.contains("海岸 &lt;script&gt; &amp; 旅途"));
    assert!(html.contains("说明 &lt;/script&gt; &amp; &quot;文本&quot;"));
    assert!(!html.contains(path.to_str().unwrap()));
    let target = root.path().join("画册.html");
    book_export::export(
        &conn,
        &detail.book.id,
        &detail.book.current_version_id,
        crate::locale::Locale::Chinese,
        &target,
    )
    .unwrap();
    let html = std::fs::read_to_string(target).unwrap();
    assert!(html.contains("<html lang=\"zh-CN\">"));
    assert!(html.contains("1 页"));
    assert!(html.contains("切换单页 / 双页"));
    assert!(html.contains("aria-label=\"第 1 页\""));
    assert!(html.contains("data:image/png;base64,"));
    std::fs::remove_file(path).unwrap();
    assert_eq!(books::list(&conn).unwrap()[0].cover_photo_id, None);
}

#[test]
fn export_missing_original_preserves_target_and_delete_preserves_photos() {
    let (root, store) = store();
    let a = photo(&root, &store, "a.png", "collection");
    let mut conn = store.connection.lock().unwrap();
    let detail = books::create(&mut conn, input(vec![a.clone()])).unwrap();
    let path: String = conn
        .query_row(
            "SELECT original_path FROM photos WHERE id=?1",
            [&a],
            |row| row.get(0),
        )
        .unwrap();
    std::fs::remove_file(path).unwrap();
    let target = root.path().join("existing.html");
    std::fs::write(&target, "keep existing file").unwrap();
    let error = book_export::export(
        &conn,
        &detail.book.id,
        &detail.book.current_version_id,
        crate::locale::Locale::Chinese,
        &target,
    )
    .unwrap_err();
    assert!(error.contains("原图缺失"));
    assert_eq!(
        std::fs::read_to_string(target).unwrap(),
        "keep existing file"
    );
    assert!(std::fs::read_dir(root.path()).unwrap().all(|e| !e
        .unwrap()
        .file_name()
        .to_string_lossy()
        .starts_with(".foliune-")));
    books::delete(&mut conn, &detail.book.id).unwrap();
    assert!(books::list(&conn).unwrap().is_empty());
    let count: u32 = conn
        .query_row("SELECT COUNT(*) FROM photos WHERE id=?1", [a], |row| {
            row.get(0)
        })
        .unwrap();
    assert_eq!(count, 1);
}

#[test]
fn adding_selected_photos_creates_new_version_and_keeps_previous_manual_layout() {
    let (root, store) = store();
    let first = photo(&root, &store, "first.jpg", "collection");
    let second = photo(&root, &store, "second.png", "work");
    let mut conn = store.connection.lock().unwrap();
    let created = books::create(&mut conn, input(vec![first.clone()])).unwrap();
    let mut manual = created.versions[0].input.clone();
    manual.pages[0].caption = "原有手工文字".into();
    let saved = books::save_version(
        &mut conn,
        &created.book.id,
        &created.book.current_version_id,
        manual,
    )
    .unwrap();
    let old_id = saved.book.current_version_id.clone();
    let before = stored_rows(&conn, &saved.book.id);
    let appended = books::append_photos(
        &mut conn,
        &saved.book.id,
        vec![first, second.clone(), second],
    )
    .unwrap();
    assert_eq!(appended.book.version_count, 3);
    assert_eq!(appended.book.photo_count, 2);
    assert_eq!(
        appended.versions[0].input.pages.len(),
        saved.versions[0].input.pages.len()
    );
    assert_eq!(
        serde_json::to_value(&appended.versions[0].input.chapters).unwrap(),
        serde_json::to_value(&saved.versions[0].input.chapters).unwrap()
    );
    assert_eq!(appended.versions[0].input.pool.len(), 2);
    assert_ne!(appended.book.current_version_id, old_id);
    assert_eq!(appended.versions[0].input.pages[0].caption, "原有手工文字");
    let after = stored_rows(&conn, &saved.book.id);
    assert!(before.iter().all(|row| after.contains(row)));
}

fn current_input(detail: &books::BookDetail) -> books::VersionInput {
    detail.versions[0].input.clone()
}
fn stored_rows(
    conn: &rusqlite::Connection,
    book_id: &str,
) -> Vec<(String, String, String, String)> {
    let mut statement = conn
        .prepare("SELECT id,created_at,kind,data FROM book_versions WHERE book_id=?1 ORDER BY id")
        .unwrap();
    statement
        .query_map([book_id], |row| {
            Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?))
        })
        .unwrap()
        .map(Result::unwrap)
        .collect()
}

#[test]
fn editor_saves_are_immutable_and_stale_save_and_export_are_rejected() {
    let (root, store) = store();
    let a = photo(&root, &store, "a.jpg", "work");
    let mut conn = store.connection.lock().unwrap();
    let created = books::create(&mut conn, input(vec![a])).unwrap();
    let mut draft = current_input(&created);
    draft.pages[0].caption = "第一次编辑".into();
    let saved = books::save_version(
        &mut conn,
        &created.book.id,
        &created.book.current_version_id,
        draft.clone(),
    )
    .unwrap();
    let before = stored_rows(&conn, &created.book.id);
    draft.pages[0].caption = "继续编辑".into();
    let saved_again = books::save_version(
        &mut conn,
        &saved.book.id,
        &saved.book.current_version_id,
        draft.clone(),
    )
    .unwrap();
    let after = stored_rows(&conn, &saved.book.id);
    for row in before {
        assert!(after.contains(&row), "saved row was modified");
    }
    assert_eq!(saved_again.book.version_count, 3);
    assert!(books::save_version(
        &mut conn,
        &saved.book.id,
        &saved.book.current_version_id,
        draft
    )
    .is_err());
    let mut out = Vec::new();
    assert!(book_export::document(
        &conn,
        &saved.book.id,
        &saved.book.current_version_id,
        crate::locale::Locale::Chinese,
        &mut out
    )
    .is_err());
    assert!(out.is_empty());
    assert_eq!(stored_rows(&conn, &saved.book.id), after);
}

#[test]
fn draft_pool_and_layout_are_independent_and_cover_keeps_its_own_reference() {
    use crate::books::{BookPage, BookPageRole};
    let (root, store) = store();
    let a = photo(&root, &store, "pool.jpg", "collection");
    let b = photo(&root, &store, "cover.jpg", "work");
    let mut conn = store.connection.lock().unwrap();
    let mut create = input(Vec::new());
    create.template = "draft".into();
    let empty = books::create(&mut conn, create).unwrap();
    let draft = &empty.versions[0].input;
    assert!(draft.pages.is_empty());
    assert!(draft.chapters.is_empty());
    assert!(draft.pool[0].photo_ids.is_empty());
    let added = books::append_photos(&mut conn, &empty.book.id, vec![a.clone()]).unwrap();
    assert!(added.versions[0].input.pages.is_empty());
    assert!(added.versions[0].input.chapters.is_empty());
    assert_eq!(added.book.cover_photo_id.as_deref(), Some(a.as_str()));

    let mut layout =
        crate::book_layout::generate(input(vec![a.clone()]).chapters, "white", 1200, 900).unwrap();
    layout.template = "gallery".into();
    layout.pages[0].motif = Some(books::BookPageMotif::Index);
    layout.pool.clear();
    let mut cover_item = layout.pages[0].items[0].clone();
    cover_item.photo_id = b.clone();
    layout.pages.insert(
        0,
        BookPage {
            role: Some(BookPageRole::Cover),
            motif: Some(books::BookPageMotif::Band),
            id: "cover".into(),
            chapter_id: String::new(),
            title: "封面".repeat(32),
            caption: String::new(),
            caption_style: None,
            title_style: None,
            text_boxes: Vec::new(),
            items: vec![cover_item],
        },
    );
    layout.pages.push(BookPage {
        role: Some(BookPageRole::Back),
        motif: Some(books::BookPageMotif::Pause),
        id: "back".into(),
        chapter_id: String::new(),
        title: String::new(),
        caption: String::new(),
        caption_style: None,
        title_style: None,
        text_boxes: Vec::new(),
        items: Vec::new(),
    });
    let saved = books::save_version(
        &mut conn,
        &added.book.id,
        &added.book.current_version_id,
        layout,
    )
    .unwrap();
    assert_eq!(saved.book.photo_count, 2);
    assert_eq!(saved.book.cover_photo_id.as_deref(), Some(b.as_str()));
    let mut candidates = [a.clone(), b.clone()].into_iter().collect();
    books::exclude_currently_referenced_photos(&conn, &mut candidates).unwrap();
    assert!(candidates.is_empty());
    crate::books::validate_archive(&conn).unwrap();
    let mut output = Vec::new();
    book_export::document(
        &conn,
        &saved.book.id,
        &saved.book.current_version_id,
        crate::locale::Locale::Chinese,
        &mut output,
    )
    .unwrap();
    let html = String::from_utf8(output).unwrap();
    assert!(html.contains("data-template=\"gallery\""));
    assert!(html.contains(
        "--book-title-size:9cqw;--book-display-size:39cqw;--book-body-title-size:2.8cqw"
    ));
    assert!(html.contains(
        "--book-title-size:3.5cqw;--book-display-size:4cqw;--book-body-title-size:1.875cqw"
    ));
    assert!(html.contains("aria-label=\"第 1 页\""));
    assert!(!html.contains(".book-design-controls"));
    assert!(!html.contains(".modal:has"));
    assert!(html.contains(".book-export-volume{position:relative;display:flex"));
    assert!(html.contains(".spread .book-export-volume:not([data-view=spread]){width:50%}"));
    assert!(html.contains("<main data-binding=\"gallery\">"));
    assert_eq!(
        html.matches("<span class=\"book-surface\" aria-hidden=\"true\"></span>")
            .count(),
        3
    );
    assert!(html.contains("data-material=\"paper\" aria-pressed=\"true\""));
    assert!(html.contains("data-material=\"flat\" aria-pressed=\"false\""));
    assert!(html.contains(".book-export-volume{display:contents!important}"));
    assert!(html.contains("filter: none !important"));
    assert!(!html.contains("@import"));
    assert!(!html.contains("<link"));
    assert!(html.contains("data-role=\"cover\""));
    assert!(html.contains("data-role=\"back\" data-motif=\"pause\" data-empty=\"true\""));
    assert!(html.contains("data-motif=\"band\""));
    assert!(html.contains("<span class=\"book-page-index\" aria-hidden=\"true\">01</span>"));
    assert_eq!(html.matches("<span class=\"book-page-number\">").count(), 1);
    assert!(html.contains("<span class=\"book-page-number\">01</span>"));
    assert!(!html.contains("<h2></h2>"));
    drop(conn);
    let archive = root.path().join("independent-pool.zip");
    crate::backup::create(&store, &archive).unwrap();
    let target = Store::open(root.path().join("restored")).unwrap();
    crate::backup::restore(&target, &archive).unwrap();
    let restored = books::get(&target.connection.lock().unwrap(), &saved.book.id).unwrap();
    assert_eq!(restored.book.cover_photo_id.as_deref(), Some(b.as_str()));
    assert!(restored.versions[0].input.pool.is_empty());
}

#[test]
fn pool_positions_and_duplicate_references_are_validated_without_writing_versions() {
    let (root, store) = store();
    let a = photo(&root, &store, "a.jpg", "work");
    let mut conn = store.connection.lock().unwrap();
    let created = books::create(&mut conn, input(vec![a.clone()])).unwrap();
    let mut draft = created.versions[0].input.clone();
    draft.pool[0].x = Some(-1.0);
    assert!(books::save_version(
        &mut conn,
        &created.book.id,
        &created.book.current_version_id,
        draft
    )
    .is_err());
    let mut draft = created.versions[0].input.clone();
    draft.pool[0].photo_ids.push(a);
    assert!(books::save_version(
        &mut conn,
        &created.book.id,
        &created.book.current_version_id,
        draft
    )
    .is_err());
    assert_eq!(
        books::get(&conn, &created.book.id)
            .unwrap()
            .book
            .version_count,
        1
    );
}

#[test]
fn page_motif_is_optional_and_only_accepts_supported_values() {
    let page = serde_json::json!({
        "id": "page", "chapterId": "chapter", "title": "", "caption": "", "items": []
    });
    let decoded: books::BookPage = serde_json::from_value(page.clone()).unwrap();
    assert!(decoded.motif.is_none());
    assert!(serde_json::to_value(decoded)
        .unwrap()
        .get("motif")
        .is_none());
    for value in [
        "index",
        "number",
        "pause",
        "band",
        "panorama",
        "continuation",
    ] {
        let mut input = page.clone();
        input["motif"] = value.into();
        let decoded: books::BookPage = serde_json::from_value(input).unwrap();
        assert_eq!(serde_json::to_value(decoded).unwrap()["motif"], value);
    }
    let mut input = page;
    input["motif"] = "unsupported".into();
    assert!(serde_json::from_value::<books::BookPage>(input).is_err());
}

#[test]
fn panorama_export_draws_two_halves_from_one_reference_and_ignores_unpaired_motifs() {
    use books::{BookPage, BookPageMotif, BookPageRole};
    let (root, store) = store();
    let id = photo(&root, &store, "panorama.jpg", "work");
    let mut conn = store.connection.lock().unwrap();
    let created = books::create(&mut conn, input(vec![id.clone()])).unwrap();
    let mut layout = created.versions[0].input.clone();
    layout.template = "bleed".into();
    layout.pages[0].motif = Some(BookPageMotif::Panorama);
    layout.pages[0].items[0].fit = "cover".into();
    let mut continuation = layout.pages[0].clone();
    continuation.id = "continuation".into();
    continuation.motif = Some(BookPageMotif::Continuation);
    continuation.items.clear();
    layout.pages.push(continuation);
    layout.pages.insert(
        0,
        BookPage {
            role: Some(BookPageRole::Cover),
            motif: None,
            id: "cover".into(),
            chapter_id: String::new(),
            title: String::new(),
            caption: String::new(),
            caption_style: None,
            title_style: None,
            text_boxes: Vec::new(),
            items: Vec::new(),
        },
    );
    let saved = books::save_version(
        &mut conn,
        &created.book.id,
        &created.book.current_version_id,
        layout,
    )
    .unwrap();
    assert_eq!(saved.book.photo_count, 1);
    assert_eq!(
        saved.versions[0]
            .input
            .pages
            .iter()
            .map(|page| page.items.len())
            .sum::<usize>(),
        1
    );
    let mut output = Vec::new();
    book_export::document(
        &conn,
        &saved.book.id,
        &saved.book.current_version_id,
        crate::locale::Locale::English,
        &mut output,
    )
    .unwrap();
    let html = String::from_utf8(output).unwrap();
    assert!(html.contains("data-motif=\"panorama\""));
    assert!(html.contains("data-motif=\"continuation\""));
    assert_eq!(html.matches("<img alt=").count(), 2);
    let right = html
        .split("id=\"page-3\"")
        .nth(1)
        .unwrap()
        .split('>')
        .next()
        .unwrap();
    assert!(right.contains("data-spread=\"01\""));
    assert!(!right.contains("data-empty"));
    assert!(right.contains("data-full=\"true\""));

    let mut unpaired = saved.versions[0].input.clone();
    unpaired.template = "studio".into();
    unpaired.pages[1].motif = Some(BookPageMotif::Number);
    let saved = books::save_version(
        &mut conn,
        &saved.book.id,
        &saved.book.current_version_id,
        unpaired,
    )
    .unwrap();
    let mut output = Vec::new();
    book_export::document(
        &conn,
        &saved.book.id,
        &saved.book.current_version_id,
        crate::locale::Locale::English,
        &mut output,
    )
    .unwrap();
    let html = String::from_utf8(output).unwrap();
    assert_eq!(html.matches("<img alt=").count(), 1);
    assert!(!html.contains("data-motif=\"continuation\""));
    let right = html
        .split("id=\"page-3\"")
        .nth(1)
        .unwrap()
        .split('>')
        .next()
        .unwrap();
    assert!(right.contains("data-empty=\"true\""));

    assert!(html.contains("<span class=\"book-page-index\" aria-hidden=\"true\">(01)</span>"));
    let mut mismatched = saved.versions[0].input.clone();
    mismatched.pages[1].motif = Some(BookPageMotif::Panorama);
    mismatched.pages[2].chapter_id = "other".into();
    mismatched.chapters.push(BookChapter {
        id: "other".into(),
        title: String::new(),
        photo_ids: Vec::new(),
        x: None,
        y: None,
    });
    let saved = books::save_version(
        &mut conn,
        &saved.book.id,
        &saved.book.current_version_id,
        mismatched,
    )
    .unwrap();
    let mut output = Vec::new();
    book_export::document(
        &conn,
        &saved.book.id,
        &saved.book.current_version_id,
        crate::locale::Locale::English,
        &mut output,
    )
    .unwrap();
    let html = String::from_utf8(output).unwrap();
    assert_eq!(html.matches("<img alt=").count(), 1);
    assert!(!html.contains("data-motif=\"panorama\""));
    assert!(!html.contains("data-motif=\"continuation\""));

    let mut cover_pair = saved.versions[0].input.clone();
    cover_pair.pages[1].role = Some(BookPageRole::Cover);
    cover_pair.pages[2].chapter_id = cover_pair.pages[1].chapter_id.clone();
    cover_pair.chapters[0].photo_ids.clear();
    let saved = books::save_version(
        &mut conn,
        &saved.book.id,
        &saved.book.current_version_id,
        cover_pair,
    )
    .unwrap();
    let mut output = Vec::new();
    book_export::document(
        &conn,
        &saved.book.id,
        &saved.book.current_version_id,
        crate::locale::Locale::English,
        &mut output,
    )
    .unwrap();
    let html = String::from_utf8(output).unwrap();
    assert_eq!(html.matches("<img alt=").count(), 1);
    assert!(!html.contains("data-motif=\"panorama\""));
    assert!(!html.contains("data-motif=\"continuation\""));
    assert!(html.contains("--book-index-scale:1"));

    let mut long = saved.versions[0].input.clone();
    while long.pages.len() < 201 {
        let mut page = long.pages[2].clone();
        page.id = format!("blank-{}", long.pages.len());
        page.motif = Some(BookPageMotif::Number);
        long.pages.push(page);
    }
    let saved = books::save_version(
        &mut conn,
        &saved.book.id,
        &saved.book.current_version_id,
        long,
    )
    .unwrap();
    let mut output = Vec::new();
    book_export::document(
        &conn,
        &saved.book.id,
        &saved.book.current_version_id,
        crate::locale::Locale::English,
        &mut output,
    )
    .unwrap();
    let html = String::from_utf8(output).unwrap();
    let last = html
        .split("id=\"page-201\"")
        .nth(1)
        .unwrap()
        .split('>')
        .next()
        .unwrap();
    assert!(last.contains("data-spread=\"100\""));
    assert!(last.contains("--book-index-scale:0.6666666666666666"));
}
