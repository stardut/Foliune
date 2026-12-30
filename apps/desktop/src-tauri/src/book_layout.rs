use crate::books::{BookChapter, BookItem, BookPage, VersionInput};
use crate::locale::{display_format, tr};
use rusqlite::Connection;
use std::collections::{HashMap, HashSet};

pub fn template(value: &str) -> Result<(), String> {
    match value {
        "draft" | "white" | "full" | "pair" | "gallery" | "editorial" | "cinema" | "hiyori"
        | "studio" | "diary" | "bleed" => Ok(()),
        _ => Err(tr("未知画册模板", "Unknown photo book template").into()),
    }
}

pub fn generate(
    chapters: Vec<BookChapter>,
    style: &str,
    width: u32,
    height: u32,
) -> Result<VersionInput, String> {
    if !matches!(style, "draft" | "white" | "full" | "pair") {
        return Err(tr(
            "此模板需在画册版面中生成",
            "Generate this template in the photo book layout editor",
        )
        .into());
    }
    let mut pages = Vec::new();
    for chapter in chapters.iter().filter(|_| style != "draft") {
        let count = if style == "pair" { 2 } else { 1 };
        for chunk in chapter.photo_ids.chunks(count) {
            let items = chunk
                .iter()
                .enumerate()
                .map(|(index, id)| {
                    let (x, y, width, height) = match style {
                        "full" => (0.0, 0.0, 100.0, 100.0),
                        "pair" if chunk.len() == 2 => (5.0 + index as f64 * 48.0, 10.0, 42.0, 75.0),
                        _ => (10.0, 8.0, 80.0, 77.0),
                    };
                    BookItem {
                        photo_id: id.clone(),
                        x,
                        y,
                        width,
                        height,
                        zoom: None,
                        crop_x: 50.0,
                        crop_y: 50.0,
                        fit: if style == "full" { "cover" } else { "contain" }.into(),
                    }
                })
                .collect();
            pages.push(BookPage {
                role: None,
                motif: None,
                id: uuid::Uuid::new_v4().to_string(),
                chapter_id: chapter.id.clone(),
                title: if pages
                    .iter()
                    .all(|page: &BookPage| page.chapter_id != chapter.id)
                {
                    chapter.title.clone()
                } else {
                    String::new()
                },
                caption: String::new(),
                caption_style: None,
                title_style: None,
                text_boxes: Vec::new(),
                items,
            });
        }
    }
    Ok(VersionInput {
        binding: None,
        _legacy_reflow_undo_id: None,
        label: automatic_label(crate::locale::current()).into(),
        template: style.into(),
        page_width: width,
        page_height: height,
        pool: chapters.clone(),
        chapters: if style == "draft" {
            Vec::new()
        } else {
            chapters
        },
        pages,
    })
}

const AUTOMATIC_LABEL_ZH: &str = "自动排版";
const AUTOMATIC_LABEL_EN: &str = "Automatic Layout";

pub(crate) fn automatic_label(locale: crate::locale::Locale) -> &'static str {
    locale.text(AUTOMATIC_LABEL_ZH, AUTOMATIC_LABEL_EN)
}

pub(crate) fn has_automatic_label(label: &str) -> bool {
    matches!(label, AUTOMATIC_LABEL_ZH | AUTOMATIC_LABEL_EN)
}

pub fn validate(conn: &Connection, input: &VersionInput) -> Result<(), String> {
    validate_snapshot(conn, input, true)
}

