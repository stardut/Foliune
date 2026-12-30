use crate::{
    backup, book_layout, book_tests, books,
    db::{self, Store},
    groups,
    model_profiles::{self, ModelInput},
    models::{GroupInput, Snapshot},
    photos, planning, planning_tests,
    social::{self, SocialInput, SocialPlatform},
    work_directory::runtime::delete_album,
};
use image::{Rgb, RgbImage};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::{Path, PathBuf},
};
use zip::{write::SimpleFileOptions, ZipArchive, ZipWriter};

fn setup(count: usize) -> (tempfile::TempDir, Store, Vec<String>) {
    let dir = tempfile::tempdir().unwrap();
    let store = Store::open(dir.path().join("managed")).unwrap();
    let source = dir.path().join("photo.png");
    RgbImage::from_pixel(24, 16, Rgb([80, 120, 140]))
        .save(&source)
        .unwrap();
    let paths = (0..count)
        .map(|_| source.to_string_lossy().into_owned())
        .collect();
    let ids = photos::import(&store, paths, "work", None)
        .unwrap()
        .imported_ids;
    (dir, store, ids)
}

fn model(ids: &[String]) -> ModelInput {
    ModelInput {
        name: "夏日肖像".into(),
        contact: "微信：portrait".into(),
        city: "杭州".into(),
        tags: vec!["自然".into(), "人像".into()],
        tag_options: Some(vec!["自然".into(), "人像".into(), "未选标签".into()]),
        notes: "窗边自然光".into(),
        gender: "女".into(),
        birthday: "1996-02-29".into(),
        height_cm: Some(173.5),
        weight_kg: Some(56.25),
        bust_cm: Some(85.0),
        waist_cm: Some(62.0),
        hips_cm: Some(89.0),
        photo_ids: ids.to_vec(),
        cover_photo_id: ids.first().cloned(),
    }
}

fn draft(ids: &[String]) -> SocialInput {
    SocialInput {
        name: "夏日序列".into(),
        platform: SocialPlatform::Moments,
        display_name: "摄影师".into(),
        title: "光与风".into(),
        body: "午后\n沿河散步。".into(),
        photo_ids: ids.to_vec(),
    }
}

#[test]
fn album_deletion_keeps_model_samples_and_legacy_social_photos() {
    let (_dir, store, ids) = setup(3);
    let mut conn = store.connection.lock().unwrap();
    let album = crate::groups::create(
        &conn,
        crate::models::GroupInput {
            folder_id: None,
            library: "work".into(),
            name: "素材".into(),
            description: String::new(),
            capacity: None,
        },
    )
    .unwrap()
    .groups[0]
        .id
        .clone();
    crate::groups::add(&mut conn, &album, &ids).unwrap();
    let profile = model_profiles::save(&mut conn, None, model(&ids[..1])).unwrap();
    let social = social::save(&mut conn, None, draft(&ids[1..2])).unwrap();
    let state = crate::work_directory::runtime::delete_album(&mut conn, &album).unwrap();
    assert_eq!(state.hidden_photo_ids, ids[2..]);
    assert_eq!(state.photos.len(), 2);
    assert_eq!(model_profiles::list(&conn).unwrap(), [profile.clone()]);
    assert_eq!(social::list(&conn).unwrap(), [social]);
    assert!(model_profiles::save(&mut conn, Some(&profile.id), model(&ids[2..])).is_err());
}

