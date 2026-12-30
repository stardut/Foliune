use crate::locale::{current, display_format, tr, Locale};
use crate::{book_layout, books, db::Store};
use base64::{engine::general_purpose::STANDARD, Engine};
use rusqlite::Connection;
use std::{
    fs,
    io::{BufWriter, Write},
    path::Path,
};
use tauri::Manager;

pub fn escape(value: &str) -> String {
    value
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}

fn panorama_pair<'a>(
    left: &'a books::BookPage,
    right: &books::BookPage,
) -> Option<&'a books::BookPage> {
    (left.role.is_none()
        && right.role.is_none()
        && left.motif == Some(books::BookPageMotif::Panorama)
        && right.motif == Some(books::BookPageMotif::Continuation)
        && left.chapter_id == right.chapter_id
        && left.items.len() == 1
        && right.items.is_empty())
    .then_some(left)
}

fn text_style(style: &books::BookCaptionStyle) -> String {
    let family = match style.font {
        books::BookTextFont::Template => None,
        books::BookTextFont::Serif => {
            Some("'Songti SC','Foliune Cover CJK',Baskerville,Georgia,serif")
        }
        books::BookTextFont::Sans => {
            Some("-apple-system,BlinkMacSystemFont,'PingFang SC',sans-serif")
        }
        books::BookTextFont::Kai => Some("'Foliune Cover CJK',serif"),
        books::BookTextFont::Mincho => Some("'Hiragino Mincho ProN','Songti SC',serif"),
        books::BookTextFont::Rounded => {
            Some("'Hiragino Maru Gothic ProN','PingFang SC',sans-serif")
        }
        books::BookTextFont::Mono => Some("'SFMono-Regular',Menlo,Consolas,monospace"),
        books::BookTextFont::Bodoni => Some("'Bodoni 72',Didot,'Songti SC',serif"),
        books::BookTextFont::Heiti => Some("'Heiti SC',SimHei,sans-serif"),
    };
    let mut css = String::new();
    if let Some(family) = family {
        css.push_str(&format!("font-family:{family};"));
    }
    css.push_str(&format!(
        "font-size:{}cqw;text-align:{};color:{}",
        style.size, style.align, style.color
    ));
    if let (Some(x), Some(y)) = (style.x, style.y) {
        css.push_str(&format!(
            ";left:{x}%;top:{y}%;right:auto;bottom:auto;transform:none"
        ));
        match style.width {
            Some(width) => css.push_str(&format!(";width:{width}%;max-width:none")),
            None => css.push_str(&format!(
                ";width:max-content;max-width:min(86%,calc(100% - {x}%))"
            )),
        }
    }
    css
}

fn text_style_attribute(style: &Option<books::BookCaptionStyle>) -> String {
    match style {
        Some(style) => format!(" style=\"{}\"", text_style(style)),
        None => String::new(),
    }
}

