import { useEffect, useRef, useState } from 'react';
import { LAB_BYTES, parseScenario, serializeDiagram, TEMPLATES } from '@archboard/engine';
import { flushAutosave, useEditor, EMBED, LOOKS, type Look, type Theme } from '../state/store.ts';
import { Icon } from './Icon.tsx';
import { exportImage } from './exportImage.ts';
import { useSim } from '../sim/store.ts';
import { buildScenario } from '../sim/scenario.ts';
import { Account, openPanel, SaveChip } from '../cloud/CloudUI.tsx';
import { SharePanel } from '../cloud/SharePanel.tsx';
import { useCloud } from '../cloud/store.ts';
import { Mark } from './Brand.tsx';
import { siteUrl } from '../site.ts';
import { ComposeImport } from '../compose/ComposeImport.tsx';
import { openReferenceLab, openLabText } from '../lab/load.ts';
import { runLayout } from '../layout/runLayout.ts';
import { startPresenting } from '../present/PresentBar.tsx';
import { findService } from './Palette.tsx';
import { MenuBar, type MenuGroup } from './MenuBar.tsx';

const SOURCE = 'https://github.com/RathpiseyAlpha/system-design-editor';
const GUIDE = `${SOURCE}/blob/main/docs/labsite-host.md`;

const fileName = (title: string) =>
  `${title.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'diagram'}.archboard.json`;

function InfoModal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
    return () => { if (d?.open) d.close(); };
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      aria-labelledby="help-modal-title"
      onCancel={(e) => { e.preventDefault(); onClose(); }}
    >
      <div className="modal-head">
        <h2 id="help-modal-title">{title}</h2>
        <button className="btn btn--icon btn--ghost" type="button" aria-label="Close" onClick={onClose}>
          <Icon name="x" />
        </button>
      </div>
      {children}
    </dialog>
  );
}