pub(crate) fn validate_snapshot(
    conn: &Connection,
    input: &VersionInput,
    require_visible_photos: bool,
) -> Result<(), String> {
    template(&input.template)?;
    if let Some(binding) = &input.binding {
        let enums = [
            (&binding.kind, &["linen", "paper", "soft", "sewn"][..]),
            (
                &binding.material,
                &["linen", "coarse", "matte", "satin", "gloss", "natural"][..],
            ),
            (&binding.finish, &["ink", "gold", "silver", "blind"][..]),
            (
                &binding.style,
                &["original", "inset", "full", "band", "minimal", "offset"][..],
            ),
            (
                &binding.paper,
                &["natural", "cotton", "matte", "gloss", "plain"][..],
            ),
            (&binding.folio, &["preset", "off", "all", "right"][..]),
            (&binding.position, &["outer", "center", "inner", "top"][..]),
            (
                &binding.format,
                &["plain", "double", "triple", "dash", "bracket"][..],
            ),
        ];
        let colors = [
            &binding.color,
            &binding.thread,
            &binding.paper_color,
            &binding.folio_color,
        ];
        if enums
            .iter()
            .any(|(value, allowed)| !allowed.contains(&value.as_str()))
            || colors.iter().any(|value| {
                value.len() != 7
                    || !value.starts_with('#')
                    || !value[1..].bytes().all(|byte| byte.is_ascii_hexdigit())
            })
            || !binding.grain.is_finite()
            || !(0.0..=100.0).contains(&binding.grain)
            || !binding.folio_size.is_finite()
            || !(1.0..=4.0).contains(&binding.folio_size)
            || binding.spine.chars().count() > 5000
            || binding.spine.contains('\0')
        {
            return Err(tr("无效装帧设置", "Invalid book binding settings").into());
        }
    }
    if !(400..=4000).contains(&input.page_width) || !(400..=4000).contains(&input.page_height) {
        return Err(tr(
            "画册页宽高需在 400–4000 之间",
            "Page width and height must be between 400 and 4,000",
        )
        .into());
    }
    if input.label.trim().is_empty() || input.label.chars().count() > 200 {
        return Err(tr(
            "画册内部名称应为 1–200 个字符",
            "The photo book layout name must be 1–200 characters",
        )
        .into());
    }
    validate_chapters(conn, &input.pool, require_visible_photos)?;
    let selected = validate_chapters(conn, &input.chapters, require_visible_photos)?;
    let chapters: HashSet<_> = input.chapters.iter().map(|chapter| &chapter.id).collect();
    let mut page_ids = HashSet::new();
    let mut used = HashSet::new();
    for page in &input.pages {
        if page.id.is_empty()
            || !page_ids.insert(&page.id)
            || (page.role.is_none() && !chapters.contains(&page.chapter_id))
        {
            return Err(tr("页面或章节标识无效", "Invalid page or chapter ID").into());
        }
        if page.items.len() > 2 {
            return Err(tr(
                "每页最多 2 张照片",
                "Each page can contain at most two photos",
            )
            .into());
        }
        if page.title.chars().count() > 5000 || page.caption.chars().count() > 5000 {
            return Err(tr("页面文字过长", "The page text is too long").into());
        }
        for style in [&page.caption_style, &page.title_style]
            .into_iter()
            .flatten()
        {
            validate_text_style(style)?;
        }
        let mut text_ids = HashSet::new();
        for text_box in &page.text_boxes {
            if text_box.id.is_empty()
                || matches!(text_box.id.as_str(), "title" | "caption")
                || !text_ids.insert(&text_box.id)
            {
                return Err(tr("文字框标识无效或重复", "Invalid or duplicate text box ID").into());
            }
            if text_box.text.chars().count() > 5000 {
                return Err(tr("页面文字过长", "The page text is too long").into());
            }
            if !text_box.x.is_finite()
                || !text_box.y.is_finite()
                || !text_box.width.is_finite()
                || !(0.0..=100.0).contains(&text_box.x)
                || !(0.0..=100.0).contains(&text_box.y)
                || text_box.width <= 0.0
                || text_box.x + text_box.width > 100.00001
                || text_box.style.x.is_some()
                || text_box.style.y.is_some()
                || text_box.style.width.is_some()
            {
                return Err(
                    tr("无效文字框位置或宽度", "Invalid text box position or width").into(),
                );
            }
            validate_text_style(&text_box.style)?;
        }
        for item in &page.items {
            let valid_reference = if page.role.is_some() {
                validate_photo(conn, &item.photo_id, require_visible_photos)?;
                true
            } else {
                selected.get(&item.photo_id) == Some(&&page.chapter_id)
                    && used.insert(&item.photo_id)
            };
            if !valid_reference {
                return Err(tr(
                    "页面选片与章节不一致或照片重复",
                    "The page photos do not match the chapter or include duplicates",
                )
                .into());
            }
            let numbers = [
                item.x,
                item.y,
                item.width,
                item.height,
                item.crop_x,
                item.crop_y,
            ];
            if numbers.iter().any(|n| !n.is_finite())
                || item
                    .zoom
                    .is_some_and(|zoom| !zoom.is_finite() || !(1.0..=3.0).contains(&zoom))
                || item.x < 0.0
                || item.y < 0.0
                || item.width <= 0.0
                || item.height <= 0.0
                || item.x + item.width > 100.00001
                || item.y + item.height > 100.00001
                || !(0.0..=100.0).contains(&item.crop_x)
                || !(0.0..=100.0).contains(&item.crop_y)
            {
                return Err(tr(
                    "照片位置、尺寸或裁切超出页面范围",
                    "Photo placement, size, or crop exceeds the page bounds",
                )
                .into());
            }
            if item.fit != "cover" && item.fit != "contain" {
                return Err(tr("无效照片适配方式", "Invalid photo fit").into());
            }
        }
    }
    if used.len() != selected.len() {
        return Err(tr(
            "布局没有包含全部选片",
            "The layout is missing selected photos",
        )
        .into());
    }
    let expected: Vec<&str> = input
        .chapters
        .iter()
        .flat_map(|chapter| chapter.photo_ids.iter().map(String::as_str))
        .collect();
    let actual: Vec<&str> = input
        .pages
        .iter()
        .filter(|page| page.role.is_none())
        .flat_map(|page| page.items.iter().map(|item| item.photo_id.as_str()))
        .collect();
    if expected != actual {
        return Err(tr(
            "页面顺序必须与章节选片顺序一致",
            "Page order must match the chapter photo order",
        )
        .into());
    }
    Ok(())
}

