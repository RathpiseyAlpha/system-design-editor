import { useEffect, useRef, useState } from 'react';
import { LAB_BYTES, parseScenario, serializeDiagram, TEMPLATES } from '@archboard/engine';
import { flushAutosave, useEditor, EMBED, LOOKS, type Look, type Theme } from '../state/store.ts';
import { Icon } from './Icon.tsx';
import { exportImage } from './exportImage.ts';
import { useSim } from '../sim/store.ts';
import { buildScenario } from '../sim/scenario.ts';
import { Account, openPanel, SaveChip } from '../cloud/CloudUI.tsx';
import { useCloud } from '../cloud/store.ts';
import { Mark } from './Brand.tsx';
import { siteUrl } from '../site.ts';
import { ComposeImport } from '../compose/ComposeImport.tsx';
import { openReferenceLab, openLabText } from '../lab/load.ts';

const VIEWS: { id: 'canvas' | 'split' | 'code'; name: string; title: string; icon: 'cube' | 'split' | 'code' }[] = [
  { id: 'canvas', name: 'Canvas', title: 'The canvas alone', icon: 'cube' },
  { id: 'split', name: 'Split', title: 'Text and canvas side by side', icon: 'split' },
  { id: 'code', name: 'Code', title: 'The diagram as text', icon: 'code' },
];

const fileName = (title: string) => `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'diagram'}.archboard.json`;