export function TopBar() {
  const title = useEditor((s) => s.diagram.title);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const hasNodes = useEditor((s) => s.diagram.nodes.length > 0);
  const selected = useEditor((s) => s.selected);
  const theme = useEditor((s) => s.theme);
  const look = useEditor((s) => s.look);
  const layout = useEditor((s) => s.layout);
  const side = useEditor((s) => s.side);
  const flat = useEditor((s) => s.flat);
  const mode = useEditor((s) => s.mode);
  const { setTheme, setLook, setTitle, undo, redo, newFromTemplate, openText, addZone, remove, select, rotate, setFlat, setLayout, setSide } =
    useEditor.getState();

  const fileInput = useRef<HTMLInputElement>(null);
  const scenarioInput = useRef<HTMLInputElement>(null);
  const labInput = useRef<HTMLInputElement>(null);
  const labOpen = useSim((s) => s.lab !== null);
  const online = useCloud((s) => s.status === 'in');
  const canShare = useCloud((s) => s.status === 'in' || s.status === 'out');
  const [sharing, setSharing] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [helpDialog, setHelpDialog] = useState<'shortcuts' | 'about' | null>(null);
  const [laying, setLaying] = useState(false);

  const download = () => {
    const d = useEditor.getState().diagram;
    const url = URL.createObjectURL(new Blob([serializeDiagram(d)], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), { href: url, download: fileName(d.title) });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  useEffect(() => {
    const pickFile = () => fileInput.current?.click();
    const openCompose = () => setComposeOpen(true);
    const saveFile = () => download();
    const openAny = () => {
      if (EMBED.embed) return;
      if (useCloud.getState().status === 'in') openPanel('list');
      else fileInput.current?.click();
    };
    window.addEventListener('archboard:open-file', pickFile);
    window.addEventListener('archboard:open-compose', openCompose);
    window.addEventListener('archboard:save-file', saveFile);
    window.addEventListener('archboard:open-any', openAny);
    return () => {
      window.removeEventListener('archboard:open-file', pickFile);
      window.removeEventListener('archboard:open-compose', openCompose);
      window.removeEventListener('archboard:save-file', saveFile);
      window.removeEventListener('archboard:open-any', openAny);
    };
  }, []);

  // A scenario file (archboard-scenario v1): the ticked presets, or the one opened from a file.
  const saveScenario = () => {
    const d = useEditor.getState().diagram, sim = useSim.getState();
    const built = sim.custom ? { ok: true as const, scenario: sim.custom } : buildScenario(sim.config, d);
    if (!built.ok) { useSim.setState({ errors: built.errors }); return; }
    const url = URL.createObjectURL(new Blob([`${JSON.stringify(built.scenario, null, 2)}\n`], { type: 'application/json' }));
    const a = Object.assign(document.createElement('a'), {
      href: url,
      download: `${fileName(built.scenario.title).replace(/\.archboard\.json$/, '')}.scenario.json`,
    });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const openScenario = (text: string) => {
    let data: unknown;
    try { data = JSON.parse(text); } catch { useSim.setState({ errors: ['This file is not JSON.'] }); return; }
    const r = parseScenario(data, useEditor.getState().diagram);
    if (!r.ok) { useSim.setState({ errors: ['This scenario does not fit the diagram:', ...r.errors.slice(0, 6)] }); return; }
    useSim.getState().setCustom(r.scenario);
    useEditor.getState().setMode('simulate');
  };

  // Export without the selection's halo and handles: clear it, let the canvas redraw, export, then select again.
  const exportPicture = async (kind: 'png' | 'svg') => {
    const s = useEditor.getState(), was = s.selected;
    const svg = document.querySelector<SVGSVGElement>('svg.iso');
    if (!svg) return;
    s.select(null);
    await new Promise((r) => setTimeout(r, 60));
    try {
      await exportImage(svg, kind, fileName(s.diagram.title).replace(/\.archboard\.json$/, ''), s.diagram);
      s.setNotice(kind === 'svg'
        ? { kind: 'ok', title: `Exported an SVG picture of ${s.diagram.title}.`, lines: ['The picture carries the diagram, notes included: open it here again to keep editing.'] }
        : { kind: 'ok', title: `Exported a PNG picture of ${s.diagram.title}.` });
    } catch (err) {
      s.setNotice({ kind: 'bad', title: 'The picture could not be exported.', lines: [String((err as Error).message ?? err)] });
    } finally {
      s.select(was);
    }
  };

  const layOut = async () => {
    const s = useEditor.getState();
    if (laying || !s.diagram.nodes.length) return;
    setLaying(true);
    try {
      s.applyLayout(await runLayout(s.diagram));
      s.setNotice({ kind: 'ok', title: 'Laid out. Undo puts everything back where it was.' });
    } catch (err) {
      s.setNotice({ kind: 'bad', title: 'The layout could not be made.', lines: [String((err as Error).message ?? err)] });
    } finally {
      setLaying(false);
    }
  };

  const zoomCmd = (detail: 'in' | 'out' | 'fit') => window.dispatchEvent(new CustomEvent('archboard:zoom', { detail }));

  const openCanvasView = () => {
    if (mode !== 'design') useEditor.getState().setMode('design');
    setLayout('canvas');
  };
  const openSplitView = () => {
    if (mode !== 'design') useEditor.getState().setMode('design');
    setSide('text');
    setLayout('split');
  };
  const openCodeView = () => {
    if (mode !== 'design') useEditor.getState().setMode('design');
    setSide('text');
    setLayout('code');
  };
  const openNotesView = () => {
    if (mode !== 'design') useEditor.getState().setMode('design');
    setSide('notes');
    if (layout === 'canvas') setLayout('split');
  };

  const isDarkEffective =
    theme === 'dark' || (theme === 'system' && typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches);

  const toggleThemeQuick = () => {
    setTheme(isDarkEffective ? 'light' : 'dark');
  };

  const isCanvasActive = mode === 'design' && layout === 'canvas';
  const isSplitActive = mode === 'design' && layout === 'split' && side === 'text';
  const isCodeActive = mode === 'design' && layout === 'code' && side === 'text';
  const isNotesActive = mode === 'design' && layout !== 'canvas' && side === 'notes';

  const menus: MenuGroup[] = [
    {
      id: 'file',
      label: 'File',
      items: [
        ...(!EMBED.embed
          ? [
              ...(online
                ? [{ kind: 'item' as const, id: 'my-diagrams', label: 'My diagrams…', shortcut: 'Ctrl+O', onSelect: () => openPanel('list') }]
                : []),
              {
                kind: 'item' as const,
                id: 'open-json',
                label: 'Open a file (JSON or SVG)…',
                shortcut: online ? undefined : 'Ctrl+O',
                onSelect: () => fileInput.current?.click(),
              },
              { kind: 'item' as const, id: 'import-compose', label: 'Import Docker Compose…', onSelect: () => setComposeOpen(true) },
              { kind: 'sep' as const, id: 'sep-tpl' },
              { kind: 'label' as const, id: 'lbl-tpl', text: 'New from template' },
              ...TEMPLATES.map((t) => ({
                kind: 'item' as const,
                id: `tpl-${t.id}`,
                label: t.name,
                onSelect: () => newFromTemplate(t.id),
              })),
              { kind: 'sep' as const, id: 'sep-save' },
            ]
          : []),
        { kind: 'label' as const, id: 'lbl-save', text: 'Save & export' },
        ...(canShare ? [{ kind: 'item' as const, id: 'share', label: 'Share diagram…', onSelect: () => setSharing(true) }] : []),
        { kind: 'item', id: 'save-json', label: 'Download JSON', shortcut: 'Ctrl+S', onSelect: download },
        { kind: 'item', id: 'export-png', label: 'Export PNG picture', onSelect: () => void exportPicture('png') },
        { kind: 'item', id: 'export-svg', label: 'Export SVG picture', onSelect: () => void exportPicture('svg') },
        ...((!EMBED.embed || EMBED.mode === 'lab') && !labOpen
          ? [
              { kind: 'sep' as const, id: 'sep-scn' },
              { kind: 'label' as const, id: 'lbl-scn', text: 'Simulation scenarios' },
              { kind: 'item' as const, id: 'save-scn', label: 'Save scenario…', onSelect: saveScenario },
              { kind: 'item' as const, id: 'open-scn', label: 'Open scenario…', onSelect: () => scenarioInput.current?.click() },
            ]
          : []),
      ],
    },
    {
      id: 'edit',
      label: 'Edit',
      items: [
        { kind: 'item', id: 'undo', label: 'Undo', shortcut: 'Ctrl+Z', disabled: !canUndo, onSelect: undo },
        { kind: 'item', id: 'redo', label: 'Redo', shortcut: 'Ctrl+Shift+Z', disabled: !canRedo, onSelect: redo },
        { kind: 'sep', id: 'sep-edit' },
        {
          kind: 'item',
          id: 'add-block',
          label: 'Add service block',
          shortcut: 'A',
          disabled: mode === 'simulate',
          onSelect: () => {
            if (layout !== 'canvas') setLayout('canvas');
            requestAnimationFrame(() => findService());
          },
        },
        {
          kind: 'item',
          id: 'delete-sel',
          label: 'Delete selected',
          shortcut: 'Del',
          disabled: !selected || mode === 'simulate',
          onSelect: () => { if (selected) remove([selected]); },
        },
        {
          kind: 'item',
          id: 'deselect',
          label: 'Deselect',
          shortcut: 'Esc',
          disabled: !selected,
          onSelect: () => select(null),
        },
      ],
    },
    {
      id: 'view',
      label: 'View',
      items: [
        { kind: 'label', id: 'lbl-ws', text: 'Workspace' },
        { kind: 'item', id: 'view-canvas', label: 'Canvas', checked: isCanvasActive, onSelect: openCanvasView },
        { kind: 'item', id: 'view-split', label: 'Split (Canvas + Code)', checked: isSplitActive, onSelect: openSplitView },
        { kind: 'item', id: 'view-code', label: 'Code', checked: isCodeActive, onSelect: openCodeView },
        { kind: 'item', id: 'view-notes', label: 'Notes', checked: isNotesActive, onSelect: openNotesView },
        { kind: 'sep', id: 'sep-proj' },
        { kind: 'label', id: 'lbl-proj', text: 'Projection & zoom' },
        { kind: 'item', id: 'proj-3d', label: '3D isometric', checked: !flat, onSelect: () => setFlat(false) },
        { kind: 'item', id: 'proj-flat', label: 'Flat 2D plan', checked: flat, onSelect: () => setFlat(true) },
        { kind: 'item', id: 'rotate-view', label: 'Rotate view 90°', shortcut: 'R', onSelect: rotate },
        { kind: 'item', id: 'zoom-in', label: 'Zoom in', shortcut: '+', onSelect: () => zoomCmd('in') },
        { kind: 'item', id: 'zoom-out', label: 'Zoom out', shortcut: '−', onSelect: () => zoomCmd('out') },
        { kind: 'item', id: 'zoom-fit', label: 'Fit to screen', shortcut: '0', onSelect: () => zoomCmd('fit') },
        { kind: 'sep', id: 'sep-look' },
        { kind: 'label', id: 'lbl-look', text: 'Look' },
        ...LOOKS.map((l) => ({
          kind: 'item' as const,
          id: `look-${l.id}`,
          label: l.name,
          checked: look === l.id,
          onSelect: () => setLook(l.id as Look),
        })),
        { kind: 'sep', id: 'sep-theme' },
        { kind: 'label', id: 'lbl-theme', text: 'Theme' },
        ...(
          [
            { id: 'system', name: 'System' },
            { id: 'light', name: 'Light' },
            { id: 'dark', name: 'Dark' },
          ] as { id: Theme; name: string }[]
        ).map((t) => ({
          kind: 'item' as const,
          id: `theme-${t.id}`,
          label: t.name,
          checked: theme === t.id,
          onSelect: () => setTheme(t.id),
        })),
        { kind: 'sep', id: 'sep-present' },
        { kind: 'item', id: 'present-view', label: 'Present', shortcut: 'P', disabled: mode === 'simulate', onSelect: () => startPresenting() },
      ],
    },
    {
      id: 'arrange',
      label: 'Arrange',
      items: [
        {
          kind: 'item',
          id: 'auto-layout',
          label: laying ? 'Laying out…' : 'Auto-layout (ELK)',
          disabled: laying || !hasNodes || mode === 'simulate',
          onSelect: () => void layOut(),
        },
        { kind: 'sep', id: 'sep-zones' },
        { kind: 'label', id: 'lbl-zones', text: 'Add zone' },
        { kind: 'item', id: 'zone-region', label: 'Region', disabled: mode === 'simulate', onSelect: () => addZone('region') },
        { kind: 'item', id: 'zone-network', label: 'Network / VPC', disabled: mode === 'simulate', onSelect: () => addZone('network') },
        { kind: 'item', id: 'zone-az', label: 'Failure zone', disabled: mode === 'simulate', onSelect: () => addZone('zone') },
        { kind: 'item', id: 'zone-public', label: 'Public subnet', disabled: mode === 'simulate', onSelect: () => addZone('subnet', 'public') },
        { kind: 'item', id: 'zone-private', label: 'Private subnet', disabled: mode === 'simulate', onSelect: () => addZone('subnet', 'private') },
        { kind: 'item', id: 'zone-group', label: 'Group', disabled: mode === 'simulate', onSelect: () => addZone('group') },
      ],
    },
    ...(!EMBED.embed
      ? [
          {
            id: 'labs',
            label: 'Labs',
            items: [
              { kind: 'item' as const, id: 'lab-ref', label: 'Try the outage lab (Survive a zone)', onSelect: () => void openReferenceLab() },
              { kind: 'item' as const, id: 'lab-open', label: 'Open a lab file…', onSelect: () => labInput.current?.click() },
              ...(labOpen
                ? [
                    { kind: 'sep' as const, id: 'sep-lab-exit' },
                    {
                      kind: 'item' as const,
                      id: 'lab-exit',
                      label: 'Exit lab',
                      onSelect: () => {
                        useSim.getState().setLab(null);
                        useEditor.getState().setMode('design');
                      },
                    },
                  ]
                : []),
            ],
          },
        ]
      : []),
    {
      id: 'help',
      label: 'Help',
      items: [
        { kind: 'item', id: 'help-keys', label: 'Keyboard shortcuts…', shortcut: '?', onSelect: () => setHelpDialog('shortcuts') },
        { kind: 'item', id: 'help-about', label: 'About the simulator teaching model', onSelect: () => setHelpDialog('about') },
        { kind: 'sep', id: 'sep-links' },
        { kind: 'item', id: 'help-embed', label: 'Embed guide', href: GUIDE },
        { kind: 'item', id: 'help-source', label: 'Source on GitHub', href: SOURCE },
      ],
    },
  ];

  return (
    <header className="topbar">
      {/* Tier 1: Classic Desktop Menu Bar */}
      <div className="menubar-row">
        <div className="menubar-left">
          {EMBED.embed ? (
            <span className="brand">
              <Mark />
              <span className="brand-name">Archboard</span>
            </span>
          ) : (
            <a className="brand" href={siteUrl()} aria-label="Archboard home" onClick={() => flushAutosave()}>
              <Mark />
              <span className="brand-name">Archboard</span>
            </a>
          )}
          <span className="vsep vsep--sm" />
          <MenuBar menus={menus} />
        </div>

        <div className="menubar-center">
          <input
            className="doc-title"
            aria-label="Diagram name"
            value={title}
            maxLength={80}
            onChange={(e) => setTitle(e.target.value)}
          />
          {EMBED.embed ? null : <SaveChip />}
        </div>

        <div className="menubar-right">
          {canShare && <button className="btn btn--sm share-button" type="button" aria-label="Share diagram" onClick={() => setSharing(true)}>Share</button>}
          <button
            className="btn btn--icon btn--ghost theme-btn"
            type="button"
            aria-label={`Theme: ${theme}. Switch to ${isDarkEffective ? 'light' : 'dark'} theme`}
            title={`Theme: ${theme} (click to switch to ${isDarkEffective ? 'light' : 'dark'})`}
            onClick={toggleThemeQuick}
          >
            <Icon name={isDarkEffective ? 'sun' : 'moon'} />
          </button>
          {!EMBED.embed && <Account />}
        </div>
      </div>

      {/* Tier 2: Focused Tool Strip */}
      <div className="toolbar-row">
        <div className="toolbar-group">
          <button
            className="btn btn--icon btn--ghost btn--sm"
            type="button"
            aria-label="Undo"
            title="Undo (Ctrl+Z)"
            disabled={!canUndo}
            onClick={undo}
          >
            <Icon name="undo" />
          </button>
          <button
            className="btn btn--icon btn--ghost btn--sm"
            type="button"
            aria-label="Redo"
            title="Redo (Ctrl+Shift+Z)"
            disabled={!canRedo}
            onClick={redo}
          >
            <Icon name="redo" />
          </button>
          {(!EMBED.embed || EMBED.mode === 'lab') && (
            <>
              <span className="vsep vsep--sm" />
              <div className="seg mode-seg" role="group" aria-label="Mode">
                <button
                  type="button"
                  aria-pressed={mode === 'design'}
                  aria-label="Design"
                  title="Draw and edit the diagram"
                  onClick={() => useEditor.getState().setMode('design')}
                >
                  <Icon name="pencil" />
                  <span className="lbl">Design</span>
                </button>
                <button
                  type="button"
                  aria-pressed={mode === 'simulate'}
                  aria-label="Simulate"
                  title="Run problems against the diagram"
                  onClick={() => useEditor.getState().setMode('simulate')}
                >
                  <Icon name="gauge" />
                  <span className="lbl">Simulate</span>
                </button>
              </div>
            </>
          )}
          {labOpen && !EMBED.embed && (
            <button
              className="btn btn--sm"
              type="button"
              onClick={() => {
                useSim.getState().setLab(null);
                useEditor.getState().setMode('design');
              }}
              aria-label="Exit lab"
              title="Return to the editor"
            >
              <Icon name="x" />
              <span className="lbl">Exit lab</span>
            </button>
          )}
        </div>

        <div className="toolbar-group toolbar-center">
          {mode === 'simulate' ? (
            !labOpen && (
              <>
                <button
                  className="btn btn--sm"
                  type="button"
                  aria-label="Save scenario"
                  title="Save the scenario as a file"
                  onClick={saveScenario}
                >
                  <Icon name="download" />
                  <span className="lbl">Save scenario</span>
                </button>
                <button
                  className="btn btn--sm"
                  type="button"
                  aria-label="Open scenario"
                  title="Open a scenario file"
                  onClick={() => scenarioInput.current?.click()}
                >
                  <Icon name="folder" />
                  <span className="lbl">Open scenario</span>
                </button>
              </>
            )
          ) : (
            <div className="seg view-seg" role="group" aria-label="View">
              <button type="button" aria-pressed={isCanvasActive} aria-label="Canvas" title="The canvas alone" onClick={openCanvasView}>
                <Icon name="cube" />
                <span className="lbl">Canvas</span>
              </button>
              <button type="button" aria-pressed={isSplitActive} aria-label="Split" title="Text and canvas side by side" onClick={openSplitView}>
                <Icon name="split" />
                <span className="lbl">Split</span>
              </button>
              <button type="button" aria-pressed={isCodeActive} aria-label="Code" title="The diagram as text" onClick={openCodeView}>
                <Icon name="code" />
                <span className="lbl">Code</span>
              </button>
              <button type="button" aria-pressed={isNotesActive} aria-label="Notes" title="Markdown notes beside the canvas" onClick={openNotesView}>
                <Icon name="note" />
                <span className="lbl">Notes</span>
              </button>
            </div>
          )}
        </div>

        <div className="toolbar-group toolbar-right">
          <div className="seg proj-seg" role="group" aria-label="Projection">
            <button type="button" aria-pressed={!flat} aria-label="3D view" title="Blocks in 3D" onClick={() => setFlat(false)}>
              <Icon name="cube" />
              <span className="lbl">3D</span>
            </button>
            <button type="button" aria-pressed={flat} aria-label="Flat view" title="Seen from above, like a plan" onClick={() => setFlat(true)}>
              <Icon name="flat" />
              <span className="lbl">Flat</span>
            </button>
          </div>
          {mode === 'design' && (
            <button
              className="btn btn--sm"
              type="button"
              title="Arrange the whole diagram left to right"
              aria-label="Auto-layout"
              disabled={laying || !hasNodes}
              onClick={() => void layOut()}
            >
              <Icon name="layout" />
              <span className="lbl">{laying ? 'Laying out…' : 'Auto-layout'}</span>
            </button>
          )}
          <button
            className="btn btn--icon btn--ghost btn--sm"
            type="button"
            title="Rotate view 90° (R)"
            aria-label="Rotate view"
            onClick={rotate}
          >
            <Icon name="rotate" />
          </button>
          {mode === 'design' && (
            <button
              className="btn btn--sm"
              type="button"
              title="Present: the whole diagram, then each zone (P)"
              aria-label="Present"
              onClick={() => startPresenting()}
            >
              <Icon name="play" />
              <span className="lbl">Present</span>
            </button>
          )}
        </div>
      </div>

      {/* Hidden file pickers & dialogs */}
      <input
        ref={fileInput}
        type="file"
        aria-label="Open diagram file"
        accept=".json,.svg,application/json,image/svg+xml"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) openText(await f.text(), f.name);
        }}
      />
      <input
        ref={scenarioInput}
        type="file"
        aria-label="Open scenario file"
        accept=".json,application/json"
        hidden
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) openScenario(await f.text());
        }}
      />
      <input
        ref={labInput}
        type="file"
        aria-label="Open simulation lab"
        accept=".json,application/json"
        hidden
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          if (file.size > LAB_BYTES) {
            useEditor.getState().setNotice({ kind: 'bad', title: 'Lab files may be up to 512 KiB.' });
          } else {
            try {
              openLabText(await file.text());
            } catch {
              useEditor.getState().setNotice({ kind: 'bad', title: 'The lab file could not be read.' });
            }
          }
        }}
      />
      {composeOpen && <ComposeImport close={() => setComposeOpen(false)} />}
      {sharing && canShare && (
        <InfoModal title="Share diagram" onClose={() => setSharing(false)}>
          <SharePanel key={String(online)} signedIn={online} />
        </InfoModal>
      )}
      {helpDialog === 'shortcuts' && (
        <InfoModal title="Keyboard shortcuts" onClose={() => setHelpDialog(null)}>
          <dl className="shortcut-list">
            <div><dt><kbd>A</kbd></dt><dd>Focus service palette search</dd></div>
            <div><dt><kbd>R</kbd></dt><dd>Rotate isometric view 90°</dd></div>
            <div><dt><kbd>0</kbd></dt><dd>Fit diagram to screen</dd></div>
            <div><dt><kbd>P</kbd></dt><dd>Start Present mode (Esc to exit)</dd></div>
            <div><dt><kbd>Space</kbd></dt><dd>Run or pause in Simulate mode</dd></div>
            <div><dt><kbd>Arrow keys</kbd></dt><dd>Move selected block or zone one cell</dd></div>
            <div><dt><kbd>Del</kbd></dt><dd>Delete selected block, zone or wire</dd></div>
            <div><dt><kbd>Ctrl</kbd>+<kbd>Z</kbd></dt><dd>Undo (Ctrl+Shift+Z to redo)</dd></div>
            <div><dt><kbd>Ctrl</kbd>+<kbd>S</kbd></dt><dd>Download diagram JSON</dd></div>
            <div><dt><kbd>Ctrl</kbd>+<kbd>O</kbd></dt><dd>Open diagram or local JSON</dd></div>
          </dl>
        </InfoModal>
      )}
      {helpDialog === 'about' && (
        <InfoModal title="About the simulator teaching model" onClose={() => setHelpDialog(null)}>
          <div className="modal-body-copy">
            <p>
              Archboard’s simulator is a <strong>teaching model with indicative numbers</strong>, not a cloud emulator.
              It evaluates roles, zones and connections in a local Web Worker at fixed 1-second ticks so you can explore
              bottlenecks, autoscaling warm-up, queue backlogs and zone outages before building.
            </p>
            <p className="hint">Nothing is deployed and no real cloud account is read or modified.</p>
          </div>
          <div className="modal-actions">
            <button className="btn btn--primary" type="button" onClick={() => setHelpDialog(null)}>Close</button>
          </div>
        </InfoModal>
      )}
    </header>
  );
}