#[test]
fn whole_record_deletion_hides_only_photos_that_lose_their_last_current_reference() {
    let (dir, store, ids) = setup(9);
    let mut conn = store.connection.lock().unwrap();
    let [shared, book_only, plan_only, model_only, legacy_social, discarded, history, standalone, other_book] =
        ids.as_slice()
    else {
        panic!("expected nine photos")
    };
    let group = |name: &str| GroupInput {
        folder_id: None,
        library: "work".into(),
        name: name.into(),
        description: String::new(),
        capacity: None,
    };
    let album = groups::create(&conn, group("待删除相簿")).unwrap().groups[0]
        .id
        .clone();
    let kept_album = groups::create(&conn, group("废弃照片相簿"))
        .unwrap()
        .groups
        .into_iter()
        .find(|group| group.id != album)
        .unwrap()
        .id;
    groups::add(&mut conn, &album, &[shared.clone(), discarded.clone()]).unwrap();
    groups::add(&mut conn, &kept_album, std::slice::from_ref(discarded)).unwrap();
    groups::set_status(&mut conn, &kept_album, discarded, "discarded").unwrap();

    let book_with_history =
        |conn: &mut rusqlite::Connection, current: Vec<String>, historical: &str| {
            let mut initial = current.clone();
            initial.push(historical.into());
            let book = books::create(conn, book_tests::input(initial)).unwrap();
            let input = book_tests::input(current);
            let layout = book_layout::generate(
                input.chapters,
                &input.template,
                input.page_width,
                input.page_height,
            )
            .unwrap();
            books::save_version(conn, &book.book.id, &book.book.current_version_id, layout).unwrap()
        };
    let book = book_with_history(
        &mut conn,
        vec![shared.clone(), book_only.clone(), discarded.clone()],
        history,
    );
    let kept_book = book_with_history(&mut conn, vec![other_book.clone()], book_only);
    let plan = planning::save(
        &mut conn,
        None,
        planning_tests::input(&[
            shared.clone(),
            plan_only.clone(),
            legacy_social.clone(),
            other_book.clone(),
        ]),
    )
    .unwrap();
    let model = model_profiles::save(
        &mut conn,
        None,
        model(&[
            model_only.clone(),
            shared.clone(),
            discarded.clone(),
            other_book.clone(),
        ]),
    )
    .unwrap();
    let social = social::save(&mut conn, None, draft(std::slice::from_ref(legacy_social))).unwrap();
    photos::update(
        &mut conn,
        shared,
        json!({"title": "保存标题", "annotation": "保留批注"}),
    )
    .unwrap();

    let before = db::snapshot_with_hidden(&conn).unwrap();
    let photo_metadata = serde_json::to_value(&before.photos).unwrap();
    let files: Vec<_> = before
        .photos
        .iter()
        .flat_map(|photo| [&photo.original_path, &photo.thumbnail_path])
        .map(|path| (path, fs::read(path).unwrap()))
        .collect();
    let source = dir.path().join("photo.png");
    let source_bytes = fs::read(&source).unwrap();

    let assert_hidden = |snapshot: Snapshot, expected: &[&String]| {
        let mut expected = expected.iter().map(|id| (*id).clone()).collect::<Vec<_>>();
        expected.sort();
        assert_eq!(snapshot.hidden_photo_ids, expected);
        assert_eq!(snapshot.photos.len() + expected.len(), ids.len());
        assert!(snapshot
            .photos
            .iter()
            .all(|photo| !expected.contains(&photo.id)));
    };
    assert_hidden(delete_album(&mut conn, &album).unwrap(), &[]);
    assert_hidden(
        books::delete(&mut conn, &book.book.id).unwrap(),
        &[book_only],
    );
    assert_hidden(
        planning::delete(&mut conn, &plan.id).unwrap(),
        &[book_only, plan_only],
    );
    assert_hidden(
        model_profiles::delete(&mut conn, &model.id).unwrap(),
        &[book_only, plan_only, model_only, shared],
    );
    assert_hidden(
        books::delete(&mut conn, &kept_book.book.id).unwrap(),
        &[book_only, plan_only, model_only, shared, other_book],
    );
    let last = delete_album(&mut conn, &kept_album).unwrap();
    assert_eq!(
        last.photos
            .iter()
            .map(|photo| &photo.id)
            .collect::<std::collections::HashSet<_>>(),
        [legacy_social, history, standalone].into_iter().collect()
    );
    assert_eq!(social::list(&conn).unwrap(), [social]);
    assert_eq!(
        serde_json::to_value(&db::snapshot_with_hidden(&conn).unwrap().photos).unwrap(),
        photo_metadata
    );
    for (path, bytes) in files {
        assert_eq!(fs::read(path).unwrap(), bytes);
    }
    assert_eq!(fs::read(source).unwrap(), source_bytes);
}

#[test]
fn failed_delete_snapshot_rolls_back_entity_and_photo_visibility() {
    let (_dir, store, ids) = setup(2);
    let mut conn = store.connection.lock().unwrap();
    let profile = model_profiles::save(&mut conn, None, model(&ids[..1])).unwrap();
    // Corrupt an unrelated visible row after the hide, so building the snapshot fails.
    conn.execute_batch(
        "CREATE TRIGGER fail_delete_snapshot AFTER UPDATE OF hidden_after_album_delete ON photos
                        BEGIN UPDATE photos SET regions='invalid' WHERE id<>NEW.id; END;",
    )
    .unwrap();
    assert!(model_profiles::delete(&mut conn, &profile.id).is_err());
    assert_eq!(model_profiles::list(&conn).unwrap(), [profile]);
    let state = db::snapshot(&conn).unwrap();
    assert!(state.hidden_photo_ids.is_empty());
    assert_eq!(state.photos.len(), ids.len());
}

