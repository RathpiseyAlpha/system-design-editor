// The SVG parts of the canvas: pills, icon stickers, blocks, zones and connections. Ported from design/design-system.html.
import { memo, useId, type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { roleInfo, type DNode, type DZone, type NodeTick } from '@archboard/engine';
import { showNode, zoneLabel, type PackId, type Shown } from '../catalog/packs.ts';
import { P, IX, IY, RB, STK, SHAPES, FLAT, FLAT_CELL, ISO_REPLICA_SCALE, isCyl, f, pts, rounded, pillWidth, type Pt } from './geometry.ts';
import { CHIP, dotRoom, linePath, PLATE_H, PLATE_ICON, PLATE_PAD, together, trafficRuns, type LineShape, type Plate } from './lines.ts';

const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
const cssVar = (name: string, value: string) => ({ [name]: value }) as CSSProperties;

export function Pill({ x, y, text, sub, icon, kind }: { x: number; y: number; text: string; sub?: string; icon?: string | null; kind?: 'warn' | 'bad' | 'ok' }) {
  const id = useId();
  const w = pillWidth(text, sub, Boolean(icon)), h = 22, x0 = x - w / 2, ic = icon ? 20 : 0;
  return (
    <g className={`pill${kind ? ' ' + kind : ''}`}>
      <rect className="shadow" x={f(x0 + 2)} y={f(y - h / 2 + 2)} width={f(w)} height={h} rx={11} />
      <rect className="face" x={f(x0)} y={f(y - h / 2)} width={f(w)} height={h} rx={11} />
      {icon && (
        <>
          <clipPath id={id}><rect x={f(x0 + 5)} y={f(y - 8)} width={16} height={16} rx={4} /></clipPath>
          <image href={icon} clipPath={`url(#${id})`} x={f(x0 + 5)} y={f(y - 8)} width={16} height={16} />
        </>
      )}
      <text x={f(x + ic / 2)} y={f(y + 0.5)}>
        {text}
        {sub && <tspan className="k">{`  ${sub}`}</tspan>}
      </text>
    </g>
  );
}

/** The light label on a block's top face: an AWS icon fills it (rounded corners), a logo sits inset, else a line icon. */
export function Sticker({ x, y, s }: { x: number; y: number; s: Shown }) {
  const id = useId();
  const h = STK / 2, x0 = x - h, y0 = y - h;
  return (
    <g className="sticker">
      <rect className="stk-sh" x={f(x0 + 1.5)} y={f(y0 + 1.5)} width={STK} height={STK} rx={7} />
      <rect className="stk" x={f(x0)} y={f(y0)} width={STK} height={STK} rx={7} />
      {s.kind === 'aws' && s.icon ? (
        <>
          <clipPath id={id}><rect x={f(x0)} y={f(y0)} width={STK} height={STK} rx={7} /></clipPath>
          <image href={s.icon} clipPath={`url(#${id})`} x={f(x0)} y={f(y0)} width={STK} height={STK} preserveAspectRatio="xMidYMid slice" />
          <rect className="stk-ring" x={f(x0)} y={f(y0)} width={STK} height={STK} rx={7} />
        </>
      ) : s.icon ? (
        <image href={s.icon} x={f(x0 + 5)} y={f(y0 + 5)} width={STK - 10} height={STK - 10} preserveAspectRatio="xMidYMid meet" />
      ) : (
        <use className="stk-line" href={`#i-${s.line}`} x={f(x - 9)} y={f(y - 9)} width={18} height={18} />
      )}
    </g>
  );
}

/**
 * The front of a rack server, drawn on the two visible faces of a box: grooves between three rack units, and in each unit
 * a status light and a drive bay on the left face and a vent slot on the right face. A point on a face is found by how far
 * along its bottom edge it is (t, 0 at the outer corner, 1 at the front corner) and how high above the ground (h).
 */
function ServerFront({ a, b, cx, cy, H }: { a: number; b: number; cx: number; cy: number; H: number }) {
  const UNITS = 3;
  const onLeft = (t: number, h: number): Pt => [cx - a + t * a, cy + t * b - h];
  const onRight = (t: number, h: number): Pt => [cx + a - t * a, cy + t * b - h];
  const out: ReactNode[] = [];
  for (let k = 1; k < UNITS; k++) {
    const h = (H * k) / UNITS;
    out.push(<polyline key={`g${k}`} className="groove" points={pts([onLeft(0, h), onLeft(1, h), onRight(0, h)])} />);
  }
  for (let i = 0; i < UNITS; i++) {
    const h = (H * (i + 0.5)) / UNITS;
    const [lx, ly] = onLeft(0.12, h);
    out.push(
      <ellipse key={`l${i}`} className="led" cx={f(lx)} cy={f(ly)} rx={2.3} ry={2.3} />,
      <polyline key={`d${i}`} className="bay" points={pts([onLeft(0.2, h), onLeft(0.36, h)])} />,
      <polyline key={`v${i}`} className="vent" points={pts([onRight(0.14, h + 2), onRight(0.4, h + 2)])} />,
      <polyline key={`w${i}`} className="vent" points={pts([onRight(0.14, h - 2), onRight(0.4, h - 2)])} />,
    );
  }
  return <>{out}</>;
}

interface BlockProps {
  node: DNode;
  look?: 'drafting' | 'stress-lab' | 'transit-map';
  pack: PackId;
  selected: boolean;
  traced?: boolean;
  /** Seen from above (the flat view): a card with a hard shadow instead of a solid. */
  flat?: boolean;
  onPointerDown?: (e: PointerEvent<SVGGElement>, id: string) => void;
  onKeyDown?: (e: KeyboardEvent<SVGGElement>, id: string) => void;
  /** Simulate mode: this second's utilisation (0.83 is 83 %) and whether the block is switched off. */
  load?: Pick<NodeTick, 'util' | 'failed' | 'scaling'>;
}

/** Load status (SPEC 13.1): ok under 70 %, warn from 70 %, bad from 100 %; the label says it in words as well as colour. */
function loadStatus(load: BlockProps['load']): { st: 'ok' | 'warn' | 'bad'; text: string | null } | null {
  if (!load || load.failed) return null;
  const u = load.util, p = Math.round(u * 100);
  return u >= 1 ? { st: 'bad', text: `Over capacity ${p}%` } : u >= 0.7 ? { st: 'warn', text: `Busy ${p}%` } : { st: 'ok', text: null };
}

/** How much a block has grown by vertical scaling. */
function growthOf(load: BlockProps['load'], flat?: boolean): { size: number; scaleX: number; scaleY: number } {
  const size = load?.scaling?.mode === 'vertical' ? load.scaling.size : 1, growth = Math.min(0.52, 0.24 * Math.log2(size));
  return { size, scaleX: 1 + growth * (flat ? 0.65 : 0.32), scaleY: 1 + growth };
}
function scaleText(load: BlockProps['load']): string {
  const s = load?.scaling;
  if (!s) return '';
  return s.mode === 'vertical' ? `${s.size}× capacity${s.warming ? ` · +${s.warming}× warming` : ''}` : `${s.ready} ready${s.warming ? ` · +${s.warming} warming` : ''}`;
}

/** The half width and height of a block's top face, or of its card seen from above, in pixels. */
function faceOf(n: DNode, flat?: boolean): { a: number; b: number; H: number } {
  const sh = SHAPES[roleInfo(n.role).shape];
  if (flat) { const hs = (isCyl(sh) ? sh.r : sh.s) * FLAT_CELL; return { a: hs, b: hs, H: 0 }; }
  const k = isCyl(sh) ? Math.SQRT2 * sh.r : 2 * sh.s;
  return { a: k * IX, b: k * IY, H: sh.h };
}

/** What Simulate says above a block (Busy, Over capacity, Off, its capacity), in a layer of its own so no line covers it. */
export function BlockSigns({ node: n, flat, load }: { node: DNode; flat?: boolean; load: NonNullable<BlockProps['load']> }) {
  const status = loadStatus(load), scale = scaleText(load);
  if (!status?.text && !load.failed && !scale) return null;
  const [cx, cy] = flat ? FLAT.P(n.x, n.y) : P(n.x, n.y), { b, H } = faceOf(n, flat);
  const top = cy - (H + b) * growthOf(load, flat).scaleY;
  return (
    <g className="blk signs" data-signs={n.id} aria-hidden="true">
      {status?.text && <Pill x={cx} y={top - 16} text={status.text} kind={status.st === 'bad' ? 'bad' : 'warn'} />}
      {load.failed && <Pill x={cx} y={top - 16} text="Off" kind="bad" />}
      {scale && <g className="scale-badge" data-scaling={load.scaling?.mode}>
        <Pill x={cx} y={top - (status?.text || load.failed ? 41 : 17)} text={scale} kind={load.scaling?.warming ? 'warn' : undefined} />
      </g>}
    </g>
  );
}

/** The two handles on a selected block that a connection is drawn from, above the lines that end at the block. */
export function Ports({ node: n, flat, onPointerDown }: { node: DNode; flat?: boolean; onPointerDown: (e: PointerEvent<SVGGElement>, id: string) => void }) {
  const [cx, cy] = flat ? FLAT.P(n.x, n.y) : P(n.x, n.y), { a, H } = faceOf(n, flat);
  return (
    <g onPointerDown={(e) => onPointerDown(e, n.id)}>
      {[cx - a, cx + a].map((x) => <rect key={x} className="port" data-port={n.id} x={f(x - 6)} y={f(cy - H / 2 - 6)} width={12} height={12} rx={2.5}><title>Drag to another block to connect</title></rect>)}
    </g>
  );
}

/** One block standing on its ground cell. Pointer events on the group: painter's order decides which block is on top. */
export const Block = memo(function Block({ node: n, pack, selected, traced, flat, onPointerDown, onKeyDown, load, look }: BlockProps) {
  const clipId = useId();
  const r = roleInfo(n.role), sh = SHAPES[r.shape], sv = showNode(n, pack);
  const [cx, cy] = flat ? FLAT.P(n.x, n.y) : P(n.x, n.y), H = sh.h, ty = cy - H;
  const parts: ReactNode[] = [];
  let labelY: number, topY: number;
  const status = loadStatus(load), fill = status ? Math.min(load!.util, 1) : 0;
  const off = !!load?.failed;
  const scaling = load?.scaling;
  const { size, scaleX, scaleY } = growthOf(load, flat);
  const sy = (y: number) => cy + (y - cy) * scaleY;
  const body = (children: ReactNode) => scaling?.mode === 'vertical'
    ? <g className="scale-body" style={{ transformOrigin: `${cx}px ${cy}px`, transform: `scale(${scaleX},${scaleY})` }} data-capacity-size={size}>{children}</g>
    : children;
  const scaleLabel = scaleText(load);
  const details = (top: number, nameAt: number) => <>
    {look === 'stress-lab' && load && r.category !== 'client' &&
      <g className={`stress-gauge ${off ? 'bad' : status?.st ?? ''}`} aria-hidden="true">
        <rect x={cx - 19} y={top - 7} width={38} height={5} />
        <rect className="gauge-fill" x={cx - 19} y={top - 7} width={38 * fill} height={5} />
        <path d={`M${cx - 9} ${top - 7}v5m9 -5v5m9 -5v5`} />
        {status?.st === 'bad' && <path className="stress-crack" d={`M${cx + 19} ${top + 2}l5 5l-4 4l7 7`} />}
      </g>}
    {look === 'transit-map' && r.shape !== 'plate' && <g className="station-sign" aria-hidden="true">
      <path d={`M${cx - 36} ${nameAt + 15}v9h72v-9`} />
      <rect x={cx - 48} y={nameAt - 12} width={96} height={31} rx={4} />
    </g>}
  </>;

  if (flat) {
    // A card the size of the block's footprint (a disc for stores), with the neo-brutalist hard shadow. Servers keep their
    // dark face and show three status lights; the sticker sits in the middle, the name and kind under the card.
    const hs = (isCyl(sh) ? sh.r : sh.s) * FLAT_CELL;
    const shape = (cls: string, grow = 0, dx = 0) =>
      isCyl(sh) ? <circle className={cls} cx={f(cx + dx)} cy={f(cy + dx)} r={f(hs + grow)} />
        : <rect className={cls} x={f(cx - hs - grow + dx)} y={f(cy - hs - grow + dx)} width={f(2 * (hs + grow))} height={f(2 * (hs + grow))} rx={10 + grow} />;
    if (selected) parts.push(<g key="halo">{shape('halo', 2)}</g>);
    parts.push(<g key="sh">{shape('f-shadow', 0, 4)}</g>, <g key="face">{shape('left')}</g>);
    if (fill > 0) {
      const fh = 2 * hs * fill;
      parts.push(<clipPath key="fc" id={clipId}>{shape('')}</clipPath>, <rect key="load" className={`load ${status!.st}`} clipPath={`url(#${clipId})`} x={f(cx - hs)} y={f(cy + hs - fh)} width={f(2 * hs)} height={f(fh)} />);
    }
    parts.push(<g key="ol">{shape('ol')}</g>);
    if (isCyl(sh)) parts.push(<circle key="ring" className="ol thin" cx={f(cx)} cy={f(cy)} r={f(hs - 8)} />);
    if (r.shape === 'server') for (let i = 0; i < 3; i++) parts.push(<circle key={`led${i}`} className="led" cx={f(cx - hs + 12 + i * 9)} cy={f(cy + hs - 11)} r={2.6} />);
    labelY = sy(cy + hs) + 17;
    return (
      <g
        className={`blk flat${r.shape === 'server' ? ' server' : ''}${off ? ' off' : ''}${traced ? ' trace-node' : ''}`}
        data-trace-node={traced ? n.id : undefined}
        style={cssVar('--c', r.shape === 'server' ? 'var(--server)' : `var(--cat-${r.category})`)}
        data-block={n.id}
        tabIndex={0}
        role="button"
        aria-label={`${n.label}, ${r.name}${sv.name !== r.name ? `, shown as ${sv.name}` : ''}${scaleLabel ? `, ${scaleLabel}` : ''}`}
        aria-pressed={selected}
        onPointerDown={onPointerDown ? (e) => onPointerDown(e, n.id) : undefined}
        onKeyDown={onKeyDown ? (e) => onKeyDown(e, n.id) : undefined}
      >
        {body(parts)}
        <Sticker x={cx} y={r.shape === 'server' ? cy - 4 : cy} s={sv} />
        {details(sy(cy - hs), labelY)}
        <text className="name" x={f(cx)} y={f(labelY)}>{clip(n.label, 16)}</text>
        <text className="sub" x={f(cx)} y={f(labelY + 14)}>{clip(sv.short, 16)}</text>
      </g>
    );
  }

  if (isCyl(sh)) {
    const rx = Math.SQRT2 * sh.r * IX, ry = Math.SQRT2 * sh.r * IY;
    const side = `M${f(cx - rx)} ${f(ty)} L${f(cx - rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 0 0 ${f(cx + rx)} ${f(cy)} L${f(cx + rx)} ${f(ty)}`;
    if (selected) parts.push(<path key="halo" className="halo" d={`${side} A${f(rx)} ${f(ry)} 0 0 0 ${f(cx - rx)} ${f(ty)}`} />);
    parts.push(
      <path key="l" className="left" d={`${side} Z`} />,
      <path key="r" className="right" d={`M${f(cx)} ${f(ty + ry)} L${f(cx)} ${f(cy + ry)} A${f(rx)} ${f(ry)} 0 0 0 ${f(cx + rx)} ${f(cy)} L${f(cx + rx)} ${f(ty)} Z`} />,
      <ellipse key="t" className="top" cx={f(cx)} cy={f(ty)} rx={f(rx)} ry={f(ry)} />,
      ...(fill > 0 ? [<path key="load" className={`load ${status!.st}`} d={`M${f(cx - rx)} ${f(cy - H * fill)} L${f(cx - rx)} ${f(cy)} A${f(rx)} ${f(ry)} 0 0 0 ${f(cx + rx)} ${f(cy)} L${f(cx + rx)} ${f(cy - H * fill)} A${f(rx)} ${f(ry)} 0 0 1 ${f(cx - rx)} ${f(cy - H * fill)} Z`} />] : []),
      <path key="band" className="ol thin" d={`M${f(cx - rx)} ${f(ty + H * 0.5)} A${f(rx)} ${f(ry)} 0 0 0 ${f(cx + rx)} ${f(ty + H * 0.5)}`} />,
      <path key="ol" className="ol" d={side} />,
      <ellipse key="olt" className="ol" cx={f(cx)} cy={f(ty)} rx={f(rx)} ry={f(ry)} />,
    );
    labelY = ty + ry + 17;
    topY = ty - ry;
  } else {
    const a = 2 * sh.s * IX, b = 2 * sh.s * IY;
    const T = (dx: number, dy: number): Pt => [cx + dx, ty + dy], C = (dx: number, dy: number): Pt => [cx + dx, cy + dy];
    const hull = rounded([T(0, -b), T(a, 0), C(a, 0), C(0, b), C(-a, 0), T(-a, 0)], RB);
    if (selected) parts.push(<path key="halo" className="halo" d={hull} />);
    parts.push(
      <clipPath key="cp" id={clipId}><path d={hull} /></clipPath>,
      <path key="l" className="left" d={hull} />,
      <g key="faces" clipPath={`url(#${clipId})`}>
        <polygon className="right" points={pts([T(0, b), T(a + 2, 0), C(a + 2, 0), C(0, b + 2)])} />
        <polygon className="top" points={pts([T(0, -b - 2), T(a + 2, 0), T(0, b), T(-a - 2, 0)])} />
        {r.shape === 'server' && <ServerFront a={a} b={b} cx={cx} cy={cy} H={H} />}
        {fill > 0 && (
          <>
            <polygon className={`load ${status!.st}`} points={pts([C(-a - 2, 2), C(0, b + 2), C(0, b - H * fill), C(-a - 2, -H * fill)])} />
            <polygon className={`load ${status!.st}`} points={pts([C(0, b + 2), C(a + 2, 2), C(a + 2, -H * fill), C(0, b - H * fill)])} />
          </>
        )}
      </g>,
      <path key="ol" className="ol" d={hull} />,
      <polyline key="edge" className="ol" points={pts([T(-a + 1.2, 0), T(0, b), T(a - 1.2, 0)])} />,
      <line key="v" className="ol" x1={f(cx)} y1={f(ty + b)} x2={f(cx)} y2={f(cy + b - 1.2)} />,
    );
    labelY = ty + b + 13;
    topY = ty - b;
  }

  const plate = r.shape === 'plate';
  const plateB = plate && !isCyl(sh) ? 2 * sh.s * IY : 0;
  labelY = sy(labelY);
  return (
    <g
      className={`blk${r.shape === 'server' ? ' server' : ''}${off ? ' off' : ''}${traced ? ' trace-node' : ''}`}
      data-trace-node={traced ? n.id : undefined}
      style={cssVar('--c', r.shape === 'server' ? 'var(--server)' : `var(--cat-${r.category})`)}
      data-block={n.id}
      tabIndex={0}
      role="button"
      aria-label={`${n.label}, ${r.name}${sv.name !== r.name ? `, shown as ${sv.name}` : ''}${scaleLabel ? `, ${scaleLabel}` : ''}`}
      aria-pressed={selected}
      onPointerDown={onPointerDown ? (e) => onPointerDown(e, n.id) : undefined}
      onKeyDown={onKeyDown ? (e) => onKeyDown(e, n.id) : undefined}
    >
      {body(parts)}
      <Sticker x={cx} y={sy(ty)} s={sv} />
      {details(sy(topY), labelY)}
      {plate ? (
        <Pill x={cx} y={cy + plateB + 20} text={clip(n.label, 16)} />
      ) : (
        <>
          <text className="name" x={f(cx)} y={f(labelY)}>{clip(n.label, 13)}</text>
          <text className="sub" x={f(cx)} y={f(labelY + 14)}>{clip(sv.short, 14)}</text>
        </>
      )}
    </g>
  );
});

export function PoolReplica({ at: [x, y], flat, state, owner, zone }: { at: Pt; flat: boolean; state: 'ready' | 'warming' | 'empty'; owner: string; zone?: string }) {
  return <g transform={`translate(${f(x)} ${f(y)}) scale(${flat ? 1 : ISO_REPLICA_SCALE})`} className="pool-replica-anchor" aria-hidden="true">
    <g className={`pool-replica ${state}`} data-replica-owner={owner} data-replica-state={state} data-replica-zone={zone}>
      {flat ? <rect x={-16} y={-16} width={32} height={32} rx={4} /> : <>
        <path className="replica-face" d="M-24 -20L0 -34L24 -20V-2L0 12L-24 -2Z" />
        <path className="replica-roof" d="M-24 -20L0 -34L24 -20L0 -6Z" />
        <path className="replica-seam" d="M0 -6V12" />
      </>}
      <circle cx={0} cy={flat ? 0 : -20} r={3} />
    </g>
  </g>;
}

/** The colour of a zone's border and nameplate, by its kind. */
const tagOf = (z: DZone): string => `var(--tag-${z.kind === 'network' ? 'vpc' : z.kind === 'region' ? 'region' : z.kind === 'subnet' ? (z.access === 'public' ? 'public' : 'private') : 'zone'})`;

/** A zone: networks and regions are raised plates; subnets, failure zones and groups are dashed areas on the ground. */
export function ZoneShape({ z, selected, flat, off }: { z: DZone; selected?: boolean; flat?: boolean; off?: boolean }) {
  const c: Pt[] = [P(z.x, z.y), P(z.x + z.w, z.y), P(z.x + z.w, z.y + z.h), P(z.x, z.y + z.h)];
  const plate = z.kind === 'network' || z.kind === 'region';
  const v = z.kind === 'network' ? '--zone-vpc' : z.kind === 'region' || z.kind === 'zone' ? '--zone-region' : z.access === 'public' ? '--zone-public' : '--zone-private';
  const style = { ...cssVar('--z', `var(${v})`), ...cssVar('--tag', tagOf(z)) }, dash = ` dash${z.kind === 'subnet' ? ' fine' : ''}`;
  if (flat) {
    // From above: a rounded area; networks and regions solid with a hard shadow, the others dashed on the ground.
    const [x0, y0] = FLAT.P(z.x, z.y), [x1, y1] = FLAT.P(z.x + z.w, z.y + z.h), w = f(x1 - x0), h = f(y1 - y0);
    return (
      <g className={`zone flat${selected ? ' selected' : ''}${off ? ' off' : ''}`} style={style} data-zone={z.id}>
        {plate && <rect className="z-side" x={f(x0 + 5)} y={f(y0 + 5)} width={w} height={h} rx={12} />}
        <rect className="z-top" x={f(x0)} y={f(y0)} width={w} height={h} rx={12} />
        <rect className={`z-ol${plate ? '' : dash}`} x={f(x0)} y={f(y0)} width={w} height={h} rx={12} />
      </g>
    );
  }
  if (!plate) {
    return (
      <g className={`zone${selected ? ' selected' : ''}${off ? ' off' : ''}`} style={style} data-zone={z.id}>
        <polygon className="z-top" points={pts(c)} />
        <polygon className={`z-ol${dash}`} points={pts(c)} />
      </g>
    );
  }
  const t = 10, d = (p: Pt): Pt => [p[0], p[1] + t];
  return (
    <g className={`zone${selected ? ' selected' : ''}${off ? ' off' : ''}`} style={style} data-zone={z.id}>
      <polygon className="z-side" points={pts([c[3]!, c[2]!, d(c[2]!), d(c[3]!)])} />
      <polygon className="z-side z-side-r" points={pts([c[2]!, c[1]!, d(c[1]!), d(c[2]!)])} />
      <polygon className="z-top" points={pts(c)} />
      <polygon className="z-ol" points={pts([c[0]!, c[1]!, d(c[1]!), d(c[2]!), d(c[3]!), c[3]!])} />
      <polyline className="z-ol" points={pts([c[3]!, c[2]!, c[1]!])} />
    </g>
  );
}

/**
 * The zone's nameplate, which is also its handle: drag it to move the zone with everything inside. It lies along the zone's
 * own front edge (decision 65). The words lean with the edge; the icon stands upright on its sticker, as everywhere.
 */
export function ZonePlate({ z, plate, pack, onPointerDown, onKeyDown, down }: { z: DZone; plate: Plate; pack: PackId; onPointerDown?: (e: PointerEvent<SVGGElement>, id: string) => void; onKeyDown?: (e: KeyboardEvent<SVGGElement>, id: string) => void; down?: boolean }) {
  const id = useId();
  const { kind, icon } = zoneLabel(z.kind, z.access, pack, z.technology);
  const [x, y] = plate.at, lean = plate.slope ? 0.866 : 1, ix = x + 10.5 * lean, iy = y + 5.25 * plate.slope + PLATE_H / 2;
  return (
    <g className="tab-handle plate" style={cssVar('--tag', tagOf(z))} data-zone-tab={z.id} tabIndex={0} role="button" aria-label={`${z.label}, ${kind}${down ? ', down' : ''}`}
      onPointerDown={onPointerDown ? (e) => onPointerDown(e, z.id) : undefined} onKeyDown={onKeyDown ? (e) => onKeyDown(e, z.id) : undefined}>
      <title>{`${z.label}, ${kind}. Drag, or use the arrow keys, to move it and everything inside it. Shift and arrows change its size.`}</title>
      <g className={`pill${down ? ' bad' : ''}`}>
        <g transform={`matrix(${lean} ${plate.slope / 2} 0 1 ${f(x)} ${f(y)})`}>
          <rect className="face" width={plate.w} height={PLATE_H} rx={2} />
          <text x={icon ? PLATE_ICON : PLATE_PAD} y={PLATE_H / 2 + 0.5}>
            {plate.name}
            {plate.sub && <tspan className="k" dx={6}>{plate.sub}</tspan>}
          </text>
        </g>
        {icon && (
          <>
            <rect className="plate-icon" x={f(ix - 7.5)} y={f(iy - 7.5)} width={15} height={15} rx={3} />
            <clipPath id={id}><rect x={f(ix - 6.5)} y={f(iy - 6.5)} width={13} height={13} rx={2} /></clipPath>
            <image href={icon} clipPath={`url(#${id})`} x={f(ix - 6.5)} y={f(iy - 6.5)} width={13} height={13} />
          </>
        )}
      </g>
    </g>
  );
}

/** The resize handle at a selected zone's far corner. */
export function ZoneResize({ z, flat, onPointerDown }: { z: DZone; flat?: boolean; onPointerDown: (e: PointerEvent<SVGGElement>, id: string) => void }) {
  const [x, y] = (flat ? FLAT.P : P)(z.x + z.w, z.y + z.h);
  return (
    <g className="resize-handle" data-handle={z.id} onPointerDown={(e) => onPointerDown(e, z.id)}>
      <title>Drag to resize {z.label}</title>
      {flat ? <rect x={f(x - 8)} y={f(y - 8)} width={16} height={16} rx={3} /> : <polygon points={pts([[x, y - 9], [x + 15, y], [x, y + 9], [x - 15, y]])} />}
    </g>
  );
}

/** The point a fraction of the way along what can be seen of a line (for still traffic dots). */
function along(runs: Pt[][], t: number): Pt {
  const segs = runs.flatMap((run) => run.slice(1).map((q, i) => ({ p: run[i]!, q, l: Math.hypot(q[0] - run[i]![0], q[1] - run[i]![1]) })));
  let left = segs.reduce((a, s) => a + s.l, 0) * t;
  for (const { p, q, l } of segs) {
    if (left <= l) { const k = l ? left / l : 0; return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k]; }
    left -= l;
  }
  return segs[segs.length - 1]?.q ?? [0, 0];
}
/** Does the person ask for less motion? Read by whoever draws the scene, so that a change of the setting draws the dots again. */
export const stillDots = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export interface LineState {
  selected?: boolean;
  traced?: boolean;
  /** Simulate mode: the traffic it carries; dead when it is cut or leads into something switched off. */
  traffic?: { rate: number; dead: boolean };
  /** Not part of the flow being simulated. */
  excluded?: boolean;
}

