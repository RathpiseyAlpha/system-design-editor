import { useEffect, useState } from 'react';
import { useEditor } from '../state/store.ts';
import { siteUrl } from '../site.ts';
import * as api from './api.ts';

export function SharePanel({ signedIn }: { signedIn: boolean }) {
  const diagram = useEditor((s) => s.diagram);
  const [links, setLinks] = useState<api.Share[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');

  useEffect(() => {
    let active = true;
    void api.shares().then((result) => {
      if (!active) return;
      if (result.ok) setLinks(result.data.shares);
      else setError(result.message);
    });
    return () => { active = false; };
  }, []);

  async function create() {
    setBusy(true);
    setConfirm(null);
    setStatus('');
    setError('');
    const result = await api.publish(diagram);
    setBusy(false);
    if (!result.ok) { setError(result.message); return; }
    const link = result.data;
    const previous = links ?? [];
    setLinks([link, ...previous.filter((item) => item.id !== link.id)]);
    setStatus(previous.some((item) => item.id === link.id) ? 'This version already has a link. It’s first below.' : 'Link created. Copy it below.');
  }

  async function revoke(id: string) {
    setBusy(true);
    setStatus('');
    setError('');
    const result = await api.revoke(id);
    setBusy(false);
    setConfirm(null);
    if (!result.ok && result.status !== 404) { setError(result.message); return; }
    setLinks((items) => items?.filter((item) => item.id !== id) ?? []);
    setStatus('Link revoked.');
  }

  async function copy(url: string) {
    setError('');
    try {
      await navigator.clipboard.writeText(url);
      setStatus('Link copied.');
    } catch {
      setStatus('Select the link and copy it manually.');
    }
  }

  return <div className="modal-form share-panel">
    <p>Anyone with the link can view this version of <strong>{diagram.title}</strong>, including its notes. Later edits need a new link.</p>
    <span className="muted">{signedIn ? 'Manage links from your account.' : 'Manage guest links in this browser. Clearing site cookies removes your ability to revoke them.'}</span>
    <button type="button" className="btn btn--primary" disabled={busy || !links || !diagram.nodes.length} onClick={create}>
      {diagram.nodes.length ? 'Create read-only link' : 'Add a block to share'}
    </button>
    {error && <div className="modal-error" role="alert">{error}</div>}
    <div className="share-status" role="status">{status}</div>
    {links?.map((link) => {
      const url = siteUrl('share/' + link.id);
      const created = new Date(link.created);
      return <section className="share-entry" key={link.id}>
        <strong>{link.title}</strong>
        <time dateTime={created.toISOString()}>{created.toLocaleString()}</time>
        <input className="input" readOnly aria-label="Read-only link" value={url} onFocus={(e) => e.target.select()} />
        {confirm === link.id ? <>
          <span>Revoke this link? Anyone who opens it again will lose access.</span>
          <div className="modal-actions">
            <button className="btn btn--sm" disabled={busy} onClick={() => setConfirm(null)}>Cancel</button>
            <button className="btn btn--sm" disabled={busy} onClick={() => revoke(link.id)}>Confirm revocation</button>
          </div>
        </> : <div className="modal-actions">
          <button className="btn btn--sm" onClick={() => copy(url)}>Copy link</button>
          <a className="btn btn--sm" href={url} target="_blank" rel="noopener noreferrer">Open link</a>
          <button className="btn btn--sm btn--ghost" disabled={busy} onClick={() => setConfirm(link.id)}>Revoke link</button>
        </div>}
      </section>;
    })}
  </div>;
}