#[test]
fn editorial_crud_preserves_order_identity_originals_and_other_references() {
    let (dir, store, ids) = setup(3);
    let mut conn = store.connection.lock().unwrap();
    let mut input = model(&[ids[2].clone(), ids[0].clone(), ids[2].clone()]);
    input.tags.push("自然".into());
    let saved = model_profiles::save(&mut conn, None, input).unwrap();
    assert_eq!(saved.input.photo_ids, [ids[2].clone(), ids[0].clone()]);
    assert_eq!(saved.input.tags, ["自然", "人像"]);
    let other = model_profiles::save(&mut conn, None, model(&ids)).unwrap();
    let mut social_input = draft(&[ids[1].clone(), ids[0].clone(), ids[1].clone()]);
    let social = social::save(&mut conn, None, social_input.clone()).unwrap();
    assert_eq!(social.input.photo_ids, [ids[1].clone(), ids[0].clone()]);
    let mut edited = saved.input.clone();
    edited.name = "  新名字  ".into();
    edited.weight_kg = Some(57.75);
    edited.photo_ids.reverse();
    edited.cover_photo_id = Some(ids[0].clone());
    let updated = model_profiles::save(&mut conn, Some(&saved.id), edited).unwrap();
    assert_eq!(updated.id, saved.id);
    assert_eq!(updated.created_at, saved.created_at);
    assert_eq!(updated.input.name, "新名字");
    assert_eq!(updated.input.photo_ids, [ids[0].clone(), ids[2].clone()]);
    social_input.platform = SocialPlatform::InstagramGrid;
    social_input.photo_ids = ids.iter().rev().cloned().collect();
    let updated_social = social::save(&mut conn, Some(&social.id), social_input).unwrap();
    assert_eq!(updated_social.created_at, social.created_at);
    assert_eq!(updated_social.id, social.id);
    photos::update(&mut conn, &ids[0], json!({"title":"引用不变"})).unwrap();
    drop(conn);
    drop(store);
    let reopened = Store::open(dir.path().join("managed")).unwrap();
    let mut conn = reopened.connection.lock().unwrap();
    assert!(model_profiles::list(&conn).unwrap().contains(&updated));
    assert_eq!(social::list(&conn).unwrap(), [updated_social.clone()]);
    let encoded = serde_json::to_value(&updated).unwrap();
    assert_eq!(encoded["heightCm"], 173.5);
    assert_eq!(encoded["weightKg"], 57.75);
    assert_eq!(encoded["coverPhotoId"], ids[0]);
    assert!(encoded.get("input").is_none());
    model_profiles::delete(&mut conn, &saved.id).unwrap();
    assert_eq!(model_profiles::list(&conn).unwrap(), [other]);
    assert_eq!(social::list(&conn).unwrap(), [updated_social]);
    social::delete(&conn, &social.id).unwrap();
    assert!(social::list(&conn).unwrap().is_empty());
    assert_eq!(
        conn.query_row::<i64, _, _>("SELECT count(*) FROM social_photos", [], |r| r.get(0))
            .unwrap(),
        0
    );
    assert_eq!(db::snapshot(&conn).unwrap().photos.len(), 3);
    assert!(db::snapshot(&conn)
        .unwrap()
        .photos
        .iter()
        .all(|p| p.original_available));
    assert!(model_profiles::delete(&mut conn, &saved.id)
        .unwrap_err()
        .contains("不存在"));
    assert!(social::delete(&conn, &social.id)
        .unwrap_err()
        .contains("不存在"));
}

