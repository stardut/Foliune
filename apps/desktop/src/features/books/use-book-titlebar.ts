import { invoke, isTauri } from '@tauri-apps/api/core';
import { useLayoutEffect } from 'react';

let owners = 0;

function setBookTitlebar(active: boolean) {
  void invoke('set_book_titlebar', { active }).catch((error) => console.error('无法调整画册窗口按钮位置', error));
}

export function useBookTitlebar() {
  const mac = isTauri() && window.navigator.userAgent.includes('Macintosh');
  useLayoutEffect(() => {
    if (!mac) return;
    if (++owners === 1) setBookTitlebar(true);
    // The reader can overlay the editor or be replaced by it in the same commit.
    return () => queueMicrotask(() => {
      if (--owners === 0) setBookTitlebar(false);
    });
  }, [mac]);
  return mac;
}
