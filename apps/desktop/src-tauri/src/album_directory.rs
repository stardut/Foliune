use crate::{
    db,
    locale::tr,
    models::{self, AlbumDirectoryEdit, AlbumFolder, Snapshot},
};
use rusqlite::{params, Connection, OptionalExtension};
use std::collections::{HashMap, HashSet};

pub(crate) fn init(conn: &Connection) -> Result<(), String> {
    let columns = conn
        .prepare("PRAGMA table_info(groups)")
        .map_err(|error| error.to_string())?
        .query_map([], |row| row.get::<_, String>(1))
        .map_err(|error| error.to_string())?
        .collect::<Result<HashSet<_>, _>>()
        .map_err(|error| error.to_string())?;
    let has_folders: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM sqlite_schema WHERE type='table' AND name='album_folders')",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    match (
        has_folders,
        columns.contains("folder_id"),
        columns.contains("favorite"),
    ) {
        (true, true, true) => return Ok(()),
        (false, false, false) => {}
        _ => {
            return Err(tr(
                "相簿目录数据结构不完整",
                "The album directory schema is incomplete",
            )
            .into())
        }
    }
    let tx = conn
        .unchecked_transaction()
        .map_err(|error| error.to_string())?;
    tx.execute_batch(
        "CREATE TABLE album_folders (
           id TEXT PRIMARY KEY,
           library TEXT NOT NULL CHECK(library IN ('collection','work')),
           parent_id TEXT REFERENCES album_folders(id),
           name TEXT NOT NULL,
           CHECK(parent_id IS NULL OR parent_id<>id)
         );
         CREATE INDEX album_folders_parent ON album_folders(parent_id);
         ALTER TABLE groups ADD COLUMN folder_id TEXT REFERENCES album_folders(id);
         ALTER TABLE groups ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0 CHECK(favorite IN (0,1));
         CREATE INDEX groups_folder ON groups(folder_id);",
    )
    .map_err(|error| error.to_string())?;
    tx.commit().map_err(|error| error.to_string())
}

pub(crate) fn read(conn: &Connection) -> Result<Vec<AlbumFolder>, String> {
    conn.prepare("SELECT id,library,parent_id,name FROM album_folders ORDER BY rowid")
        .map_err(|error| error.to_string())?
        .query_map([], |row| {
            Ok(AlbumFolder {
                id: row.get(0)?,
                library: row.get(1)?,
                parent_id: row.get(2)?,
                name: row.get(3)?,
            })
        })
        .map_err(|error| error.to_string())?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|error| error.to_string())
}

fn folder(conn: &Connection, id: &str) -> Result<(String, Option<String>), String> {
    conn.query_row(
        "SELECT library,parent_id FROM album_folders WHERE id=?1",
        [id],
        |row| Ok((row.get(0)?, row.get(1)?)),
    )
    .optional()
    .map_err(|error| error.to_string())?
    .ok_or_else(|| tr("相簿目录不存在", "Album folder not found").into())
}

pub(crate) fn ensure_library(
    conn: &Connection,
    folder_id: Option<&str>,
    library: &str,
) -> Result<(), String> {
    if let Some(id) = folder_id {
        if folder(conn, id)?.0 != library {
            return Err(tr(
                "目录和相簿必须属于同一图库",
                "Folders and albums must belong to the same library section",
            )
            .into());
        }
    }
    Ok(())
}