#[test]
fn editorial_validation_rejects_invalid_inputs_and_unknown_updates() {
    let (_dir, store, ids) = setup(2);
    let mut conn = store.connection.lock().unwrap();
    let input = model(&ids);
    let mut cases = Vec::new();
    for name in [" ".to_string(), "中".repeat(201)] {
        let mut bad = input.clone();
        bad.name = name;
        cases.push(bad);
    }
    for birthday in ["2025-02-29", "2000-2-01", "invalid", "0000-01-01"] {
        let mut bad = input.clone();
        bad.birthday = birthday.into();
        cases.push(bad);
    }
    let mut future = input.clone();
    future.birthday = (chrono::Local::now().date_naive() + chrono::Days::new(1))
        .format("%Y-%m-%d")
        .to_string();
    cases.push(future);
    for value in [0.0, -1.0, 301.0, f64::NAN, f64::INFINITY] {
        for field in 0..4 {
            let mut bad = input.clone();
            match field {
                0 => bad.height_cm = Some(value),
                1 => bad.bust_cm = Some(value),
                2 => bad.waist_cm = Some(value),
                _ => bad.hips_cm = Some(value),
            }
            cases.push(bad);
        }
    }
    let mut missing = input.clone();
    missing.photo_ids.push("absent".into());
    cases.push(missing);
    let mut cover = input.clone();
    cover.photo_ids = vec![ids[0].clone()];
    cover.cover_photo_id = Some(ids[1].clone());
    cases.push(cover);
    let mut tags = input.clone();
    tags.tags = vec!["x".repeat(81)];
    cases.push(tags);
    let mut gender = input.clone();
    gender.gender = "x".repeat(41);
    cases.push(gender);
    let mut contact = input.clone();
    contact.contact = "x".repeat(501);
    cases.push(contact);
    let mut city = input.clone();
    city.city = "x".repeat(201);
    cases.push(city);
    let mut notes = input.clone();
    notes.notes = "x".repeat(20001);
    cases.push(notes);
    for bad in cases {
        assert!(model_profiles::save(&mut conn, None, bad).is_err());
    }
    for value in [0.0, -1.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
        let mut bad = input.clone();
        bad.weight_kg = Some(value);
        assert!(model_profiles::save(&mut conn, None, bad)
            .unwrap_err()
            .contains("体重"));
    }
    assert!(model_profiles::list(&conn).unwrap().is_empty());
    assert!(
        model_profiles::save(&mut conn, Some("absent"), input.clone())
            .unwrap_err()
            .contains("不存在")
    );
    assert!(social::save(&mut conn, Some("absent"), draft(&ids))
        .unwrap_err()
        .contains("不存在"));
    let mut no_body = input;
    no_body.birthday.clear();
    no_body.gender.clear();
    no_body.height_cm = None;
    no_body.weight_kg = None;
    no_body.bust_cm = None;
    no_body.waist_cm = None;
    no_body.hips_cm = None;
    let mut with_weight = no_body.clone();
    with_weight.weight_kg = Some(301.25);
    let saved = model_profiles::save(&mut conn, None, with_weight).unwrap();
    assert_eq!(model_profiles::list(&conn).unwrap(), [saved.clone()]);
    let cleared = model_profiles::save(&mut conn, Some(&saved.id), no_body).unwrap();
    assert_eq!(cleared.input.weight_kg, None);
    assert_eq!(model_profiles::list(&conn).unwrap(), [cleared]);
    let mut unknown = serde_json::to_value(draft(&ids)).unwrap();
    unknown["platform"] = json!("other");
    assert!(serde_json::from_value::<SocialInput>(unknown).is_err());
    for (field, value) in [
        ("name", " ".into()),
        ("displayName", "x".repeat(201)),
        ("title", "x".repeat(501)),
        ("body", "x".repeat(50001)),
    ] {
        let mut bad = serde_json::to_value(draft(&ids)).unwrap();
        bad[field] = json!(value);
        assert!(social::save(&mut conn, None, serde_json::from_value(bad).unwrap()).is_err());
    }
    let mut missing = draft(&ids);
    missing.photo_ids.push("absent".into());
    assert!(social::save(&mut conn, None, missing).is_err());
}