const KIND_WORDS = { request: 'request', async: 'async message', data: 'data flow' };

/** The visible shape of one line, in its colour: the line itself, its arrowhead, and a round arrow when it needs one. */
function LineBody({ shape, d, kind, dead }: { shape: { head: Pt[] | null; chip: LineShape['chip'] | undefined; foot: Pt | null }; d: string; kind: string; dead?: boolean }) {
  const { head, chip, foot } = shape;
  return (
    <>
      {d && <path className={`wire${dead ? ' dead' : ''}`} data-kind={kind} d={d} />}
      {foot && <ellipse className="wire-head" cx={f(foot[0])} cy={f(foot[1])} rx={4.5} ry={2.7} />}
      {head && <polygon className="wire-head" points={pts(head)} />}
      {chip && (
        <g className="chip" transform={`translate(${f(chip.at[0])} ${f(chip.at[1])})`}>
          <circle className="chip-case" r={CHIP} />
          <circle className="chip-face" r={CHIP - 2.5} />
          <path className="chip-arrow" transform={`rotate(${chip.angle})`} d="M-5 0H3M-0.5 -4L3.8 0L-0.5 4" />
        </g>
      )}
    </>
  );
}

/**
 * The lines that leave one block (decision 65). They share a trunk until they part, so all their edges in the paper's colour
 * are painted first, then the lines, then what must stay on top: the line that is selected or traced, and the traffic.
 */