pub fn document<W: Write>(
    conn: &Connection,
    book_id: &str,
    version_id: &str,
    locale: Locale,
    output: &mut W,
) -> Result<(), String> {
    let detail = books::get(conn, book_id)?;
    if detail.book.current_version_id != version_id {
        return Err(tr(
            "画册内容已更改，请重新打开后导出",
            "This photo book changed. Reopen it before exporting.",
        )
        .into());
    }
    let [version] = detail.versions;
    book_layout::validate(conn, &version.input)?;
    if version.input.pages.is_empty() {
        return Err(tr(
            "请先生成画册版面再导出",
            "Generate the photo book layout before exporting",
        )
        .into());
    }
    let binding_settings = version
        .input
        .binding
        .clone()
        .unwrap_or_else(|| books::BookBinding::for_template(&version.input.template));
    let b = &binding_settings;
    let binding_attrs=format!(" data-binding-kind=\"{}\" data-binding-material=\"{}\" data-binding-finish=\"{}\" data-binding-paper=\"{}\" data-cover-style=\"{}\" data-folio-position=\"{}\"",b.kind,b.material,b.finish,b.paper,b.style,b.position);
    let binding_vars=format!("--binding-color:{};--binding-ink:{};--binding-thread:{};--binding-paper:{};--binding-grain-value:{};--binding-folio-color:{};--binding-folio-size:{}cqw;",b.color,b.ink()?,b.thread,b.paper_color,b.grain/100.0,b.folio_color,b.folio_size);
    let binding_frame = format!(
        "--binding-user-color:{};--binding-board:{};",
        b.color, b.color
    );
    let lang = locale.text("zh-CN", "en");
    let title = escape(&detail.book.title);
    let page_count = version.input.pages.len();
    let pages = if locale.is_chinese() {
        format!("{page_count} 页")
    } else if page_count == 1 {
        "1 page".into()
    } else {
        format!("{page_count} pages")
    };
    let layout_label =
        if version.kind == "automatic" && book_layout::has_automatic_label(&version.input.label) {
            book_layout::automatic_label(locale)
        } else {
            &version.input.label
        };
    let layout_label = escape(layout_label);
    let toggle = locale.text("切换单页 / 双页", "Toggle Single Page / Spread");
    let material = version.input.binding.is_some()
        || matches!(
            version.input.template.as_str(),
            "gallery" | "editorial" | "cinema" | "hiyori" | "studio" | "diary" | "bleed"
        );
    let binding = if material {
        format!(" data-binding=\"{}\"", escape(&version.input.template))
    } else {
        String::new()
    };
    let material_controls = if material {
        format!(
            r#"<span class="book-export-material-toggle" role="group" aria-label="{}"><button type="button" data-material="paper" aria-pressed="true">{}</button><button type="button" data-material="flat" aria-pressed="false">{}</button></span>"#,
            locale.text("阅读材质", "Reading Material"),
            locale.text("纸张", "Paper"),
            locale.text("平面", "Flat")
        )
    } else {
        String::new()
    };
    writeln!(
        output,
        r#"<!doctype html><html lang="{lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>{title}</title><style>{STYLE}{PAPER_STYLE}{MATERIAL_STYLE}{BINDING_STYLE}{PRINT_STYLE}"#,
    ).map_err(|e| e.to_string())?;
    let uses_wenkai = version
        .input
        .pages
        .iter()
        .flat_map(|page| {
            page.title_style
                .iter()
                .chain(page.caption_style.iter())
                .chain(page.text_boxes.iter().map(|text_box| &text_box.style))
        })
        .any(|style| matches!(style.font, books::BookTextFont::Kai));
    if uses_wenkai {
        writeln!(output, r#"/* {WENKAI_LICENSE} */
@font-face{{font-family:'Foliune Cover CJK';src:url(data:font/woff2;base64,{}) format('woff2');font-style:normal;font-weight:400;font-display:swap}}"#, STANDARD.encode(WENKAI_FONT)).map_err(|e| e.to_string())?;
    }
    writeln!(output, r#"</style></head><body style="{binding_frame}"><header><h1>{title}</h1><p>{layout_label} · {pages}</p><div class="book-export-controls"><button type="button" id="book-layout-toggle">{toggle}</button>{material_controls}</div></header><main{binding}>"#).map_err(|e| e.to_string())?;
    let designed = !matches!(
        version.input.template.as_str(),
        "white" | "full" | "pair" | "draft"
    );
    for (index, page) in version.input.pages.iter().enumerate() {
        let number = index + 1;
        let page_number = if designed {
            number.saturating_sub(1)
        } else {
            number
        };
        let page_label = if locale.is_chinese() {
            format!("第 {page_number} 页")
        } else {
            format!("Page {page_number}")
        };
        let (role, page_label) = match page.role {
            Some(books::BookPageRole::Cover) => (
                " data-role=\"cover\"",
                locale.text("封面", "Cover").to_string(),
            ),
            Some(books::BookPageRole::Back) => (
                " data-role=\"back\"",
                locale.text("封底", "Back Cover").to_string(),
            ),
            None => ("", page_label),
        };
        let previous = index
            .checked_sub(1)
            .and_then(|previous| version.input.pages.get(previous));
        let next = version.input.pages.get(index + 1);
        let left_page = version.input.pages[..index]
            .iter()
            .filter(|page| page.role.is_none())
            .count()
            % 2
            == 0;
        let panorama_page = if left_page {
            next.and_then(|next| panorama_pair(page, next))
        } else {
            None
        };
        let continuation_page = if !left_page {
            previous.and_then(|previous| panorama_pair(previous, page))
        } else {
            None
        };
        let items = match panorama_page.or(continuation_page) {
            Some(source) => &source.items,
            None => &page.items,
        };
        let panorama = panorama_page.is_some();
        let continuation = continuation_page.is_some();
        let effective_motif = match page.motif {
            Some(books::BookPageMotif::Panorama) if !panorama => None,
            Some(books::BookPageMotif::Continuation) if !continuation => None,
            motif => motif,
        };
        let motif = match effective_motif {
            Some(books::BookPageMotif::Index) => " data-motif=\"index\"",
            Some(books::BookPageMotif::Number) => " data-motif=\"number\"",
            Some(books::BookPageMotif::Pause) => " data-motif=\"pause\"",
            Some(books::BookPageMotif::Band) => " data-motif=\"band\"",
            Some(books::BookPageMotif::Panorama) => " data-motif=\"panorama\"",
            Some(books::BookPageMotif::Continuation) => " data-motif=\"continuation\"",
            None => "",
        };
        let side = if left_page { "left" } else { "right" };
        let spread_number = ((page_number + 1) / 2).max(1);
        let index_scale = (2.0 / spread_number.to_string().len().max(2) as f64).min(1.0);
        let full = if items.len() == 1
            && (continuation
                || (items[0].fit == "cover"
                    && items[0].x == 0.0
                    && items[0].y == 0.0
                    && items[0].width == 100.0
                    && items[0].height == 100.0))
        {
            " data-full=\"true\""
        } else {
            ""
        };
        let empty = if items.is_empty() {
            " data-empty=\"true\""
        } else {
            ""
        };
        let title_length = (page.title.encode_utf16().count().max(1) as f64).sqrt();
        let title_units: f64 = page
            .title
            .chars()
            .map(|character| if character.is_ascii() { 0.54 } else { 1.0 })
            .sum();
        let title_size = (28.0 / title_length).clamp(1.2, 9.0);
        let display_size = (82.0 / title_units.max(2.0)).clamp(4.0, 39.0);
        let body_title_size = (15.0 / title_length).clamp(1.2, 2.8);
        writeln!(
            output,
            r#"<section class="book-page" id="page-{number}" data-template="{}" data-side="{side}" data-spread="{spread_number:02}"{binding_attrs}{role}{motif}{full}{empty} style="{binding_vars}aspect-ratio:{}/{};--book-title-size:{title_size}cqw;--book-display-size:{display_size}cqw;--book-body-title-size:{body_title_size}cqw;--book-index-scale:{index_scale}" aria-label="{page_label}">"#,
            escape(&version.input.template), version.input.page_width, version.input.page_height,
        )
        .map_err(|e| e.to_string())?;
        if matches!(
            effective_motif,
            Some(books::BookPageMotif::Index | books::BookPageMotif::Number)
        ) || (version.input.template == "studio"
            && effective_motif == Some(books::BookPageMotif::Pause))
        {
            let label = if version.input.template == "studio" {
                format!("({spread_number:02})")
            } else {
                format!("{spread_number:02}")
            };
            writeln!(
                output,
                "<span class=\"book-page-index\" aria-hidden=\"true\">{label}</span>"
            )
            .map_err(|e| e.to_string())?;
        }
        for item in items {
            let (path, name): (String, String) = conn
                .query_row(
                    "SELECT original_path,title FROM photos WHERE id=?1",
                    [&item.photo_id],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .map_err(|e| e.to_string())?;
            let bytes = crate::work_directory::original(conn, &item.photo_id, &path)?
                .read()
                .map_err(|e| display_format!("原图缺失或无法读取，不能导出：{name}（{e}）", "Could not export because the original for “{name}” is missing or unreadable ({e})"))?;
            let mime = match image::guess_format(&bytes).map_err(|e| {
                display_format!(
                    "原图格式无效：{name}（{e}）",
                    "The original for “{name}” has an invalid format ({e})"
                )
            })? {
                image::ImageFormat::Jpeg => "image/jpeg",
                image::ImageFormat::Png => "image/png",
                image::ImageFormat::WebP => "image/webp",
                _ => {
                    return Err(display_format!(
                        "原图格式不支持：{name}",
                        "The original for “{name}” has an unsupported format"
                    ))
                }
            };
            let (x, y, width, height) = if panorama || continuation {
                (0.0, 0.0, 100.0, 100.0)
            } else {
                (item.x, item.y, item.width, item.height)
            };
            let fit = if continuation { "cover" } else { &item.fit };
            let zoom = item.zoom.unwrap_or(1.0);
            writeln!(output,"<div class=\"book-photo\" style=\"left:{x}%;top:{y}%;width:{width}%;height:{height}%\"><img alt=\"{}\" src=\"data:{};base64,{}\" style=\"object-fit:{fit};object-position:{}% {}%;scale:{zoom};transform-origin:{}% {}%\"></div>",escape(&name),mime,STANDARD.encode(bytes),item.crop_x,item.crop_y,item.crop_x,item.crop_y).map_err(|e|e.to_string())?;
        }
        if !page.title.is_empty() {
            writeln!(
                output,
                "<h2{}>{}</h2>",
                text_style_attribute(&page.title_style),
                escape(&page.title)
            )
            .map_err(|e| e.to_string())?;
        }
        if !page.caption.is_empty() {
            writeln!(
                output,
                "<p class=\"book-caption\"{}>{}</p>",
                text_style_attribute(&page.caption_style),
                escape(&page.caption)
            )
            .map_err(|e| e.to_string())?;
        }
        for text_box in &page.text_boxes {
            writeln!(
                output,
                r#"<div class="book-text-box" style="{};left:{}%;top:{}%;width:{}%">{}</div>"#,
                text_style(&text_box.style),
                text_box.x,
                text_box.y,
                text_box.width,
                escape(&text_box.text)
            )
            .map_err(|e| e.to_string())?;
        }
        if page.role.is_none() && b.folio != "off" && (b.folio != "right" || !left_page) {
            let label = match b.format.as_str() {
                "plain" => page_number.to_string(),
                "triple" => format!("{page_number:03}"),
                "dash" => format!("— {page_number} —"),
                "bracket" => format!("({page_number})"),
                _ => format!("{page_number:02}"),
            };
            writeln!(
                output,
                "<span class=\"book-page-number\"{}>{label}</span>",
                if b.folio != "preset" {
                    " data-folio-custom=\"true\""
                } else {
                    ""
                }
            )
            .map_err(|e| e.to_string())?;
        }
        if material {
            writeln!(
                output,
                "<span class=\"book-surface\" aria-hidden=\"true\"></span>"
            )
            .map_err(|e| e.to_string())?;
        }
        writeln!(output, "</section>").map_err(|e| e.to_string())?;
    }
    write!(output, "</main><script>{SCRIPT}</script></body></html>").map_err(|e| e.to_string())
}

pub fn export(
    conn: &Connection,
    book_id: &str,
    version_id: &str,
    locale: Locale,
    path: &Path,
) -> Result<(), String> {
    if path
        .extension()
        .and_then(|v| v.to_str())
        .map(|v| v.eq_ignore_ascii_case("html"))
        != Some(true)
    {
        return Err(tr("请选择 .html 文件路径", "Choose an .html file").into());
    }
    let parent = path
        .parent()
        .ok_or(tr("导出目录无效", "Invalid export folder"))?;
    let temp = parent.join(format!(".foliune-{}.tmp", uuid::Uuid::new_v4()));
    let result = (|| {
        let file = fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&temp)
            .map_err(|e| e.to_string())?;
        let mut writer = BufWriter::new(file);
        document(conn, book_id, version_id, locale, &mut writer)?;
        writer.flush().map_err(|e| e.to_string())?;
        writer.get_ref().sync_all().map_err(|e| e.to_string())?;
        drop(writer);
        fs::rename(&temp, path)
            .map_err(|e| display_format!("保存导出文件失败：{e}", "Could not save the export: {e}"))
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result
}

#[tauri::command]
pub async fn books_export(
    app: tauri::AppHandle,
    book_id: String,
    version_id: String,
    path: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let store = app.state::<Store>();
        let _active = store.restart_gate.require_work()?;
        let conn = store.connection.lock().map_err(|e| e.to_string())?;
        export(&conn, &book_id, &version_id, current(), Path::new(&path))
    })
    .await
    .map_err(|e| e.to_string())?
}

const STYLE: &str = r#"
*{box-sizing:border-box}body{margin:0;background:#e9e8e3;color:#242422;font:15px system-ui,sans-serif}header{text-align:center;padding:40px 20px}h1{font-family:Georgia,serif;font-weight:400}button{padding:10px 18px;background:white;border:1px solid #bbb;border-radius:5px;cursor:pointer}button[aria-pressed=true]{background:#343635;color:white;border-color:#343635}.book-export-controls{display:flex;align-items:center;justify-content:center;gap:18px;flex-wrap:wrap}.book-export-material-toggle{display:inline-flex;gap:4px}main{max-width:1100px;margin:auto;padding:0 24px 60px;display:flex;flex-direction:column;align-items:center;gap:30px}.spread main{max-width:1800px;row-gap:30px}.book-export-volume{position:relative;display:flex;width:100%;min-width:0}.book-export-volume>.book-page{flex:1;min-width:0}.book-page{position:relative;container-type:inline-size;width:100%;background:#fff;overflow:hidden;box-shadow:0 4px 24px #0001}.book-page .book-photo{position:absolute}.book-page .book-photo img{display:block;width:100%;height:100%}.book-page h2{position:absolute;left:5%;right:5%;top:1%;margin:0;font-size:1.8cqw;font-weight:400;white-space:pre-wrap;text-shadow:0 1px 4px #fffc}.book-caption{position:absolute;left:5%;right:5%;bottom:3%;margin:0;font-size:1.2cqw;white-space:pre-wrap;text-shadow:0 1px 4px #fffc}.book-page-number{position:absolute;right:2%;bottom:1%;font-size:10px;color:#888}.spread .book-export-volume:not([data-view=spread]){width:50%}main[data-binding] .book-export-volume:not(.book-material)>.book-page{box-shadow:none}
@media(max-width:650px){main{padding-left:16px;padding-right:16px}.spread .book-export-volume:not([data-view=spread]){width:100%}}
"#;
const PAPER_STYLE: &str = include_str!("../../src/features/books/book-paper.css");
const MATERIAL_STYLE: &str = include_str!("../../src/features/books/book-material.css");
const BINDING_STYLE: &str = include_str!("../../src/features/books/book-binding.css");
const PRINT_STYLE: &str = r#"
@media print{body{background:white}header{display:none}main,.spread main{display:block;padding:0}.book-export-volume{display:contents!important}.book-export-volume>.book-page{width:100%;break-after:page;box-shadow:none!important;border-radius:0!important}}
"#;
const SCRIPT: &str = r#"
const main=document.querySelector('main'),pages=[...main.querySelectorAll('.book-page')],binding=main.dataset.binding;
const narrow=matchMedia('(max-width:650px)');
let paper=Boolean(binding);
function render(){
  const spread=document.body.classList.contains('spread')&&!narrow.matches;
  const volumes=[];
  for(let index=0;index<pages.length;index++){
    const page=pages[index],role=page.dataset.role;
    const pair=spread&&!role&&pages[index+1]&&!pages[index+1].dataset.role;
    const volume=document.createElement('div');
    volume.className='book-export-volume';
    if(binding)volume.dataset.binding=binding;
    volume.dataset.view=role||(pair?'spread':'single');
    volume.append(page);
    if(pair)volume.append(pages[++index]);
    volumes.push(volume);
  }
  main.replaceChildren(...volumes);
  renderMaterial();
}
function renderMaterial(){
  for(const volume of main.children)volume.classList.toggle('book-material',paper);
  for(const page of pages)page.toggleAttribute('data-binding-surface',paper);
  document.querySelectorAll('[data-material]').forEach(button=>button.setAttribute('aria-pressed',String((button.dataset.material==='paper')===paper)));
}
document.getElementById('book-layout-toggle').addEventListener('click',()=>{document.body.classList.toggle('spread');render()});
document.querySelectorAll('[data-material]').forEach(button=>button.addEventListener('click',()=>{paper=button.dataset.material==='paper';renderMaterial()}));
narrow.addEventListener('change',render);
document.addEventListener('keydown',event=>{
  if(!['ArrowLeft','ArrowRight'].includes(event.key))return;
  const volumes=[...main.children];
  const index=volumes.findIndex(volume=>volume.getBoundingClientRect().bottom>innerHeight*.35);
  volumes[Math.max(0,Math.min(volumes.length-1,index+(event.key==='ArrowRight'?1:-1)))].scrollIntoView({behavior:'smooth',block:'center'});
  event.preventDefault();
});
render();
"#;

const WENKAI_FONT: &[u8] =
    include_bytes!("../../src/assets/fonts/book-covers/lxgw-wenkai-regular.woff2");
const WENKAI_LICENSE: &str = include_str!("../../src/assets/fonts/book-covers/LXGWWenKai-OFL.txt");