#[test]
fn editorial_save_rolls_back_after_late_reference_write_failure() {
    let (_dir, store, ids) = setup(2);
    let mut conn = store.connection.lock().unwrap();
    let profile = model_profiles::save(&mut conn, None, model(&ids[..1])).unwrap();
    let draft = social::save(&mut conn, None, draft(&ids[..1])).unwrap();
    conn.execute_batch("CREATE TRIGGER reject_model_ref BEFORE INSERT ON model_photos WHEN NEW.position=1 BEGIN SELECT RAISE(ABORT,'test failure'); END;
        CREATE TRIGGER reject_social_ref BEFORE INSERT ON social_photos WHEN NEW.position=1 BEGIN SELECT RAISE(ABORT,'test failure'); END;").unwrap();
    let mut updated = model(&ids);
    updated.name = "不应保存".into();
    assert!(model_profiles::save(&mut conn, Some(&profile.id), updated.clone()).is_err());
    assert!(model_profiles::save(&mut conn, None, updated).is_err());
    let mut updated = draft.input.clone();
    updated.photo_ids = ids.clone();
    updated.body = "不应保存".into();
    assert!(social::save(&mut conn, Some(&draft.id), updated.clone()).is_err());
    assert!(social::save(&mut conn, None, updated).is_err());
    assert_eq!(model_profiles::list(&conn).unwrap(), [profile]);
    assert_eq!(social::list(&conn).unwrap(), [draft]);
    assert!(conn
        .execute(
            "INSERT INTO model_photos VALUES ('missing','missing',0)",
            []
        )
        .is_err());
}

#[test]
fn editorial_simulation_limits_allow_empty_drafts_and_preserve_on_platform_change_error() {
    let (_dir, store, ids) = setup(61);
    let mut conn = store.connection.lock().unwrap();
    for (platform, limit) in [
        (SocialPlatform::Moments, 9),
        (SocialPlatform::Xiaohongshu, 18),
        (SocialPlatform::Instagram, 20),
        (SocialPlatform::InstagramGrid, 60),
    ] {
        let mut input = draft(&[]);
        input.platform = platform;
        let empty = social::save(&mut conn, None, input.clone()).unwrap();
        input.photo_ids = ids[..limit].to_vec();
        let full = social::save(&mut conn, Some(&empty.id), input.clone()).unwrap();
        input.photo_ids.push(ids[limit].clone());
        assert!(social::save(&mut conn, Some(&empty.id), input).is_err());
        assert!(social::list(&conn).unwrap().contains(&full));
        if limit > 9 {
            let mut changed = full.input.clone();
            changed.platform = SocialPlatform::Moments;
            assert!(social::save(&mut conn, Some(&full.id), changed).is_err());
            assert!(social::list(&conn).unwrap().contains(&full));
        }
    }
}

// Rebuild a test backup with a checksum-valid database mutation to exercise semantic validation.
fn mutate_backup(dir: &Path, source: &Path, name: &str, sql: &str) -> PathBuf {
    let mut archive = ZipArchive::new(fs::File::open(source).unwrap()).unwrap();
    let mut entries = Vec::new();
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).unwrap();
        let mut bytes = Vec::new();
        entry.read_to_end(&mut bytes).unwrap();
        entries.push((entry.name().to_string(), bytes));
    }
    let database = dir.join(format!("{name}.sqlite"));
    fs::write(
        &database,
        &entries
            .iter()
            .find(|(n, _)| n == "library.sqlite")
            .unwrap()
            .1,
    )
    .unwrap();
    let conn = rusqlite::Connection::open(&database).unwrap();
    conn.execute_batch("PRAGMA foreign_keys=OFF;").unwrap();
    conn.execute_batch(sql).unwrap();
    drop(conn);
    let bytes = fs::read(database).unwrap();
    let digest = format!("{:x}", Sha256::digest(&bytes));
    let mut manifest: serde_json::Value = serde_json::from_slice(
        &entries
            .iter()
            .find(|(n, _)| n == "manifest.json")
            .unwrap()
            .1,
    )
    .unwrap();
    for file in manifest["files"].as_array_mut().unwrap() {
        if file["path"] == "library.sqlite" {
            file["size"] = json!(bytes.len());
            file["sha256"] = json!(digest);
        }
    }
    let path = dir.join(format!("{name}.zip"));
    let mut output = ZipWriter::new(fs::File::create(&path).unwrap());
    for (name, data) in entries {
        output
            .start_file(&name, SimpleFileOptions::default())
            .unwrap();
        let data = match name.as_str() {
            "library.sqlite" => bytes.clone(),
            "manifest.json" => serde_json::to_vec(&manifest).unwrap(),
            _ => data,
        };
        output.write_all(&data).unwrap();
    }
    output.finish().unwrap();
    path
}