fn validate_chapters<'a>(
    conn: &Connection,
    chapters: &'a [BookChapter],
    require_visible_photos: bool,
) -> Result<HashMap<&'a String, &'a String>, String> {
    let mut chapter_ids = HashSet::new();
    let mut selected = HashMap::new();
    for chapter in chapters {
        if chapter.id.is_empty() || !chapter_ids.insert(&chapter.id) {
            return Err(tr("章节标识缺失或重复", "Missing or duplicate chapter ID").into());
        }
        if chapter.title.chars().count() > 200 {
            return Err(tr(
                "章节标题不能超过 200 个字符",
                "Chapter titles can be up to 200 characters",
            )
            .into());
        }
        if [chapter.x, chapter.y]
            .into_iter()
            .flatten()
            .any(|value| !value.is_finite() || value < 0.0)
        {
            return Err(tr(
                "分组位置必须是有限的非负坐标",
                "Group positions must be finite non-negative coordinates",
            )
            .into());
        }
        for id in &chapter.photo_ids {
            if selected.insert(id, &chapter.id).is_some() {
                return Err(tr(
                    "同一照片不能重复选入画册",
                    "A photo can only be added once to the photo book",
                )
                .into());
            }
            validate_photo(conn, id, require_visible_photos)?;
        }
    }
    Ok(selected)
}

fn validate_photo(conn: &Connection, id: &str, require_visible: bool) -> Result<(), String> {
    let exists: bool = conn.query_row(
        "SELECT EXISTS(SELECT 1 FROM photos WHERE id=?1 AND (NOT ?2 OR hidden_after_album_delete=0))",
        rusqlite::params![id, require_visible], |row| row.get(0),
    ).map_err(|e| e.to_string())?;
    if !exists {
        return Err(display_format!(
            "选片不存在：{id}",
            "Selected photo not found: {id}"
        ));
    }
    Ok(())
}

fn validate_text_style(style: &crate::books::BookCaptionStyle) -> Result<(), String> {
    let position_valid = match (style.x, style.y) {
        (None, None) => true,
        (Some(x), Some(y)) => {
            x.is_finite()
                && y.is_finite()
                && (0.0..=100.0).contains(&x)
                && (0.0..=100.0).contains(&y)
        }
        _ => false,
    };
    let width_valid = match style.width {
        None => true,
        Some(width) => {
            width.is_finite() && width > 0.0 && style.x.is_some_and(|x| x + width <= 100.00001)
        }
    };
    if !style.size.is_finite()
        || !(1.0..=50.0).contains(&style.size)
        || !position_valid
        || !width_valid
        || !["left", "center", "right"].contains(&style.align.as_str())
        || style.color.len() != 7
        || !style.color.starts_with('#')
        || !style.color[1..]
            .bytes()
            .all(|byte| byte.is_ascii_hexdigit())
    {
        return Err(tr("无效页面文字样式", "Invalid page text style").into());
    }
    Ok(())
}
