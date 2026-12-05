import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../styles/fonts.ts';
import '../styles/app.css';
import './pages.css';
import { TEMPLATES, emptyDiagram } from '@archboard/engine';
import { me, devSignIn, signInUrl, type Me } from '../cloud/api.ts';
import { show } from '../catalog/packs.ts';
import { Mark } from '../ui/Brand.tsx';
import { Icon, Sprite } from '../ui/Icon.tsx';
import { siteUrl } from '../site.ts';
import { DiagramPreview } from './DiagramPreview.tsx';
import { PROVIDER_MARKS } from './providerMarks.ts';
import { HOME_EXAMPLE } from './example.ts';

const SOURCE = 'https://github.com/RathpiseyAlpha/system-design-editor';
const GUIDE = `${SOURCE}/blob/main/docs/labsite-host.md`;
const authDiagram = { ...emptyDiagram(), title: 'Your diagrams on two computers', nodes: [
  { id: 'a', role: 'client', label: 'Your laptop', x: 0, y: 0 },
  { id: 'b', role: 'relational-db', label: 'My diagrams', x: 5, y: 0 },
  { id: 'c', role: 'client', label: 'Lab computer', x: 10, y: 0 },
], edges: [{ id: 'ab', from: 'a', to: 'b', kind: 'request' as const }, { id: 'bc', from: 'b', to: 'c', kind: 'request' as const }] };

function useAccount() {
  const [account, setAccount] = useState<Me | null>();
  useEffect(() => { let active = true; void me().then((a) => { if (active) setAccount(a); }); return () => { active = false; }; }, []);
  return account;
}

function ThemeButton() {
  const [dark, setDark] = useState(() => document.documentElement.dataset.theme === 'dark' || (!document.documentElement.dataset.theme && matchMedia('(prefers-color-scheme: dark)').matches));
  return <button className="btn btn--icon theme-toggle" type="button" aria-label={`Use ${dark ? 'light' : 'dark'} theme`} onClick={() => {
    const theme = dark ? 'light' : 'dark'; document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('archboard:theme', theme); } catch { /* Theme still works when storage is blocked. */ }
    setDark(!dark);
  }}><Icon name={dark ? 'sun' : 'moon'} /></button>;
}

function Header({ account, signin = false }: { account: Me | null | undefined; signin?: boolean }) {
  const canSignIn = !!account && (!!account.providers.length || account.dev);
  return <header className="home-top">
    <a className="brand" href={siteUrl()}><Mark />Archboard</a>
    {!signin && <nav className="home-nav" aria-label="Home page"><a href="#templates">Templates</a><a href="#teaching">Teaching</a><a href={SOURCE}>Source code</a></nav>}
    <span className="spacer" /><ThemeButton />
    {signin ? <a className="btn btn--ghost" href={siteUrl('app/')} aria-label="Back to the editor"><Icon name="back" /><span className="lbl">Back to the editor</span></a>
      : <>{account?.user ? <a className="btn btn--ghost" href={siteUrl('app/?diagrams=1')}>My diagrams</a> : canSignIn && <a className="btn btn--ghost" href={siteUrl('signin/')}>Sign in</a>}<a className="btn" href={siteUrl('app/')}>{account?.user ? 'Open the editor' : 'Start drawing'}</a></>}
  </header>;
}