#[test]
fn editorial_backup_restore_keeps_existing_documents_and_preserves_new_document_order() {
    let (dir, store, ids) = setup(3);
    let profile = model_profiles::save(
        &mut store.connection.lock().unwrap(),
        None,
        model(&[ids[2].clone(), ids[0].clone()]),
    )
    .unwrap();
    let draft = social::save(&mut store.connection.lock().unwrap(), None, draft(&ids)).unwrap();
    let path = dir.path().join("backup.zip");
    backup::create(&store, &path).unwrap();
    let target = Store::open(dir.path().join("target")).unwrap();
    backup::restore(&target, &path).unwrap();
    let (updated_profile, updated_draft) = {
        let mut conn = target.connection.lock().unwrap();
        assert_eq!(model_profiles::list(&conn).unwrap(), [profile.clone()]);
        assert_eq!(social::list(&conn).unwrap(), [draft.clone()]);
        let mut changed = profile.input.clone();
        changed.name = "当前模特".into();
        changed.photo_ids.reverse();
        let updated_profile = model_profiles::save(&mut conn, Some(&profile.id), changed).unwrap();
        let mut changed = draft.input.clone();
        changed.photo_ids.reverse();
        let updated_draft = social::save(&mut conn, Some(&draft.id), changed).unwrap();
        (updated_profile, updated_draft)
    };
    assert_eq!(backup::restore(&target, &path).unwrap().photo_count, 0);
    assert_eq!(
        model_profiles::list(&target.connection.lock().unwrap()).unwrap(),
        [updated_profile]
    );
    assert_eq!(
        social::list(&target.connection.lock().unwrap()).unwrap(),
        [updated_draft]
    );
}

#[test]
fn editorial_old_backup_initializes_empty_tables_before_restore_validation() {
    let (dir, store, _ids) = setup(1);
    let path = dir.path().join("backup.zip");
    backup::create(&store, &path).unwrap();
    let legacy = mutate_backup(
        dir.path(),
        &path,
        "legacy",
        "DROP TABLE model_photos; DROP TABLE model_profiles;
         DROP TABLE social_photos; DROP TABLE social_drafts;
         ALTER TABLE photos DROP COLUMN hidden_after_album_delete;
         ALTER TABLE photos DROP COLUMN location_region_id;
         PRAGMA user_version=2;",
    );
    let target = Store::open(dir.path().join("target")).unwrap();
    let state = backup::restore(&target, &legacy).unwrap().snapshot;
    assert_eq!(state.photos.len(), 1);
    assert!(state.photos[0].location_region_id.is_empty());
    assert!(state.hidden_photo_ids.is_empty());
    let mut conn = target.connection.lock().unwrap();
    assert!(model_profiles::list(&conn).unwrap().is_empty());
    assert!(social::list(&conn).unwrap().is_empty());
    model_profiles::save(&mut conn, None, model(&[])).unwrap();
    social::save(&mut conn, None, draft(&[])).unwrap();
}

#[test]
fn editorial_restore_rejects_invalid_content_references_and_order_without_changing_current_library()
{
    let (dir, store, ids) = setup(2);
    let profile = model_profiles::save(
        &mut store.connection.lock().unwrap(),
        None,
        model(&ids[..1]),
    )
    .unwrap();
    let draft = social::save(&mut store.connection.lock().unwrap(), None, draft(&ids)).unwrap();
    let path = dir.path().join("backup.zip");
    backup::create(&store, &path).unwrap();
    let bad_cover = format!("UPDATE model_profiles SET cover_photo_id='{}'", ids[1]);
    for (index, sql) in [
        "DROP TABLE model_photos",
        "DROP TABLE social_photos",
        "UPDATE model_profiles SET birthday='2025-02-29'",
        "UPDATE model_profiles SET tags='not-json'",
        "UPDATE model_profiles SET tag_options='not-json'",
        "UPDATE model_profiles SET tag_options='[]'",
        "UPDATE model_profiles SET tag_options='[\"\"]'",
        "UPDATE model_profiles SET height_cm=-1",
        "UPDATE model_profiles SET weight_kg=-1",
        "UPDATE model_profiles SET weight_kg='not-a-number'",
        "UPDATE model_profiles SET name=''",
        "UPDATE model_profiles SET created_at='invalid'",
        bad_cover.as_str(),
        "UPDATE model_photos SET photo_id='missing'",
        "UPDATE model_photos SET position=5",
        "UPDATE social_photos SET photo_id='missing' WHERE position=0",
        "UPDATE social_photos SET position=5 WHERE position=1",
        "UPDATE social_drafts SET body=replace(hex(zeroblob(25001)),'0','x')",
        "PRAGMA ignore_check_constraints=ON; UPDATE social_drafts SET platform='other'",
    ]
    .into_iter()
    .enumerate()
    {
        let bad = mutate_backup(dir.path(), &path, &format!("invalid-{index}"), sql);
        assert!(backup::restore(&store, &bad).is_err(), "{sql}");
        assert_eq!(
            model_profiles::list(&store.connection.lock().unwrap()).unwrap(),
            [profile.clone()]
        );
        assert_eq!(
            social::list(&store.connection.lock().unwrap()).unwrap(),
            [draft.clone()]
        );
    }
}

