import { useEditor } from '../state/store.ts';
import { Icon } from './Icon.tsx';

/** Light or dark in one click, in the editor's top bar and on a shared diagram's page. The choice is kept in this browser. */
export function ThemeButton() {
  const theme = useEditor((s) => s.theme);
  const dark = theme === 'dark' || (theme === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);
  const next = dark ? 'light' : 'dark';
  return (
    <button
      className="btn btn--icon btn--ghost theme-btn"
      type="button"
      aria-label={`Theme: ${theme}. Switch to ${next} theme`}
      title={`Theme: ${theme} (click to switch to ${next})`}
      onClick={() => useEditor.getState().setTheme(next)}
    >
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}