function Home() {
  const account = useAccount();
  const canSignIn = !!account && (!!account.providers.length || account.dev);
  return <div className="home">
    <Header account={account} />
    <main id="main">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 className="display" id="hero-title">Draw the system. Then find where it breaks.</h1>
          <p className="lede">A free editor for software architecture. Put blocks on a 3D grid or type them as text, combine AWS services, open-source products and your own technologies, then run a traffic spike or a failed zone and see what gives first.</p>
          <div className="hero-cta"><a className="btn btn--primary btn--lg" href={siteUrl('app/')}>{account?.user ? 'Open the editor' : 'Start drawing'}</a>
            {account?.user ? <a className="btn btn--lg" href={siteUrl('app/?diagrams=1')}>My diagrams</a> : canSignIn && <a className="btn btn--lg" href={siteUrl('signin/')}>Sign in to save online</a>}</div>
          <p className="fine">{account?.user ? `Signed in as ${account.user.name}. Open the editor to continue your diagrams.` : 'No account needed. Your diagram stays in this browser until you sign in.'}</p>
        </div>
        <figure className="hero-stage">
          <div className="hero-canvas"><DiagramPreview /></div><figcaption>AWS infrastructure, PostgreSQL and Valkey. One stack, your choices.</figcaption>
        </figure>
      </section>
      <section className="home-rows" aria-label="What you can do">
        <article className="home-row"><div><h2>Type it or draw it</h2><p>Write <code>web-lb &gt; app-1</code> and the connection appears on the canvas. Drag a block and the text follows. The text is the diagram, so it fits in a pull request.</p></div>
          <pre className="row-code">{HOME_EXAMPLE}</pre></article>
        <article className="home-row"><div><h2>Your technologies, together</h2><p>Run PostgreSQL on EC2, put S3 beside MinIO, or leave a block generic while you decide. Pick each block's technology in the inspector. Changing one never switches the rest of your diagram.</p></div>
          <div className="pack-trio">{[{ role: 'vm', pack: 'aws' as const, label: 'Infrastructure' }, { role: 'relational-db', pack: 'oss' as const, label: 'Database' }, { role: 'cache', pack: 'oss' as const, label: 'Cache' }].map((item) => { const product = show(item.role, item.pack); return <div key={item.role}><span className={`ico ico--lg ${product.kind}`}>{product.icon ? <img src={product.icon} alt="" /> : <Icon name={product.line} />}</span><b>{product.name}</b><small>{item.label}</small></div>; })}</div></article>
        <article className="home-row"><div><h2>Break it on purpose</h2><p>Run a spike, a failed zone, a slow database or a cut link. Blocks fill with their load, and the verdict names what breaks. Pause and follow one request, hop by hop.</p></div><div className="home-sim-note"><Icon name="gauge" /><h3>Test the design before you build it</h3><p>Recover a failed block, restore a connection or bring the load back down, then see what changes.</p><p className="fine">Teaching model: indicative numbers, not a real cloud.</p><a className="btn" href={siteUrl('app/?simulate=1')}>Try the simulator</a></div></article>
      </section>
      <section className="home-templates" id="templates" aria-labelledby="template-title"><div className="head"><h2 id="template-title">Start from a template</h2><p>Opens in the editor. Change anything.</p></div><div className="tpl-grid">{TEMPLATES.map((t) => <a className="tpl" key={t.id} href={siteUrl(`app/?template=${t.id}`)}><b>{t.name}</b><span>{t.description}</span></a>)}</div></section>
      <section className="home-teach" id="teaching"><div><h2>Teaching with it?</h2><p>Put the editor in your own course site. Learning mode checks a student’s diagram against your rules while they work, and the checker scores the hand-in on your server.</p></div><a className="btn" href={GUIDE}>Read the embed guide</a></section>
    </main>
    <footer className="home-foot"><span>Archboard (working name)</span><a href={SOURCE}>Source on GitHub</a><span>Diagrams stay in your browser unless you sign in.</span></footer>
  </div>;
}

function SignIn() {
  const account = useAccount();
  const [error, setError] = useState(new URLSearchParams(location.search).get('signin') === 'failed' ? 'Signing in did not finish. Try again; your diagram is still in this browser.' : '');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (account?.user) location.replace(siteUrl('app/')); }, [account]);
  return <div className="auth"><Header account={account} signin /><main className="auth-main" id="main"><div className="auth-card-wrap"><div className="auth-card">
    <h1>Sign in</h1><p className="sub">New here? Your first sign-in creates your account. No password to remember.</p>
    {error && <div className="auth-error" role="alert"><Icon name="alert" /><span>{error}</span></div>}
    {account === undefined ? <p role="status">Checking sign-in options…</p> : <>
      <div className="providers">{account?.providers.map((p) => <a key={p.id} className="btn btn--provider" href={signInUrl(p.id)}>{PROVIDER_MARKS[p.id] && <svg viewBox="0 0 24 24" aria-hidden="true"><path d={PROVIDER_MARKS[p.id]} /></svg>}Continue with {p.name}</a>)}</div>
      {account?.dev && <form className="local-signin" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setError(''); const name = String(new FormData(e.currentTarget).get('name') ?? '').trim(); const r = await devSignIn(name); if (r.ok) location.replace(siteUrl('app/?signin=ok')); else { setError(r.message); setBusy(false); } }}>
        <label htmlFor="test-name">Local test account</label><input className="input" id="test-name" name="name" autoComplete="off" required maxLength={60} placeholder="Your display name" disabled={busy} />
        <button className="btn btn--provider" disabled={busy}>{busy ? 'Signing in…' : 'Continue with a test account'}</button><small>For this computer’s local preview. Any name opens a test account.</small>
      </form>}
      {(!account || (!account.providers.length && !account.dev)) && <p className="signin-unavailable" role="status">Online sign-in is not enabled on this version. You can still draw and save files without an account.</p>}
    </>}
    <p className="carry"><Icon name="check" /><span>The diagram you were working on comes with you: it becomes your first online diagram.</span></p>
    <div className="keep"><h2>What we keep</h2><p>Your provider’s account number, your display name and your diagrams. No email address or password. Delete your account and its diagrams from the account menu, any time.</p></div>
    <p className="auth-alt"><a href={siteUrl('app/')}>Keep working without an account</a>. Your work stays in this browser.</p>
  </div></div><div className="auth-art"><p>Your diagrams, on any computer.</p><DiagramPreview diagram={authDiagram} traffic={false} /></div></main></div>;
}

document.body.classList.add('visitor');
createRoot(document.getElementById('root')!).render(<StrictMode><Sprite /><a className="skip-link" href="#main">Skip to content</a>{/\/signin(?:\/|$)/.test(location.pathname) ? <SignIn /> : <Home />}</StrictMode>);
if (import.meta.env.PROD && 'serviceWorker' in navigator) addEventListener('load', () => { void navigator.serviceWorker.register(siteUrl('sw.js')).catch(() => {}); });
