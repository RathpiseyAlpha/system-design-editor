import { expect, it } from 'vitest';
import { applyText, emptyDiagram } from '@archboard/engine';
import { HOME_EXAMPLE } from './example.ts';

it('the landing page example can be pasted into the real diagram-as-code editor', () => {
  const r = applyText(emptyDiagram(), HOME_EXAMPLE);
  expect(r.ok).toBe(true);
  if (!r.ok) return;
  expect(r.diagram.nodes).toHaveLength(5);
  expect(r.diagram.edges).toHaveLength(4);
});