export function TopBar() {
  const title = useEditor((s) => s.diagram.title);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const theme = useEditor((s) => s.theme);
  const look = useEditor((s) => s.look);
  const layout = useEditor((s) => s.layout);
  const { setTheme, setTitle, undo, redo, newFromTemplate, openText } = useEditor.getState();
  const fileInput = useRef<HTMLInputElement>(null);
  const scenarioInput = useRef<HTMLInputElement>(null);
  const labInput = useRef<HTMLInputElement>(null);
  const labOpen = useSim((s) => s.lab !== null);
  const [composeOpen, setComposeOpen] = useState(false);
  const mode = useEditor((s) => s.mode);
  const online = useCloud((s) => s.status === 'in');
  // "Open a file" from the My diagrams dialog uses this same picker.
  useEffect(() => {
    const pick = () => fileInput.current?.click();
    window.addEventListener('archboard:open-file', pick);
    return () => window.removeEventListener('archboard:open-file', pick);
  }, []);

  // A scenario file (archboard-scenario v1): the ticked presets, or the one opened from a file.
  const saveScenario = () => {
    const d = useEditor.getState().diagram, sim = useSim.getState();
    const built = sim.custom ? { ok: true as const, scenario: sim.custom } : buildScenario(sim.config, d);
    if (!built.ok) { useSim.setState({ errors: built.errors }); return; }
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(built.scenario, null, 2)}\n`], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: `${fileName(built.scenario.title).replace(/\.archboard\.json$/, '')}.scenario.json` });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const openScenario = (text: string) => {
    let data: unknown;
    try { data = JSON.parse(text); } catch { useSim.setState({ errors: ['This file is not JSON.'] }); return; }
    const r = parseScenario(data, useEditor.getState().diagram);
    if (!r.ok) { useSim.setState({ errors: ['This scenario does not fit the diagram:', ...r.errors.slice(0, 6)] }); return; }
    useSim.getState().setCustom(r.scenario);
  };

  const download = () => {
    const d = useEditor.getState().diagram;
    const url = URL.createObjectURL(new Blob([serializeDiagram(d)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName(d.title) });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // Export without the selection's halo and handles: clear it, let the canvas redraw, export, then select again.
  const exportPicture = async (kind: 'png' | 'svg') => {
    const s = useEditor.getState(), was = s.selected;
    const svg = document.querySelector<SVGSVGElement>('svg.iso');
    if (!svg) return;
    s.select(null);
    await new Promise((r) => setTimeout(r, 60));
    try {
      await exportImage(svg, kind, fileName(s.diagram.title).replace(/\.archboard\.json$/, ''));
      s.setNotice({ kind: 'ok', title: `Exported a ${kind.toUpperCase()} picture of ${s.diagram.title}.` });
    } catch (err) {
      s.setNotice({ kind: 'bad', title: 'The picture could not be exported.', lines: [String((err as Error).message ?? err)] });
    } finally {
      s.select(was);
    }
  };

  return (
    <header className="topbar">
      {EMBED.embed ? <span className="brand"><Mark /><span className="brand-name">Archboard</span></span> : <a className="brand" href={siteUrl()} aria-label="Archboard home" onClick={() => flushAutosave()}><Mark /><span className="brand-name">Archboard</span></a>}
      <span className="vsep" />
      <input className="doc-title" aria-label="Diagram name" value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
      {/* In an embed nothing is kept in this browser: the host page keeps the work and says so itself. */}
      {EMBED.embed ? null : <SaveChip />}
      <span className="spacer" />
      {/* Design or Simulate (SPEC section 13.1). Not in an embed: labs (M5) will turn Simulate on for a host. */}
      {(!EMBED.embed || EMBED.mode === 'lab') && (
        <div className="seg mode-seg" role="group" aria-label="Mode">
          <button type="button" aria-pressed={mode === 'design'} aria-label="Design" title="Draw and edit the diagram" onClick={() => useEditor.getState().setMode('design')}><Icon name="pencil" /><span className="lbl">Design</span></button>
          <button type="button" aria-pressed={mode === 'simulate'} aria-label="Simulate" title="Run problems against the diagram" onClick={() => useEditor.getState().setMode('simulate')}><Icon name="gauge" /><span className="lbl">Simulate</span></button>
        </div>
      )}
      {labOpen && !EMBED.embed && <button className="btn btn--sm" type="button" onClick={() => {
        useSim.getState().setLab(null);
        useEditor.getState().setMode('design');
      }} aria-label="Exit lab" title="Return to the editor"><Icon name="x" /><span className="lbl">Exit lab</span></button>}
      {mode === 'simulate' ? !labOpen && (
        <>
          <button className="btn" type="button" aria-label="Save scenario" title="Save the scenario as a file" onClick={saveScenario}><Icon name="download" /><span className="lbl">Save scenario</span></button>
          <button className="btn" type="button" aria-label="Open scenario" title="Open a scenario file" onClick={() => scenarioInput.current?.click()}><Icon name="folder" /><span className="lbl">Open scenario</span></button>
          <input ref={scenarioInput} type="file" accept=".json,application/json" hidden onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) openScenario(await f.text()); }} />
        </>
      ) : (
        <>
          <button className="btn btn--icon btn--ghost" type="button" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={!canUndo} onClick={undo}><Icon name="undo" /></button>
          <button className="btn btn--icon btn--ghost" type="button" aria-label="Redo" title="Redo (Ctrl+Shift+Z)" disabled={!canRedo} onClick={redo}><Icon name="redo" /></button>
          {/* In an embed the host owns the diagram: no New or Open, only a copy to save and pictures to export. */}
          {!EMBED.embed && (
            <>
              <select className="input select file-select" aria-label="New diagram" value="" onChange={(e) => {
                if (e.target.value === 'compose') setComposeOpen(true);
                else if (e.target.value === 'example-lab') void openReferenceLab();
                else if (e.target.value === 'open-lab') labInput.current?.click();
                else if (e.target.value) newFromTemplate(e.target.value);
              }}>
                <option value="">New</option>
                {TEMPLATES.map((t) => <option key={t.id} value={t.id}>New: {t.name}</option>)}
                <option value="compose">Import Docker Compose…</option>
                <option value="example-lab">Try the outage lab</option>
                <option value="open-lab">Open a lab file…</option>
              </select>
              {composeOpen && <ComposeImport close={() => setComposeOpen(false)} />}
              {/* Signed in, Open lists the online diagrams (with "Open a file" inside); otherwise it opens a file. */}
              {online
                ? <button className="btn" type="button" aria-label="Open" title="Open one of your diagrams, or a file" onClick={() => openPanel('list')}><Icon name="folder" /><span className="lbl">Open</span></button>
                : <button className="btn" type="button" aria-label="Open a file" title="Open a diagram file" onClick={() => fileInput.current?.click()}><Icon name="folder" /><span className="lbl">Open</span></button>}
              <input
                ref={fileInput}
                type="file"
                accept=".json,application/json"
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) openText(await f.text(), f.name);
                }}
              />
              <input ref={labInput} type="file" aria-label="Open simulation lab" accept=".json,application/json" hidden
                onChange={async (event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (!file) return;
                  if (file.size > LAB_BYTES) useEditor.getState().setNotice({ kind: 'bad', title: 'Lab files may be up to 512 KiB.' });
                  else {
                    try { openLabText(await file.text()); }
                    catch { useEditor.getState().setNotice({ kind: 'bad', title: 'The lab file could not be read.' }); }
                  }
                }} />
            </>
          )}
          <button className="btn" type="button" aria-label="Save the file" title="Save the diagram as a file" onClick={download}><Icon name="download" /><span className="lbl">Save</span></button>
          <select className="input select file-select" aria-label="Export a picture" value="" onChange={(e) => { const v = e.target.value; if (v === 'png' || v === 'svg') void exportPicture(v); }}>
            <option value="">Export</option>
            <option value="png">Export PNG picture</option>
            <option value="svg">Export SVG picture</option>
          </select>
          <span className="vsep" />
          <div className="seg view-seg" role="group" aria-label="View">
            {VIEWS.map((v) => (
              <button key={v.id} type="button" aria-pressed={layout === v.id} aria-label={v.name} title={v.title} onClick={() => useEditor.getState().setLayout(v.id)}>
                <Icon name={v.icon} /><span className="lbl">{v.name}</span>
              </button>
            ))}
          </div>
        </>
      )}
      <span className="look-menu" title={`Look: ${LOOKS.find((l) => l.id === look)?.name} (click to change)`}>
        <Icon name="layers" />
        <select className="look-select" aria-label="Look" value={look} onChange={(e) => useEditor.getState().setLook(e.target.value as Look)}>
          {LOOKS.map((l) => <option key={l.id} value={l.id}>Look: {l.name}</option>)}
        </select>
      </span>
      <select className="input select theme-select" aria-label="Theme" value={theme} onChange={(e) => setTheme(e.target.value as Theme)}>
        <option value="system">Theme: System</option>
        <option value="light">Theme: Light</option>
        <option value="dark">Theme: Dark</option>
      </select>
      <button
        className="btn btn--icon btn--ghost theme-btn"
        type="button"
        aria-label={`Theme: ${theme}. Change theme`}
        title={`Theme: ${theme} (click to change)`}
        onClick={() => setTheme(theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system')}
      >
        <Icon name={theme === 'dark' ? 'moon' : theme === 'light' ? 'sun' : 'contrast'} />
      </button>
      {!EMBED.embed && <Account />}
    </header>
  );
}
