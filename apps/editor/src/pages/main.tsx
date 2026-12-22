import { StrictMode, useEffect, useState, type FormEvent, type InputHTMLAttributes, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/fonts.ts';
import '../styles/app.css';
import './pages.css';
import { ROLES, TEMPLATES, emptyDiagram } from '@archboard/engine';
import { canSignIn as offersSignIn, me, devSignIn, passwordReset, passwordSignIn, passwordSignUp, signInUrl, type Me } from '../cloud/api.ts';
import { show, type PackId, type Shown } from '../catalog/packs.ts';
import { applyLook, saveLook, type Look } from '../state/store.ts';
import { Mark } from '../ui/Brand.tsx';
import { Icon, Sprite } from '../ui/Icon.tsx';
import { siteUrl } from '../site.ts';
import { DiagramPreview } from './DiagramPreview.tsx';
import { PROVIDER_MARKS } from './providerMarks.ts';
import { HOME_EXAMPLE } from './example.ts';

const SOURCE = 'https://github.com/RathpiseyAlpha/system-design-editor';
const GUIDE = `${SOURCE}/blob/main/docs/labsite-host.md`;

const authDiagram = {
  ...emptyDiagram(),
  title: 'Your diagrams on two computers',
  nodes: [
    { id: 'a', role: 'client', label: 'Your laptop', x: 0, y: 0 },
    { id: 'b', role: 'relational-db', label: 'My diagrams', x: 5, y: 0 },
    { id: 'c', role: 'client', label: 'Lab computer', x: 10, y: 0 },
  ],
  edges: [
    { id: 'ab', from: 'a', to: 'b', kind: 'request' as const },
    { id: 'bc', from: 'b', to: 'c', kind: 'request' as const },
  ],
};

interface CatalogEntry {
  role: string;
  pack: PackId;
  product?: Record<string, string>;
  label: string;
}

const CATALOG_ROWS: { group: string; items: CatalogEntry[] }[] = [
  {
    group: 'Infrastructure',
    items: [
      { role: 'load-balancer', pack: 'aws', label: 'AWS ELB' },
      { role: 'load-balancer', pack: 'oss', product: { oss: 'nginx' }, label: 'NGINX' },
      { role: 'cdn', pack: 'aws', label: 'CloudFront' },
      { role: 'api-gateway', pack: 'oss', product: { oss: 'kong' }, label: 'Kong' },
    ],
  },
  {
    group: 'Compute',
    items: [
      { role: 'vm', pack: 'aws', label: 'Amazon EC2' },
      { role: 'kubernetes', pack: 'oss', product: { oss: 'kubernetes' }, label: 'Kubernetes' },
      { role: 'function', pack: 'aws', label: 'AWS Lambda' },
      { role: 'containers', pack: 'oss', product: { oss: 'docker' }, label: 'Docker' },
    ],
  },
  {
    group: 'Data & queues',
    items: [
      { role: 'relational-db', pack: 'oss', product: { oss: 'postgresql' }, label: 'PostgreSQL' },
      { role: 'cache', pack: 'oss', product: { oss: 'valkey' }, label: 'Valkey' },
      { role: 'stream', pack: 'oss', product: { oss: 'kafka' }, label: 'Kafka' },
      { role: 'object-storage', pack: 'aws', label: 'Amazon S3' },
    ],
  },
];

const LOOK_CARDS: { id: Look; name: string; desc: string; swatches: [string, string, string] }[] = [
  {
    id: 'drafting',
    name: 'Drafting',
    desc: 'Warm drafting paper, ink outlines, green highlighter, and JetBrains Mono.',
    swatches: ['#F3ECE1', '#B3DA92', '#1E1B17'],
  },
  {
    id: 'stress-lab',
    name: 'Stress Lab',
    desc: 'Cool graph paper, test yellow, Barlow Condensed, live gauges & failure cracks.',
    swatches: ['#EDF0F1', '#FFC530', '#14191D'],
  },
  {
    id: 'transit-map',
    name: 'Transit Map',
    desc: 'Metro signage white, capsule controls, Overpass, station plates & trains.',
    swatches: ['#F5F6F8', '#1D4ED8', '#0F141A'],
  },
];

const TEMPLATE_TAGS: Record<string, string> = {
  'mixed-stack': 'AWS + OSS',
  'three-tier': 'GENERIC',
  microservices: 'MULTI-FLOW · ASYNC',
  'serverless-api': 'SERVERLESS',
  'event-pipeline': 'STREAMING',
  'static-website': 'EDGE',
};

function useAccount() {
  const [account, setAccount] = useState<Me | null>();
  useEffect(() => {
    let active = true;
    void me().then((a) => { if (active) setAccount(a); });
    return () => { active = false; };
  }, []);
  return account;
}

/** The look on the page now: index.html set it before the first paint, and no data-look is Drafting. */
function readInitialLook(): Look {
  const attr = document.documentElement.dataset.look;
  return attr === 'stress-lab' || attr === 'transit-map' ? attr : 'drafting';
}

function ThemeButton() {
  const [dark, setDark] = useState(
    () =>
      document.documentElement.dataset.theme === 'dark' ||
      (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches),
  );
  return (
    <button
      className="home-icon-btn theme-toggle"
      type="button"
      aria-label={`Use ${dark ? 'light' : 'dark'} theme`}
      title={`Switch to ${dark ? 'light' : 'dark'} theme`}
      onClick={() => {
        const theme = dark ? 'light' : 'dark';
        document.documentElement.dataset.theme = theme;
        try {
          localStorage.setItem('archboard:theme', theme);
        } catch {
          /* Theme still works when storage is blocked. */
        }
        setDark(!dark);
      }}
    >
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}

function ProductBadge({ shown }: { shown: Shown }) {
  return (
    <span className={`tech-sq${shown.kind === 'aws' ? ' aws' : ''}`}>
      {shown.icon ? <img src={shown.icon} alt="" /> : <Icon name={shown.line} />}
    </span>
  );
}

function CodeLine({ line, index }: { line: string; index: number }) {
  const trimmed = line.trim();
  const num = String(index + 1).padStart(2, '0');
  const isActive = index === 5;
  if (!trimmed) {
    return (
      <span className="code-line">
        <span className="ln">{num}</span>
        {'\n'}
      </span>
    );
  }
  const connMatch = /^([^>]+?)(>\s*)(.+?)(?:\s+("[^"]+"))?$/.exec(line);
  if (connMatch) {
    return (
      <span className={`code-line${isActive ? ' hl' : ''}`}>
        <span className="ln">{num}</span>
        {connMatch[1]}
        <span className="k">{connMatch[2]}</span>
        {connMatch[3]}
        {connMatch[4] ? (
          <>
            {' '}
            <span className="s">{connMatch[4]}</span>
          </>
        ) : null}
        {'\n'}
      </span>
    );
  }
  const defMatch = /^([^:]+)(:\s*)(.+)$/.exec(line);
  if (defMatch) {
    return (
      <span className="code-line">
        <span className="ln">{num}</span>
        {defMatch[1]}
        {defMatch[2]}
        <span className="k">{defMatch[3]}</span>
        {'\n'}
      </span>
    );
  }
  return (
    <span className="code-line">
      <span className="ln">{num}</span>
      {line}
      {'\n'}
    </span>
  );
}

function TemplateSchematic({ id }: { id: string }) {
  switch (id) {
    case 'mixed-stack':
      return (
        <svg viewBox="0 0 260 80" width="248" height="76" aria-hidden="true">
          <rect x="8" y="28" width="44" height="22" rx="3" fill="var(--cat-network)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="30" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">ELB</text>
          <rect x="92" y="10" width="60" height="24" rx="3" fill="var(--cat-compute)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="122" y="25" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">EC2 ×2</text>
          <rect x="92" y="46" width="60" height="24" rx="3" fill="var(--cat-database)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="122" y="61" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Valkey</text>
          <rect x="190" y="26" width="62" height="26" rx="3" fill="var(--cat-storage)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="221" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Postgres</text>
          <path d="M52 39 H72 V22 H92 M72 39 V58 H92 M152 22 H172 V39 H190 M152 58 H172 V39" fill="none" stroke="var(--edge)" strokeWidth="1.4" />
        </svg>
      );
    case 'three-tier':
      return (
        <svg viewBox="0 0 260 80" width="248" height="76" aria-hidden="true">
          <rect x="10" y="28" width="46" height="22" rx="3" fill="var(--cat-network)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="33" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">LB</text>
          <rect x="94" y="10" width="60" height="24" rx="3" fill="var(--cat-compute)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="124" y="25" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">App 1/2</text>
          <rect x="94" y="46" width="60" height="24" rx="3" fill="var(--cat-database)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="124" y="61" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Cache</text>
          <rect x="192" y="26" width="58" height="26" rx="3" fill="var(--cat-database)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="221" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">SQL DB</text>
          <path d="M56 39 H94 M154 22 H174 V39 H192 M154 58 H174 V39" fill="none" stroke="var(--edge)" strokeWidth="1.4" />
        </svg>
      );
    case 'microservices':
      return (
        <svg viewBox="0 0 260 80" width="248" height="76" aria-hidden="true">
          <rect x="8" y="28" width="48" height="24" rx="3" fill="var(--cat-network)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="32" y="43" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9" fill="var(--ink)">API GW</text>
          <rect x="94" y="6" width="56" height="18" rx="3" fill="var(--cat-compute)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="122" y="18" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9" fill="var(--ink)">Orders</text>
          <rect x="94" y="31" width="56" height="18" rx="3" fill="var(--cat-compute)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="122" y="43" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9" fill="var(--ink)">Catalog</text>
          <rect x="94" y="56" width="56" height="18" rx="3" fill="var(--cat-messaging)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="122" y="68" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9" fill="var(--ink)">Queue</text>
          <rect x="192" y="24" width="60" height="30" rx="3" fill="var(--cat-database)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="222" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9" fill="var(--ink)">3 Stores</text>
          <path d="M56 40 H76 V15 H94 M76 40 H94 M76 40 V65 H94 M150 15 H172 V39 H192 M150 40 H192 M150 65 H172 V39" fill="none" stroke="var(--edge)" strokeWidth="1.4" />
        </svg>
      );
    case 'serverless-api':
      return (
        <svg viewBox="0 0 260 80" width="248" height="76" aria-hidden="true">
          <rect x="10" y="28" width="44" height="22" rx="3" fill="var(--cat-security)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="32" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Auth</text>
          <rect x="74" y="28" width="40" height="22" rx="3" fill="var(--cat-network)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="94" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">GW</text>
          <rect x="134" y="14" width="46" height="22" rx="3" fill="var(--cat-compute)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="157" y="28" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Fn</text>
          <rect x="134" y="44" width="46" height="22" rx="3" fill="var(--cat-storage)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="157" y="58" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Store</text>
          <rect x="200" y="28" width="50" height="22" rx="3" fill="var(--cat-database)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="225" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">NoSQL</text>
          <path d="M54 39 H74 M114 39 H124 V25 H134 M124 39 V55 H134 M180 25 H190 V39 H200" fill="none" stroke="var(--edge)" strokeWidth="1.4" />
        </svg>
      );
    case 'event-pipeline':
      return (
        <svg viewBox="0 0 260 80" width="248" height="76" aria-hidden="true">
          <rect x="10" y="28" width="46" height="22" rx="3" fill="var(--cat-client)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="33" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">IoT</text>
          <rect x="84" y="28" width="60" height="22" rx="3" fill="var(--cat-messaging)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="114" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Stream</text>
          <rect x="176" y="10" width="74" height="22" rx="3" fill="var(--cat-database)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="213" y="24" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9" fill="var(--ink)">Warehouse</text>
          <rect x="176" y="48" width="74" height="22" rx="3" fill="var(--cat-storage)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="213" y="62" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9" fill="var(--ink)">Archive</text>
          <path d="M56 39 H84 M144 39 H162 V21 H176 M162 39 V59 H176" fill="none" stroke="var(--edge)" strokeWidth="1.4" strokeDasharray="4 3" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 260 80" width="248" height="76" aria-hidden="true">
          <rect x="12" y="28" width="48" height="22" rx="3" fill="var(--cat-network)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="36" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">DNS</text>
          <rect x="92" y="28" width="68" height="22" rx="3" fill="var(--cat-network)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="126" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">CDN Edge</text>
          <rect x="192" y="28" width="56" height="22" rx="3" fill="var(--cat-storage)" stroke="var(--edge)" strokeWidth="1.4" />
          <text x="220" y="42" textAnchor="middle" fontFamily="var(--font-mono)" fontSize="9.5" fill="var(--ink)">Origin</text>
          <path d="M60 39 H92 M160 39 H192" fill="none" stroke="var(--edge)" strokeWidth="1.4" />
        </svg>
      );
  }
}

function Header({ account, signin = false }: { account: Me | null | undefined; signin?: boolean }) {
  const canSignIn = offersSignIn(account);
  return (
    <header className="home-top">
      <div className="home-wrap home-top-inner">
        <a className="brand" href={siteUrl()}>
          <Mark />
          Archboard
        </a>
        {!signin && (
          <nav className="home-nav" aria-label="Home page">
            <a href="#sync">Diagram as code</a>
            <a href="#simulator">Simulator</a>
            <a href="#stacks">Technologies</a>
            <a href="#templates">Blueprints</a>
            <a href="#teaching">Course embed</a>
          </nav>
        )}
        <div className="home-actions">
          <ThemeButton />
          {signin ? (
            <a className="btn btn--ghost" href={siteUrl('app/')} aria-label="Back to the editor">
              <Icon name="back" />
              <span className="lbl">Back to the editor</span>
            </a>
          ) : (
            <>
              {account?.user ? (
                <a className="home-nav-link" href={siteUrl('app/?diagrams=1')}>
                  My diagrams
                </a>
              ) : (
                canSignIn && (
                  <a className="home-nav-link" href={siteUrl('signin/')}>
                    Sign in
                  </a>
                )
              )}
              <a className="btn btn--ink" href={siteUrl('app/')}>
                {account?.user ? 'Open editor' : 'Open editor'}
              </a>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function Home() {
  const account = useAccount();
  const canSignIn = offersSignIn(account);
  const [activeLook, setActiveLook] = useState<Look>(readInitialLook);

  const chooseLook = (next: Look) => {
    setActiveLook(next);
    applyLook(next);
    saveLook(next);
  };

  const simEc2 = show('vm', 'aws');
  const simPg = show('relational-db', 'oss', { oss: 'postgresql' });
  const simQueue = show('queue', 'oss', { oss: 'rabbitmq' });
  const simElb = show('load-balancer', 'aws');
  const simValkey = show('cache', 'oss', { oss: 'valkey' });

  const blueprints = TEMPLATES.filter((t) => t.id !== 'blank');
  const codeLines = HOME_EXAMPLE.split('\n');

  return (
    <div className="home">
      <Header account={account} />
      <main id="main">
        {/* Screen 1: Full-Viewport Architectural Drafting Sheet Hero */}
        <section className="hero" aria-labelledby="hero-title">
          <div className="home-wrap hero-main">
            <div className="hero-copy">
              <div>
                <h1 className="display" id="hero-title">
                  Draw the system. Test where it breaks.
                </h1>
                <p className="lede">
                  An isometric architecture editor and failure simulator in your browser. Type services as code or place
                  them on a 3D grid, mix AWS and open-source products, and run traffic spikes or zone outages against
                  the design.
                </p>
                <div className="hero-cta">
                  <a className="btn btn--primary btn--lg" href={siteUrl('app/')}>
                    {account?.user ? 'Open the editor' : 'Start drawing'}
                  </a>
                  <a className="btn btn--lg" href={siteUrl('app/?simulate=1')}>
                    Open simulator
                  </a>
                </div>
              </div>
              <p className="fine hero-note">
                {account?.user ? (
                  <>
                    Signed in as {account.user.name}. Open the editor or{' '}
                    <a href={siteUrl('app/?diagrams=1')}>My diagrams</a> to continue your work.
                  </>
                ) : canSignIn ? (
                  <>
                    Free, MIT open source, and offline-capable. Diagrams stay in your browser unless you{' '}
                    <a href={siteUrl('signin/')}>sign in</a>.
                  </>
                ) : (
                  'Free, MIT open source, and offline-capable. Diagrams stay in your browser.'
                )}
              </p>
            </div>

            <figure className="hero-plate">
              <div className="hero-canvas">
                <DiagramPreview look={activeLook} />
              </div>
              <figcaption className="plate-stamp">
                <span>PLATE 01 · MIXED STACK</span>
                <span>200 REQ/S</span>
                <span className="plate-ok">HANDLES LOAD</span>
              </figcaption>
            </figure>
          </div>

          <div className="title-block" aria-label="Technical specifications">
            <div className="home-wrap tb-inner">
              <div className="tb-cell">
                <span>PROJECTION</span>
                <b>3D ISO + 2D PLAN</b>
              </div>
              <div className="tb-cell">
                <span>LOOKS</span>
                <b>DRAFTING · STRESS LAB · TRANSIT MAP</b>
              </div>
              <div className="tb-cell">
                <span>CATALOG</span>
                <b>{Object.keys(ROLES).length} ROLES</b>
              </div>
              <div className="tb-cell">
                <span>ENGINE</span>
                <b>SIM-10</b>
              </div>
              <div className="tb-cell">
                <span>FORMAT</span>
                <b>JSON V1 · TEXT DSL</b>
              </div>
            </div>
          </div>
        </section>

        {/* Screen 2: Swiss Editorial Spread — Diagram as Code */}
        <section className="spread" id="sync" aria-labelledby="sync-title">
          <div className="home-wrap spread-grid">
            <div className="spread-left">
              <div>
                <h2 id="sync-title">The text is the diagram.</h2>
                <p className="spread-body">
                  Write <code>web-lb &gt; app-1</code> and the connection lands on the isometric grid. Drag a block
                  across a subnet and the text rewrites itself without losing IDs or technology metadata.
                </p>
              </div>
              <dl className="spec-list">
                <div className="spec-row">
                  <dt>Pull-request diffs</dt>
                  <dd>Positions store logical grid cells rather than pixels, keeping commits clean and deterministic.</dd>
                </div>
                <div className="spec-row">
                  <dt>ELK auto-layout</dt>
                  <dd>Arrange up to 150 blocks in a background Web Worker while preserving every VPC and subnet.</dd>
                </div>
                <div className="spec-row">
                  <dt>Compose import</dt>
                  <dd>Parse a local <code>compose.yaml</code> into editable blocks and CPU/RAM hints without reading secrets.</dd>
                </div>
              </dl>
            </div>

            <div className="spread-right">
              <div className="code-sheet">
                <div className="code-bar">
                  <span>online-shop.archboard</span>
                  <span>SYNCED · 0 ERRORS</span>
                </div>
                <pre className="code-pre">
                  <code>
                    {codeLines.map((line, i) => (
                      <CodeLine key={i} line={line} index={i} />
                    ))}
                  </code>
                </pre>
              </div>
              <div className="schematic-strip">
                <div className="schematic-flow" aria-hidden="true">
                  <div className="schem-node">
                    <ProductBadge shown={simElb} />
                    <span>
                      <b>web-lb</b>
                      <small>AWS ELB</small>
                    </span>
                  </div>
                  <span className="schem-wire" />
                  <div className="schem-col">
                    <div className="schem-node schem-node--hi">
                      <ProductBadge shown={simEc2} />
                      <span>
                        <b>app-1</b>
                        <small>EC2</small>
                      </span>
                    </div>
                    <div className="schem-node">
                      <ProductBadge shown={simEc2} />
                      <span>
                        <b>app-2</b>
                        <small>EC2</small>
                      </span>
                    </div>
                  </div>
                  <span className="schem-wire" />
                  <div className="schem-col">
                    <div className="schem-node">
                      <ProductBadge shown={simPg} />
                      <span>
                        <b>orders-db</b>
                        <small>PostgreSQL</small>
                      </span>
                    </div>
                    <div className="schem-node">
                      <ProductBadge shown={simValkey} />
                      <span>
                        <b>sessions</b>
                        <small>Valkey</small>
                      </span>
                    </div>
                  </div>
                </div>
                <div className="schematic-meta">
                  <span>LINE 06 ACTIVE ON CANVAS</span>
                  <span>TWO-WAY SYNC · 3D &amp; FLAT PLAN</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Screen 3: Carbon-Ink Instrument Plate — Simulator */}
        <section className="plate-dark" id="simulator" aria-labelledby="sim-title">
          <div className="home-wrap">
            <div className="plate-dark-head">
              <h2 id="sim-title">Run a spike or kill a zone before anything ships.</h2>
              <p className="plate-dark-body">
                Inject load spikes, zone failures, slow databases, cache misses, and cut links across up to eight
                concurrent named flows. Pause at any second to step through a single request hop by hop.
                <small>Teaching model: indicative numbers, not a cloud emulator. Runs in a local Web Worker.</small>
              </p>
            </div>

            <div className="instrument">
              <div className="inst-scope">
                <div className="az-grid" aria-label="Illustrative zone outage trace">
                  <div className="az-box az-box--online">
                    <div className="az-head">AZ-A · ONLINE</div>
                    <div className="az-card az-card--bad">
                      <div className="az-card-top">
                        <ProductBadge shown={simEc2} />
                        <span className="az-name">app-1 · EC2</span>
                        <span className="az-stat az-stat--bad">100% OVER CAPACITY</span>
                      </div>
                      <div className="az-bar">
                        <span style={{ width: '100%' }} className="az-bar-bad" />
                      </div>
                      <div className="az-sub">+2 horizontal replicas warming (ready at 85s)</div>
                    </div>

                    <div className="az-card">
                      <div className="az-card-top">
                        <ProductBadge shown={simPg} />
                        <span className="az-name">orders-db · PostgreSQL</span>
                        <span className="az-stat az-stat--ok">64% OK</span>
                      </div>
                      <div className="az-bar">
                        <span style={{ width: '64%' }} className="az-bar-ok" />
                      </div>
                      <div className="az-sub">342 req/s served · 14 ms service time</div>
                    </div>
                  </div>

                  <div className="az-box az-box--failed">
                    <div className="az-head az-head--bad">AZ-B · FAILED AT T=45S</div>
                    <div className="az-card az-card--off">
                      <div className="az-card-top">
                        <ProductBadge shown={simEc2} />
                        <span className="az-name">app-2 · EC2</span>
                      </div>
                      <div className="az-sub">OFFLINE · 0 REQ/S</div>
                    </div>

                    <div className="az-card az-card--warn">
                      <div className="az-card-top">
                        <ProductBadge shown={simQueue} />
                        <span className="az-name">orders-queue · RabbitMQ</span>
                      </div>
                      <div className="az-sub az-sub--warn">1,420 messages queued · worker waking</div>
                    </div>
                  </div>
                </div>

                <div className="ruler-wrap">
                  <div className="ruler-bar" aria-hidden="true">
                    <div className="rb-ok" />
                    <div className="rb-warn" />
                    <div className="rb-bad" />
                    <div className="rb-rec" />
                    <div className="ruler-cursor" />
                  </div>
                  <div className="ruler-ticks">
                    <span>00s STEADY</span>
                    <span>30s 4× SPIKE</span>
                    <b>45s AZ-B FAIL</b>
                    <span>74s CURSOR</span>
                    <span>85s REPLICAS READY</span>
                    <span>120s END</span>
                  </div>
                </div>
              </div>

              <div className="inst-readout">
                <div className="verdict-row">
                  <span className="verdict-flag">VERDICT · BREAKS</span>
                  <h3>Bottleneck: app-1</h3>
                  <p>AZ-B outage halved compute during the spike before horizontal replicas finished a 40 s warm-up.</p>
                </div>

                <table className="readout-table" aria-label="Illustrative simulation metrics">
                  <tbody>
                    <tr>
                      <td>Served requests</td>
                      <td className="bad">68.4%</td>
                    </tr>
                    <tr>
                      <td>Estimated p95 latency</td>
                      <td>412 ms</td>
                    </tr>
                    <tr>
                      <td>Peak queue backlog</td>
                      <td>1,420 msgs</td>
                    </tr>
                    <tr>
                      <td>Est. 730h resource cost</td>
                      <td className="ok">$40.77 / mo</td>
                    </tr>
                  </tbody>
                </table>

                <div className="trace-block" aria-label="Example hop trace">
                  <div>
                    <span>01</span>Customers → web-lb (ELB) · 2 ms
                  </div>
                  <div className="err">
                    <span>02</span>web-lb → app-1 (EC2) · 503 overload
                  </div>
                  <div>
                    <span>03</span>Retry queued · +200 ms backoff
                  </div>
                </div>

                <a className="btn btn--light-ink inst-cta" href={siteUrl('app/?simulate=1')}>
                  Open simulator
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* Screen 4: Hardware-Spec Technology Catalog + 3 Looks Strip */}
        <section className="catalog-sec" id="stacks" aria-labelledby="stacks-title">
          <div className="home-wrap">
            <div className="cat-top">
              <div>
                <h2 id="stacks-title">Mix AWS, open source, and custom names in one file.</h2>
                <p>
                  Choose a technology independently for each block. Simulation and checking read neutral roles
                  underneath, so swapping Amazon RDS for PostgreSQL or S3 for MinIO never breaks your architecture
                  model.
                </p>
              </div>

              <div className="tech-table">
                {CATALOG_ROWS.map((row) => (
                  <div className="tech-row" key={row.group}>
                    <div className="tech-row-lbl">{row.group.toUpperCase()}</div>
                    <div className="tech-items">
                      {row.items.map((item) => {
                        const shown = show(item.role, item.pack, item.product);
                        return (
                          <div className="t-item" key={item.label}>
                            <ProductBadge shown={shown} />
                            <span>{item.label}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="looks-strip">
              <div>
                <h3>Three looks, one diagram</h3>
                <p>
                  Switch between Drafting, Stress Lab, and Transit Map in light or dark mode — every look keeps your
                  exact isometric blocks and zones. Click any look to preview it now.
                </p>
              </div>
              <div className="look-cols" role="group" aria-label="Preview diagram looks">
                {LOOK_CARDS.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    className={`look-col${activeLook === card.id ? ' is-active' : ''}`}
                    aria-pressed={activeLook === card.id}
                    onClick={() => chooseLook(card.id)}
                  >
                    <div className="look-bar" aria-hidden="true">
                      <span style={{ background: card.swatches[0] }} />
                      <span style={{ background: card.swatches[1] }} />
                      <span style={{ background: card.swatches[2] }} />
                    </div>
                    <b>{card.name}</b>
                    <span>{card.desc}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Screen 5: Vignelli Unigrid 3×2 Blueprint Matrix */}
        <section className="tpl-sec" id="templates" aria-labelledby="template-title">
          <div className="home-wrap">
            <div className="tpl-header">
              <div>
                <h2 id="template-title">Start from a working blueprint.</h2>
                <p>Every starter opens with simulation presets and editable hardware calibration.</p>
              </div>
              <div className="tpl-links">
                <a className="btn" href={siteUrl('app/?template=blank')}>
                  Blank canvas
                </a>
                <a className="btn" href={siteUrl('app/?compose=1')}>
                  Import Compose…
                </a>
              </div>
            </div>

            <div className="unigrid">
              {blueprints.map((t) => {
                const blocks = String(t.diagram.nodes.length).padStart(2, '0');
                const zones = String(t.diagram.zones.length).padStart(2, '0');
                return (
                  <a className="tpl ug-cell" key={t.id} href={siteUrl(`app/?template=${t.id}`)}>
                    <div className="ug-draw">
                      <TemplateSchematic id={t.id} />
                    </div>
                    <div className="ug-body">
                      <div className="ug-spec">
                        <span>{TEMPLATE_TAGS[t.id] ?? 'BLUEPRINT'}</span>
                        <span>
                          {blocks} BLOCKS{t.diagram.zones.length ? ` · ${zones} ZONES` : ''}
                        </span>
                      </div>
                      <h3>{t.name}</h3>
                      <p>{t.description}</p>
                    </div>
                  </a>
                );
              })}
            </div>
          </div>
        </section>

        {/* Screen 6: Unified Closing Spread & Colophon */}
        <section className="closing" id="teaching" aria-labelledby="teaching-title">
          <div className="home-wrap">
            <div className="close-grid">
              <div>
                <h2 id="teaching-title">Embed in a course portal with server-side checking.</h2>
                <p>
                  Mount the editor inside an iframe over a strict origin-checked message contract. Students receive live
                  structural hints and simulation labs with locked instance budgets, while your server scores
                  submissions through the stateless Docker checker.
                </p>
                <a className="btn" href={GUIDE}>
                  Read the embed guide
                </a>
              </div>

              <div className="close-right">
                <h3>Open the drawing board.</h3>
                <p>No account required. Autosaves locally, or sign in to keep diagrams across computers.</p>
                <div className="hero-cta">
                  <a className="btn btn--ink" href={siteUrl('app/')}>
                    Start drawing
                  </a>
                  <a className="btn" href={siteUrl('app/?lab=survive-a-zone')}>
                    Try outage lab
                  </a>
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="home-foot">
        <div className="home-wrap colophon">
          <span>ARCHBOARD (WORKING NAME) · MIT LICENSE</span>
          <div className="colophon-links">
            <a href={siteUrl('app/')}>Editor</a>
            <a href={siteUrl('app/?simulate=1')}>Simulator</a>
            <a href={siteUrl('app/?lab=survive-a-zone')}>Outage lab</a>
            <a href={SOURCE}>Source on GitHub</a>
            <a href={GUIDE}>Embed guide</a>
          </div>
          <span>Diagrams stay in your browser unless you sign in.</span>
        </div>
      </footer>
    </div>
  );
}

type AuthView = 'in' | 'up' | 'reset';

/** A labelled input of the sign-in forms. */
function AuthField({
  id,
  label,
  hint,
  action,
  ...input
}: { id: string; label: string; hint?: string; action?: ReactNode } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="auth-field">
      <div className="auth-label-row">
        <label htmlFor={id}>{label}</label>
        {action}
      </div>
      <input className="input" id={id} name={id.replace(/^auth-/, '')} aria-describedby={hint ? `${id}-hint` : undefined} {...input} />
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}

function SignIn() {
  const account = useAccount();
  const query = new URLSearchParams(location.search).get('signin');
  const [error, setError] = useState(
    query === 'failed'
      ? 'Signing in did not finish. Try again; your diagram is still in this browser.'
      : query === 'no-account'
        ? 'No account here uses that sign-in yet. Create an account first, then link it from the account menu in the editor.'
        : '',
  );
  const [busy, setBusy] = useState(false);
  const [view, setView] = useState<AuthView>(query === 'no-account' ? 'up' : 'in');
  useEffect(() => {
    if (account?.user) location.replace(siteUrl('app/'));
  }, [account]);
  const passwords = !!account?.accounts?.passwords;
  const needsCode = account?.accounts?.signUp === 'code';
  const providers = account?.providers ?? [];
  const nothing = !offersSignIn(account);
  const choose = (v: AuthView) => { setView(v); setError(''); };
  const submit = (work: (f: FormData) => Promise<{ ok: true } | { ok: false; message: string }>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const r = await work(new FormData(e.currentTarget));
    if (r.ok) location.replace(siteUrl('app/?signin=ok'));
    else {
      setError(r.message);
      setBusy(false);
    }
  };
  const field = (f: FormData, k: string) => String(f.get(k) ?? '');
  return (
    <div className="auth">
      <Header account={account} signin />
      <main className="auth-main" id="main">
        <div className="auth-card-wrap">
          <div className="auth-card">
            <div className="auth-head">
              <h1>{view === 'up' ? 'Create an account' : view === 'reset' ? 'Reset your password' : 'Sign in'}</h1>
              <p className="sub">
                {!passwords
                  ? 'New here? Your first sign-in creates your account. No password to remember.'
                  : view === 'up'
                    ? 'Choose a username and password to save diagrams online.'
                    : view === 'reset'
                      ? 'Use the one-time code from the person who runs this site.'
                      : providers.length
                        ? 'Sign in with your username or a linked account.'
                        : 'Enter your Archboard username and password.'}
              </p>
            </div>
            {error && (
              <div className="auth-error" role="alert">
                <Icon name="alert" />
                <span>{error}</span>
              </div>
            )}
            {account === undefined ? (
              <p role="status">Checking sign-in options…</p>
            ) : (
              <>
                {passwords && view !== 'reset' && (
                  <div className="seg auth-switch" role="group" aria-label="Sign in or create an account">
                    <button type="button" aria-pressed={view === 'in'} onClick={() => choose('in')}>Sign in</button>
                    <button type="button" aria-pressed={view === 'up'} onClick={() => choose('up')}>Create account</button>
                  </div>
                )}
                {passwords && view === 'in' && (
                  <form className="auth-form" aria-label="Sign in with a username" onSubmit={submit(async (f) => {
                    const r = await passwordSignIn(field(f, 'username'), field(f, 'password'));
                    return r.ok ? { ok: true } : r;
                  })}>
                    <AuthField id="auth-username" label="Username" autoComplete="username" required maxLength={32} disabled={busy} />
                    <AuthField
                      id="auth-password"
                      label="Password"
                      type="password"
                      autoComplete="current-password"
                      required
                      maxLength={200}
                      disabled={busy}
                      action={<button className="link-btn" type="button" onClick={() => choose('reset')}>Forgot your password?</button>}
                    />
                    <button className="btn btn--accent btn--provider" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
                  </form>
                )}
                {passwords && view === 'up' && (
                  <form className="auth-form" aria-label="Create an account" onSubmit={submit(async (f) => {
                    const r = await passwordSignUp(field(f, 'username'), field(f, 'password'), needsCode ? field(f, 'code') : undefined);
                    return r.ok ? { ok: true } : r;
                  })}>
                    <div className={needsCode ? 'auth-row' : undefined}>
                      <AuthField id="auth-username" label="Username" autoComplete="username" required minLength={3} maxLength={32}
                        pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}" hint="3–32 letters, digits, . _ -" disabled={busy} />
                      {needsCode && (
                        <AuthField id="auth-code" label="Sign-up code" autoComplete="off" required maxLength={200}
                          hint="Ask the site owner." disabled={busy} />
                      )}
                    </div>
                    <AuthField id="auth-password" label="Password" type="password" autoComplete="new-password" required minLength={10} maxLength={200}
                      hint="At least 10 characters. A few words are easier to remember." disabled={busy} />
                    <button className="btn btn--accent btn--provider" disabled={busy}>{busy ? 'Creating…' : 'Create account'}</button>
                  </form>
                )}
                {passwords && view === 'reset' && (
                  <form className="auth-form" aria-label="Reset your password" onSubmit={submit(async (f) => {
                    const r = await passwordReset(field(f, 'username'), field(f, 'code'), field(f, 'password'));
                    return r.ok ? { ok: true } : r;
                  })}>
                    <p className="auth-note">
                      Ask the person who runs this site for a one-time code.
                      {providers.length > 0 && ' You can also sign in with a linked account and change your password in the account menu.'}
                    </p>
                    <div className="auth-row">
                      <AuthField id="auth-username" label="Username" autoComplete="username" required maxLength={32} disabled={busy} />
                      <AuthField id="auth-code" label="Reset code" autoComplete="one-time-code" required maxLength={64} placeholder="XXXX-XXXX-XXXX" disabled={busy} />
                    </div>
                    <AuthField id="auth-password" label="New password" type="password" autoComplete="new-password" required minLength={10} maxLength={200}
                      hint="At least 10 characters." disabled={busy} />
                    <div className="auth-form-foot">
                      <button className="btn btn--accent btn--provider" disabled={busy}>{busy ? 'Saving…' : 'Set new password'}</button>
                      <button className="link-btn" type="button" onClick={() => choose('in')}>Back to sign in</button>
                    </div>
                  </form>
                )}
                {passwords && view !== 'reset' && (providers.length > 0 || account?.dev) && <p className="auth-or"><span>or</span></p>}
                {view !== 'reset' && (
                  <div className="providers">
                    {providers.map((p) => (
                      <a key={p.id} className="btn btn--provider" href={signInUrl(p.id)}>
                        {PROVIDER_MARKS[p.id] && (
                          <svg viewBox="0 0 24 24" aria-hidden="true">
                            <path d={PROVIDER_MARKS[p.id]} />
                          </svg>
                        )}
                        Continue with {p.name}
                      </a>
                    ))}
                  </div>
                )}
                {account?.dev && view !== 'reset' && (
                  <form
                    className={`local-signin${passwords ? ' local-signin--inline' : ''}`}
                    onSubmit={submit(async (f) => {
                      const r = await devSignIn(field(f, 'name').trim());
                      return r.ok ? { ok: true } : r;
                    })}
                  >
                    <div className="auth-label-row">
                      <label htmlFor="test-name">Local test account</label>
                      <small>{passwords ? 'Local preview · any name works' : 'Local preview only'}</small>
                    </div>
                    <div className="local-signin-row">
                      <input
                        className="input"
                        id="test-name"
                        name="name"
                        autoComplete="off"
                        required
                        maxLength={60}
                        placeholder="Your display name"
                        disabled={busy}
                      />
                      <button className={`btn${passwords ? '' : ' btn--provider'}`} disabled={busy}>
                        {busy ? 'Signing in…' : passwords ? 'Use test account' : 'Continue with a test account'}
                      </button>
                    </div>
                    {!passwords && <small>For this computer’s local preview. Any name opens a test account.</small>}
                  </form>
                )}
                {nothing && (
                  <p className="signin-unavailable" role="status">
                    Online sign-in is not enabled on this version. You can still draw and save files without an account.
                  </p>
                )}
              </>
            )}
            <p className="auth-alt">
              <a href={siteUrl('app/')}>Keep working without an account</a>. You can create, export and share diagrams as a guest.
            </p>
          </div>
        </div>
        <div className="auth-art">
          <div className="auth-art-inner">
            <div className="auth-art-head">
              <p className="auth-art-title">Your diagrams, on any computer.</p>
              <p className="auth-art-sub">Keep diagrams synced across your laptop and lab machines, or draw offline in this browser.</p>
            </div>
            <DiagramPreview look={readInitialLook()} diagram={authDiagram} traffic={false} />
            <div className="auth-info">
              <p className="carry">
                <Icon name="check" />
                <span>The diagram you were working on comes with you: it becomes your first online diagram.</span>
              </p>
              <div className="keep">
                <h2>What we keep</h2>
                <p>
                  {passwords
                    ? 'Your username, a one-way hash of your password, your display name and your diagrams. No email address.'
                      + (providers.length ? ' We also keep the account number of each provider you link.' : '')
                    : 'Your provider’s account number, your display name and your diagrams. No email address or password.'}{' '}
                  Delete your account and its diagrams from the account menu, any time.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}

document.body.classList.add('visitor');
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Sprite />
    <a className="skip-link" href="#main">
      Skip to content
    </a>
    {/\/signin(?:\/|$)/.test(location.pathname) ? <SignIn /> : <Home />}
  </StrictMode>,
);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  addEventListener('load', () => {
    void navigator.serviceWorker.register(siteUrl('sw.js')).catch(() => {});
  });
}