#[test]
fn editorial_model_weight_migrates_existing_library_on_open() {
    let (dir, store, ids) = setup(3);
    let mut input = model(&[ids[2].clone(), ids[0].clone()]);
    input.cover_photo_id = Some(ids[0].clone());
    input.weight_kg = None;
    let saved = {
        let mut conn = store.connection.lock().unwrap();
        let saved = model_profiles::save(&mut conn, None, input).unwrap();
        conn.execute("ALTER TABLE model_profiles DROP COLUMN weight_kg", [])
            .unwrap();
        saved
    };
    drop(store);

    let root = dir.path().join("managed");
    let reopened = Store::open(root.clone()).unwrap();
    let updated = {
        let mut conn = reopened.connection.lock().unwrap();
        assert_eq!(model_profiles::list(&conn).unwrap(), [saved.clone()]);
        let mut input = saved.input;
        input.weight_kg = Some(57.75);
        model_profiles::save(&mut conn, Some(&saved.id), input).unwrap()
    };
    drop(reopened);

    let reopened = Store::open(root).unwrap();
    let conn = reopened.connection.lock().unwrap();
    assert_eq!(model_profiles::list(&conn).unwrap(), [updated]);
}

#[test]
fn editorial_model_tag_catalog_migrates_legacy_and_persists_empty_or_unselected_options() {
    let (dir, store, ids) = setup(1);
    let mut input = model(&ids);
    input.gender = "其他".into();
    let saved = model_profiles::save(&mut store.connection.lock().unwrap(), None, input).unwrap();
    // Simulate the real pre-catalog schema, preserving records and photo references.
    store
        .connection
        .lock()
        .unwrap()
        .execute("ALTER TABLE model_profiles DROP COLUMN tag_options", [])
        .unwrap();
    drop(store);
    let store = Store::open(dir.path().join("managed")).unwrap();
    let mut conn = store.connection.lock().unwrap();
    model_profiles::init(&conn).unwrap(); // Repeated initialization is harmless.
    let legacy = model_profiles::list(&conn).unwrap().remove(0);
    assert_eq!(legacy.input.tag_options, None);
    assert_eq!(legacy.input.tags, saved.input.tags);
    assert_eq!(legacy.input.photo_ids, ids);
    assert_eq!(legacy.input.gender, "其他");
    assert_eq!(legacy.input.height_cm, saved.input.height_cm);
    model_profiles::validate_all(&conn).unwrap();
    let mut missing = serde_json::to_value(&legacy.input).unwrap();
    missing.as_object_mut().unwrap().remove("tagOptions");
    assert_eq!(
        serde_json::from_value::<ModelInput>(missing)
            .unwrap()
            .tag_options,
        None
    );
    let mut edited = legacy.input.clone();
    edited.tags = vec![" 自然 ".into(), "自然".into()];
    edited.tag_options = Some(vec![" 自然 ".into(), "自然".into(), "未选标签".into()]);
    let normalized = model_profiles::save(&mut conn, Some(&saved.id), edited).unwrap();
    assert_eq!(normalized.input.tags, ["自然"]);
    assert_eq!(
        normalized.input.tag_options.as_ref().unwrap(),
        &["自然", "未选标签"]
    );
    assert_eq!(model_profiles::list(&conn).unwrap(), [normalized.clone()]);
    let mut empty = normalized.input.clone();
    empty.tags.clear();
    empty.tag_options = Some(vec![]);
    let empty = model_profiles::save(&mut conn, Some(&saved.id), empty).unwrap();
    drop(conn);
    drop(store);
    let reopened = Store::open(dir.path().join("managed")).unwrap();
    let conn = reopened.connection.lock().unwrap();
    assert_eq!(model_profiles::list(&conn).unwrap(), [empty]);
    model_profiles::validate_all(&conn).unwrap();
}