pub(crate) fn edit(conn: &mut Connection, edit: AlbumDirectoryEdit) -> Result<Snapshot, String> {
    db::write(conn, move |conn| {
        match edit {
            AlbumDirectoryEdit::Create {
                library,
                parent_id,
                name,
            } => {
                models::library(&library)?;
                let name = models::name(&name)?;
                ensure_library(conn, parent_id.as_deref(), &library)?;
                conn.execute(
                    "INSERT INTO album_folders(id,library,parent_id,name) VALUES(?1,?2,?3,?4)",
                    params![uuid::Uuid::new_v4().to_string(), library, parent_id, name],
                )
                .map_err(|error| error.to_string())?;
            }
            AlbumDirectoryEdit::Rename { id, name } => {
                let name = models::name(&name)?;
                folder(conn, &id)?;
                conn.execute(
                    "UPDATE album_folders SET name=?1 WHERE id=?2",
                    params![name, id],
                )
                .map_err(|error| error.to_string())?;
            }
            AlbumDirectoryEdit::Move { id, parent_id } => {
                let (library, _) = folder(conn, &id)?;
                ensure_library(conn, parent_id.as_deref(), &library)?;
                let mut ancestor = parent_id.clone();
                while let Some(parent) = ancestor {
                    if parent == id {
                        return Err(tr(
                            "不能将目录移入自身或子目录",
                            "A folder cannot be moved into itself or a descendant",
                        )
                        .into());
                    }
                    ancestor = folder(conn, &parent)?.1;
                }
                conn.execute(
                    "UPDATE album_folders SET parent_id=?1 WHERE id=?2",
                    params![parent_id, id],
                )
                .map_err(|error| error.to_string())?;
            }
            AlbumDirectoryEdit::Delete { id } => {
                let (_, parent_id) = folder(conn, &id)?;
                conn.execute(
                    "UPDATE groups SET folder_id=?1 WHERE folder_id=?2",
                    params![parent_id, id],
                )
                .map_err(|error| error.to_string())?;
                conn.execute(
                    "UPDATE album_folders SET parent_id=?1 WHERE parent_id=?2",
                    params![parent_id, id],
                )
                .map_err(|error| error.to_string())?;
                conn.execute("DELETE FROM album_folders WHERE id=?1", [id])
                    .map_err(|error| error.to_string())?;
            }
            AlbumDirectoryEdit::Albums { ids, folder_id } => {
                let ids: HashSet<_> = ids.into_iter().collect();
                if ids.is_empty() {
                    return Err(tr("请选择要移动的相簿", "Choose albums to move").into());
                }
                let mut library = None;
                for id in &ids {
                    let album_library = crate::groups::group_library(conn, id)?;
                    if library
                        .as_ref()
                        .is_some_and(|value| value != &album_library)
                    {
                        return Err(tr(
                            "一次只能移动同一图库的相簿",
                            "Move albums from one library section at a time",
                        )
                        .into());
                    }
                    library = Some(album_library);
                }
                ensure_library(conn, folder_id.as_deref(), library.as_deref().unwrap())?;
                for id in ids {
                    conn.execute(
                        "UPDATE groups SET folder_id=?1 WHERE id=?2",
                        params![folder_id, id],
                    )
                    .map_err(|error| error.to_string())?;
                }
            }
            AlbumDirectoryEdit::Favorite { id, favorite } => {
                crate::groups::group_library(conn, &id)?;
                conn.execute(
                    "UPDATE groups SET favorite=?1 WHERE id=?2",
                    params![favorite, id],
                )
                .map_err(|error| error.to_string())?;
            }
        }
        db::snapshot(conn)
    })
}

pub(crate) fn validate_archive(conn: &Connection) -> Result<(), String> {
    let folders = read(conn)?;
    let by_id: HashMap<_, _> = folders
        .iter()
        .map(|folder| (folder.id.as_str(), folder))
        .collect();
    let mut checked = HashSet::new();
    for folder in &folders {
        models::library(&folder.library)?;
        models::name(&folder.name)?;
        let mut path = HashSet::new();
        let mut current = folder;
        loop {
            if checked.contains(current.id.as_str()) {
                break;
            }
            if !path.insert(current.id.as_str()) {
                return Err(tr("相簿目录存在循环引用", "Album folders contain a cycle").into());
            }
            let Some(parent_id) = current.parent_id.as_deref() else {
                break;
            };
            let parent = by_id.get(parent_id).ok_or(tr(
                "相簿目录引用不存在的父目录",
                "An album folder references a missing parent",
            ))?;
            if parent.library != current.library {
                return Err(tr(
                    "相簿目录不能跨图库引用",
                    "Album folder references cannot cross library sections",
                )
                .into());
            }
            current = parent;
        }
        checked.extend(path);
    }
    let invalid: bool = conn
        .query_row(
            "SELECT EXISTS(
           SELECT 1 FROM groups g LEFT JOIN album_folders f ON f.id=g.folder_id
           WHERE (g.folder_id IS NOT NULL AND (f.id IS NULL OR f.library<>g.library))
             OR typeof(g.favorite)<>'integer' OR g.favorite NOT IN (0,1)
         )",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if invalid {
        return Err(tr(
            "相簿目录归属或常用状态无效",
            "An album folder reference or favorite state is invalid",
        )
        .into());
    }
    Ok(())
}

pub(crate) fn merge_archive(conn: &Connection) -> Result<(), String> {
    let conflict: bool = conn
        .query_row(
            "SELECT EXISTS(SELECT 1 FROM restore_archive.album_folders a
         JOIN main.album_folders f ON f.id=a.id WHERE f.library<>a.library)",
            [],
            |row| row.get(0),
        )
        .map_err(|error| error.to_string())?;
    if conflict {
        return Err(tr(
            "备份目录与当前图库的归属冲突",
            "A backup folder conflicts with the current library section",
        )
        .into());
    }
    conn.execute_batch(
        "INSERT INTO main.album_folders(id,library,parent_id,name)
         SELECT a.id,a.library,a.parent_id,a.name FROM restore_archive.album_folders a
         WHERE NOT EXISTS(SELECT 1 FROM main.album_folders f WHERE f.id=a.id);",
    )
    .map_err(|error| error.to_string())
}
