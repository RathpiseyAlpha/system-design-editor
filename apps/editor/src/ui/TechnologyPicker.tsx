import { useEffect, useId, useMemo, useState } from 'react';
import type { DNode } from '@archboard/engine';
import { AWS_GROUP_NAMES, nodeTechnology, showNode, technologyChoices, technologyKey, type PackId, type TechnologyChoice } from '../catalog/packs.ts';
import { searchPalette } from '../catalog/search.ts';
import { useEditor } from '../state/store.ts';
import { ProductIcon } from './Icon.tsx';

/** A list longer than this gets a search field of its own. */
const LONG_LIST = 12;

/** Change one block's technology without changing its role or its neighbors. */
export function TechnologyPicker({ node, fallback = 'generic' }: { node: DNode; fallback?: PackId }) {
  const id = useId(), t = nodeTechnology(node, fallback), choices = useMemo(() => technologyChoices(node.role), [node.role]);
  const key = technologyKey(t, node.role), known = key === 'custom' || choices.some((c) => c.key === key);
  const update = useEditor((s) => s.update), shown = showNode(node, fallback);
  const [q, setQ] = useState('');
  useEffect(() => setQ(''), [node.id]);
  const found = useMemo(() => searchPalette(q, (item) => item.type === 'block' && item.role === node.role)
    .flatMap((s) => s.items).filter((item) => item.type === 'block'), [q, node.role]);
  const choose = (technology: TechnologyChoice['technology']) => { update(node.id, { technology }); setQ(''); };
  const aws = useMemo(() => {
    const groups = new Map<string, TechnologyChoice[]>();
    for (const c of choices) if (c.service) groups.set(c.service.group, [...(groups.get(c.service.group) ?? []), c]);
    return [...groups];
  }, [choices]);
  return <div className="field technology-field">
    <label className="lbl" htmlFor={id}>Technology</label>
    {choices.length > LONG_LIST && <input className="input" type="search" placeholder="Search technologies" aria-label="Search technologies for this block" value={q}
      onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && found[0]) choose(found[0].technology); if (e.key === 'Escape') setQ(''); }} />}
    {q.trim() && (found.length > 0
      ? <div className="tech-results" role="group" aria-label="Matching technologies">{found.map((c) => (
        <button key={c.key} type="button" className="pal-item" aria-label={`Use ${c.shown.name}`} title={c.shown.name} onClick={() => choose(c.technology)}>
          <ProductIcon s={c.shown} /><span className="pal-text"><b>{c.shown.name}</b>{c.hint && <small>{c.hint}</small>}</span>
        </button>))}</div>
      : <small className="muted">Nothing of this kind matches "{q}". The list on the left adds other kinds of block.</small>)}
    <select id={id} className="input select" aria-label="Block technology" value={key} onChange={(e) => {
      const value = e.target.value;
      const technology = value === 'custom' ? { pack: 'custom' as const, product: shown.name } : choices.find((c) => c.key === value)?.technology;
      if (technology) choose(technology);
    }}>
      {!known && <option value={key}>Current: {shown.name} (not in this list)</option>}
      <option value="generic">Generic: {choices[0]!.shown.name}</option>
      {aws.map(([group, list]) => <optgroup key={group} label={`AWS: ${AWS_GROUP_NAMES[group] ?? group}`}>{list.map((c) => <option key={c.key} value={c.key}>{c.shown.name}</option>)}</optgroup>)}
      {choices.some((c) => c.technology.pack === 'oss') && <optgroup label="Open source">{choices.filter((c) => c.technology.pack === 'oss').map((c) => <option key={c.key} value={c.key}>{c.shown.name}</option>)}</optgroup>}
      <option value="custom">Custom technology name</option>
    </select>
    {t.pack === 'custom' && <CustomName node={node} value={t.product ?? ''} />}
    <div className="technology-summary"><ProductIcon s={shown} /><span>{shown.name}{(shown.what ?? shown.licence) && <small className="muted">{shown.what ?? shown.licence}</small>}</span></div>
    <small className="muted">Applies to this block. Other technologies stay as you chose them.</small>
  </div>;
}

function CustomName({ node, value }: { node: DNode; value: string }) {
  const [draft, setDraft] = useState(value);
  const update = useEditor((s) => s.update);
  useEffect(() => setDraft(value), [node.id, value]);
  return <label className="custom-tech">Technology name<input className="input" aria-label="Custom technology name" value={draft} maxLength={60}
    onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    onBlur={() => { const name = draft.trim(); if (name) update(node.id, { technology: { pack: 'custom', product: name } }); else setDraft(value); }} /></label>;
}
