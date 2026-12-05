import { useEffect, useRef, useState } from 'react';
import { LIMITS, type EdgeKind } from '@archboard/engine';
import { runLayout } from '../layout/runLayout.ts';
import { useEditor } from '../state/store.ts';
import { useCloud } from '../cloud/store.ts';
import { Icon } from '../ui/Icon.tsx';
import type { ComposeDraft } from './compose.ts';

export function ComposeImport({ close }: { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const ticket = useRef(0);
  const [draft, setDraft] = useState<ComposeDraft | null>(null);
  const [choices, setChoices] = useState(new Map<string, EdgeKind>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fileName, setFileName] = useState('');
  const signedIn = useCloud((state) => state.status === 'in');

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => { ticket.current++; element.close(); };
  }, []);

  async function read(file: File) {
    const attempt = ++ticket.current;
    setDraft(null);
    setFileName('');
    setChoices(new Map());
    setError('');
    setBusy(true);
    try {
      if (file.size > LIMITS.bytes) throw new Error('Choose a Compose file smaller than 256 KiB.');
      const { parseCompose } = await import('./compose.ts');
      const next = parseCompose(await file.text(), file.name);
      if (attempt === ticket.current) { setDraft(next); setFileName(file.name); }
    } catch (issue) {
      if (attempt === ticket.current) setError(issue instanceof Error ? issue.message : 'This file could not be read.');
    } finally {
      if (attempt === ticket.current) setBusy(false);
    }
  }

  async function openDraft() {
    if (!draft || busy) return;
    const attempt = ++ticket.current;
    setBusy(true);
    setError('');
    try {
      const { composeDiagram } = await import('./compose.ts');
      const grid = composeDiagram(draft, choices);
      let placed = grid;
      try { placed = await runLayout(grid); } catch { /* The original grid is still editable. */ }
      if (attempt !== ticket.current) return;
      const editor = useEditor.getState();
      editor.load(placed);
      editor.setLayout('canvas');
      editor.setNotice({ kind: 'ok', title: 'Opened the Compose draft.', lines: ['Add a traffic source and check the request paths before simulating.'] });
      close();
    } catch (issue) {
      if (attempt === ticket.current) setError(issue instanceof Error ? issue.message : 'The draft could not be opened.');
    } finally {
      if (attempt === ticket.current) setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="modal modal--wide compose-import" aria-labelledby="compose-title"
      onCancel={(event) => { event.preventDefault(); close(); }}>
      <header className="modal-head">
        <h2 id="compose-title">Import Docker Compose</h2>
        <button className="btn btn--icon btn--ghost" type="button" aria-label="Close Compose import" onClick={close}><Icon name="x" /></button>
      </header>
      <div className="modal-form">
        <p>Choose one Compose YAML file to preview its services. Archboard reads the file in this browser.</p>
        <label className="field">Compose file
          <input className="input" type="file" accept=".yaml,.yml,application/yaml,text/yaml" disabled={busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void read(file);
            }} />
        </label>
        {error && <p className="modal-error" role="alert">{error}</p>}
        {draft && <>
          <section aria-labelledby="compose-services">
            <h3 id="compose-services">{draft.title} · {draft.services.length} services</h3>
            <small className="hint">{fileName}</small>
            <ul className="compose-list">{draft.services.map((service) => (
              <li key={service.name}>
                <strong>{service.name}</strong>
                {service.image && <span>{service.image}</span>}
                <small>{service.networks.length ? `Networks: ${service.networks.join(', ')}` : 'Check network mode'}</small>
                <small>{service.vcpus === undefined ? 'CPU limit unspecified' : `${service.vcpus} vCPU`} · {service.ramGiB === undefined ? 'RAM limit unspecified' : `${service.ramGiB} GiB RAM`}</small>
              </li>
            ))}</ul>
          </section>
          <section aria-labelledby="compose-connections">
            <h3 id="compose-connections">Confirm application connections</h3>
            <p>Compose declares startup order. Choose what each confirmed connection carries. You can add other paths on the canvas.</p>
            {draft.dependencies.length ? <div className="compose-dependencies">{draft.dependencies.map(({ id, from, to }) => (
              <label className="review-select" key={id}><span>{from} → {to}</span>
                <select className="input select" value={choices.get(id) ?? ''} disabled={busy} onChange={(event) => {
                  const kind = event.target.value as EdgeKind | '';
                  setChoices((previous) => {
                    const next = new Map(previous);
                    if (kind) next.set(id, kind);
                    else next.delete(id);
                    return next;
                  });
                }}>
                  <option value="">Skip connection</option>
                  <option value="request">Request</option>
                  <option value="async">Async message</option>
                  <option value="data">Data flow</option>
                </select>
              </label>
            ))}</div> : <p className="note">No startup dependencies were declared. Draw the actual request paths after import.</p>}
          </section>
          {draft.warnings.length > 0 && <details className="compose-warnings">
            <summary>{draft.warnings.length} import notes</summary>
            <ul>{draft.warnings.map((message, i) => <li key={i}>{message}</li>)}</ul>
          </details>}
          <p className="note">Verify resource limits and enter workload measurements before using calibrated capacity.
            {signedIn && ' Your new diagram follows the account’s normal autosave.'}</p>
        </>}
        <div className="modal-actions">
          <button className="btn btn--primary" type="button" disabled={!draft || busy} onClick={() => void openDraft()}>{busy ? (draft ? 'Opening draft…' : 'Reading file…') : 'Open draft'}</button>
          <button className="btn" type="button" onClick={close}>Cancel</button>
        </div>
      </div>
    </dialog>
  );
}
