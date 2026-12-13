import { caption as micaCaption } from './themes/windows-mica/caption.js';

// Data only. Both Electron processes use the same allowlist. No URL, setting or
// IPC value is ever used directly as a module or stylesheet path.
export const themes = Object.freeze([
  { id: 'regular', label: 'regular', folder: 'classic', design: 'fluent', styles: [] },
  { id: 'mica', label: 'mica', folder: 'windows-mica', design: 'windows', platform: 'win32',
    styles: ['platform/windows/base.css', 'themes/windows-mica/theme.css'],
    requires: 'systemBackdrop', backgroundMaterial: 'mica', nativePopup: true,
    caption: micaCaption, captionHeight: 32 },
  { id: 'liquid-glass', label: 'liquidGlass', folder: 'macos-liquid-glass', design: 'macos', platform: 'darwin',
    styles: ['themes/macos-liquid-glass/shell.css', 'platform/macos/content.css',
      'themes/macos-liquid-glass/controls.css', 'platform/macos/display.css', 'themes/macos-liquid-glass/theme.css'],
    requires: 'liquid', nativeToolbar: true }
].map(theme => Object.freeze({ ...theme, styles: Object.freeze(theme.styles) })));

export function themeFor(platform, id) {
  return themes.find(theme => theme.id === id && (!theme.platform || theme.platform === platform)) || themes[0];
}
