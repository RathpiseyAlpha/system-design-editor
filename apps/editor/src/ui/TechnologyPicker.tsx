import { useEffect, useId, useState } from 'react';
import type { DNode } from '@archboard/engine';
import { nodeTechnology, showNode, technologyChoices, technologyKey, type PackId } from '../catalog/packs.ts';
import { useEditor } from '../state/store.ts';
import { ProductIcon } from './Icon.tsx';

/** Change one block's technology without changing its role or its neighbors. */
export function TechnologyPicker({ node, fallback = 'generic' }: { node: DNode; fallback?: PackId }) {
  const id = useId(), t = nodeTechnology(node, fallback), choices = technologyChoices(node.role);
  const key = technologyKey(t), known = key === 'custom' || choices.some((c) => c.key === key);
  const update = useEditor((s) => s.update), shown = showNode(node, fallback);
  return <div className="field technology-field">
    <label className="lbl" htmlFor={id}>Technology</label>
    <select id={id} className="input select" aria-label="Block technology" value={key} onChange={(e) => {
      const value = e.target.value;
      const technology = value === 'custom' ? { pack: 'custom' as const, product: shown.name } : choices.find((c) => c.key === value)?.technology;
      if (technology) update(node.id, { technology });
    }}>
      {!known && <option value={key}>Current: {shown.name} (not in this catalog)</option>}
      <option value="generic">Generic: {choices[0]!.shown.name}</option>
      {choices.some((c) => c.key === 'aws') && <optgroup label="AWS">{choices.filter((c) => c.key === 'aws').map((c) => <option key={c.key} value={c.key}>{c.shown.name}</option>)}</optgroup>}
      {choices.some((c) => c.technology.pack === 'oss') && <optgroup label="Open source">{choices.filter((c) => c.technology.pack === 'oss').map((c) => <option key={c.key} value={c.key}>{c.shown.name}</option>)}</optgroup>}
      <option value="custom">Custom technology name</option>
    </select>
    {t.pack === 'custom' && <CustomName node={node} value={t.product ?? ''} />}
    <div className="technology-summary"><ProductIcon s={shown} /><span>{shown.name}{shown.licence && <small className="muted">{shown.licence}</small>}</span></div>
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
