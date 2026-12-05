import { parseLab, parseLabText, type Lab } from '@archboard/engine';
import { useSim } from '../sim/store.ts';
import { useEditor } from '../state/store.ts';

export function startLocalLab(lab: Lab) {
  const editor = useEditor.getState();
  editor.load(lab.start);
  useSim.getState().setLab(lab);
  editor.setMode('simulate');
}

export function openLabText(text: string) {
  const parsed = parseLabText(text);
  if (parsed.ok) startLocalLab(parsed.lab);
  else useEditor.getState().setNotice({ kind: 'bad', title: 'The lab could not be opened.', lines: parsed.errors.slice(0, 6) });
}

export async function openReferenceLab() {
  try {
    const { default: definition } = await import('../../../../challenges/labs/survive-a-zone.lab.json');
    const parsed = parseLab(definition);
    if (parsed.ok) startLocalLab(parsed.lab);
    else useEditor.getState().setNotice({ kind: 'bad', title: 'The reference lab is invalid.', lines: parsed.errors.slice(0, 6) });
  } catch {
    useEditor.getState().setNotice({ kind: 'bad', title: 'The reference lab could not be opened.', lines: ['Try opening the lab again.'] });
  }
}
