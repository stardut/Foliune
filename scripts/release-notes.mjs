import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { releaseVersion } from './prepare-release.mjs';

export const installationNotes = '## 安装\n\n下载下方 DMG，打开后将 Foliune 拖入 Applications。\n\n此安装包仅面向 Apple Silicon，采用 ad-hoc 签名，未经 Apple Developer ID 签名或公证；macOS 可能阻止首次打开。最低系统要求沿用应用配置，实际兼容系统仍需实机验证。';

export function parseReleaseNotes(markdown) {
  const lines = markdown.trimEnd().split(/\r?\n/);
  const heading = lines[0]?.match(/^## (\S(?:.*\S)?)$/);
  if (!heading || lines[1] !== '' || !lines[2]?.trim() || lines[3] !== '' || lines.length < 5) {
    throw new Error('发布稿格式必须为：## 主题、空行、一行简介、空行、至少一条 - **短标题** 正文。');
  }
  const items = lines.slice(4).map((line) => {
    const item = line.match(/^- \*\*([^*]+)\*\* (\S(?:.*\S)?)$/);
    if (!item || item[1].trim() !== item[1] || !item[1].trim()) {
      throw new Error(`发布稿条目格式必须为 - **短标题** 正文：${line}`);
    }
    return { title: item[1], description: item[2] };
  });
  return { title: heading[1], summary: lines[2], items };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const version = releaseVersion(process.argv[2]);
  const path = resolve('docs/releases', `${version}.md`);
  parseReleaseNotes(readFileSync(path, 'utf8'));
  console.log(`已校验发布稿 docs/releases/${version}.md。`);
}