#[test]
fn editorial_model_tag_catalog_checks_limits_text_and_selected_membership() {
    let (_dir, store, _) = setup(0);
    let mut conn = store.connection.lock().unwrap();
    let mut input = model(&[]);
    input.tags = (0..50).map(|i| format!("标签{i}")).collect();
    input.tag_options = Some((0..100).map(|i| format!("标签{i}")).collect());
    let saved = model_profiles::save(&mut conn, None, input.clone()).unwrap();
    for (options, expected) in [
        ((0..101).map(|i| format!("标签{i}")).collect(), "最多 100"),
        (vec![" ".into()], "不能为空"),
        (vec!["x".repeat(81)], "80 个字符"),
        (vec!["nul\0tag".into()], "空字符"),
        (vec![], "须来自"),
    ] {
        let mut bad = input.clone();
        bad.tag_options = Some(options);
        assert!(model_profiles::save(&mut conn, Some(&saved.id), bad)
            .unwrap_err()
            .contains(expected));
    }
    input.tags.push("标签50".into());
    assert!(model_profiles::save(&mut conn, Some(&saved.id), input)
        .unwrap_err()
        .contains("最多 50"));
    assert_eq!(model_profiles::list(&conn).unwrap(), [saved]);
}

#[test]
fn editorial_backup_restore_migrates_legacy_tag_catalog_and_preserves_explicit_empty() {
    let (dir, store, _) = setup(0);
    let profile =
        model_profiles::save(&mut store.connection.lock().unwrap(), None, model(&[])).unwrap();
    let mut empty = model(&[]);
    empty.tags.clear();
    empty.tag_options = Some(vec![]);
    let empty = model_profiles::save(&mut store.connection.lock().unwrap(), None, empty).unwrap();
    let path = dir.path().join("catalog.zip");
    backup::create(&store, &path).unwrap();
    let target = Store::open(dir.path().join("target")).unwrap();
    backup::restore(&target, &path).unwrap();
    let profiles = model_profiles::list(&target.connection.lock().unwrap()).unwrap();
    assert!(profiles.contains(&profile));
    assert!(profiles.contains(&empty));
    let legacy = mutate_backup(
        dir.path(),
        &path,
        "pre-catalog",
        "ALTER TABLE model_profiles DROP COLUMN tag_options",
    );
    let target = Store::open(dir.path().join("legacy-target")).unwrap();
    backup::restore(&target, &legacy).unwrap();
    let profiles = model_profiles::list(&target.connection.lock().unwrap()).unwrap();
    assert!(profiles
        .iter()
        .all(|profile| profile.input.tag_options.is_none()));
    assert_eq!(
        profiles
            .iter()
            .find(|p| p.id == profile.id)
            .unwrap()
            .input
            .tags,
        profile.input.tags
    );
    assert!(profiles
        .iter()
        .find(|p| p.id == empty.id)
        .unwrap()
        .input
        .tags
        .is_empty());
}

#[test]
fn first_version_backup_restores_ai_analysis_without_selecting_an_old_provider() {
    let (dir, store, ids) = setup(1);
    let path = dir.path().join("backup.zip");
    backup::create(&store, &path).unwrap();
    let legacy = mutate_backup(
        dir.path(),
        &path,
        "first-version",
        "DROP TABLE ai_connection;
         CREATE TABLE ai_settings(provider TEXT PRIMARY KEY,model TEXT NOT NULL,vision INTEGER NOT NULL);
         INSERT INTO ai_settings VALUES('openai','old-openai-model',1),('anthropic','old-anthropic-model',0);
         INSERT INTO photo_analyses SELECT id,'openai','old-openai-model','旧照片分析',imported_at FROM photos;",
    );
    let target = Store::open(dir.path().join("target")).unwrap();
    assert_eq!(backup::restore(&target, &legacy).unwrap().photo_count, 1);
    let conn = target.connection.lock().unwrap();
    assert!(!conn
        .prepare("SELECT 1 FROM ai_connection")
        .unwrap()
        .exists([])
        .unwrap());
    let analysis: String = conn
        .query_row(
            "SELECT text FROM photo_analyses WHERE photo_id=?1",
            [&ids[0]],
            |row| row.get(0),
        )
        .unwrap();
    assert_eq!(analysis, "旧照片分析");
}