interface LineGroupProps { lines: LineShape[]; stateOf: (l: LineShape) => LineState; transit?: boolean; still: boolean; onKeyDown?: (e: KeyboardEvent<SVGGElement>, id: string) => void }
/** What a group shows, as text: while a block is dragged, the lines that did not change are not drawn again. */
const looksOf = ({ lines, stateOf }: LineGroupProps): string => JSON.stringify(lines.map((l) => [l.id, l.edge.kind, l.line.from.label, l.line.to.label, l.line.path, l.runs, l.head, l.chip, l.hit, stateOf(l)]));
export const LineGroup = memo(function LineGroup({ lines, stateOf, transit, still, onKeyDown }: LineGroupProps) {
  const bend = transit ? 'cut' : 'round';
  const items = lines.map((l) => ({ l, state: stateOf(l) }));
  const drawn = items.map(({ l, state }) => {
    // A dead line that starts together with live ones shows itself only from where it leaves them.
    const cells = state.traffic?.dead ? Math.max(0, ...items.filter((o) => o.l !== l && !o.state.traffic?.dead).map((o) => together(l.line.path, o.l.line.path))) : 0;
    const part = cells ? l.from(cells) : l;
    const shape = { head: part.head, chip: l.chip, foot: cells ? null : l.foot };
    return { l, state, shape, d: linePath(part.runs, bend) };
  });
  return (
    <g className="line-group">
      <g aria-hidden="true">
        {drawn.map(({ l, state, shape, d }) => (
          <g key={l.id} className={`wire-case${state.excluded ? ' excluded' : ''}`}>
            {d && <path d={d} />}
            {shape.head && <polygon points={pts(shape.head)} />}
          </g>
        ))}
      </g>
      {drawn.map(({ l, state, shape, d }) => (
        <g key={l.id} className={`edge${state.selected ? ' selected' : ''}${state.traced ? ' trace-edge' : ''}${state.excluded ? ' excluded' : ''}${state.traffic?.dead ? ' is-dead' : ''}`} data-trace-edge={state.traced ? l.id : undefined} data-edge={l.id} tabIndex={0} role="button"
          aria-label={`Connection from ${l.line.from.label} to ${l.line.to.label}, ${KIND_WORDS[l.edge.kind]}${state.excluded ? ', outside this flow' : ''}`} onKeyDown={onKeyDown ? (e) => onKeyDown(e, l.id) : undefined}>
          <LineBody shape={shape} d={d} kind={l.edge.kind} dead={state.traffic?.dead} />
          {l.hit.length > 0 && <path className="wire-hit" d={linePath(l.hit)} />}
        </g>
      ))}
      {drawn.filter(({ state }) => lines.length > 1 && (state.selected || state.traced)).map(({ l, state, shape, d }) => (
        <g key={l.id} className={`edge-top${state.selected ? ' selected' : ' trace-edge'}${state.traffic?.dead ? ' is-dead' : ''}`} aria-hidden="true"><LineBody shape={shape} d={d} kind={l.edge.kind} dead={state.traffic?.dead} /></g>
      ))}
      {drawn.map(({ l, state, d }) => {
        // Simulate mode: dots move along a connection that carries traffic, more dots for more traffic where there is room,
        // and never over its arrowhead (still under reduced motion). A connection that is cut, or leads into something switched off, carries none.
        const { traffic } = state, runs = trafficRuns(l), way = linePath(runs, bend);
        const dots = d && traffic && !traffic.dead && traffic.rate > 0 ? Math.min(4, dotRoom(runs), 1 + Math.floor(Math.log10(Math.max(1, traffic.rate)))) : 0;
        if (!dots) return null;
        return (
          <g key={l.id} data-dots={l.id} aria-hidden="true">
            {Array.from({ length: dots }, (_, i) => {
              const [x, y] = still ? along(runs, (i + 0.5) / dots) : [0, 0], begin = `${(-1.6 * i) / dots}s`;
              if (transit) return <rect key={i} className="dot train" x={x - 8} y={y - 4} width={16} height={8} rx={2}>{!still && <animateMotion rotate="auto" dur="1.6s" repeatCount="indefinite" begin={begin} path={way} />}</rect>;
              return <circle key={i} className="dot" cx={f(x)} cy={f(y)} r={4}>{!still && <animateMotion dur="1.6s" repeatCount="indefinite" begin={begin} path={way} />}</circle>;
            })}
          </g>
        );
      })}
    </g>
  );
}, (a, b) => a.transit === b.transit && a.still === b.still && a.onKeyDown === b.onKeyDown && looksOf(a) === looksOf(b));

/** Lines grouped by the block they leave, in the order of the file. */
export function bySource(lines: LineShape[]): LineShape[][] {
  const groups = new Map<string, LineShape[]>();
  for (const l of lines) groups.set(l.edge.from, [...(groups.get(l.edge.from) ?? []), l]);
  return [...groups.values()];
}
