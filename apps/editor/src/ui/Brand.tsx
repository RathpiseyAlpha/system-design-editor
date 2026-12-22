/** The same compute-block mark in the editor, home and sign-in pages. The browser tab shows it too: icon.svg and icon.png. */
export function Mark() {
  return <svg className="brand-mark" viewBox="-36 -40 72 80" aria-hidden="true">
    <g className="blk" style={{ ['--c' as string]: 'var(--cat-compute)' }}>
      <polygon className="left" points="-31,-18 0,0 0,36 -31,18" />
      <polygon className="right" points="0,0 31,-18 31,18 0,36" />
      <polygon className="top" points="0,-36 31,-18 0,0 -31,-18" />
      <path className="ol" d="M0 -36 L31 -18 L31 18 L0 36 L-31 18 L-31 -18 Z M-31 -18 L0 0 L31 -18 M0 0 L0 36" />
    </g>
  </svg>;
}
