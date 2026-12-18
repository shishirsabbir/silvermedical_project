import { Fragment, lazy, Suspense, useEffect, useState } from 'react';
import { Button, Dialog, InfoBar, SplitView } from 'tilework-ui';
import {
  Activity,
  Bug,
  Boxes,
  ChevronRight,
  ClipboardCheck,
  CreditCard,
  Globe2,
  Images,
  Layers3,
  LayoutDashboard,
  LogOut,
  Menu,
  Palette,
  Plus,
  Settings,
  ShieldCheck,
  Server,
  Truck,
  Workflow,
} from 'lucide-react';
import { WorkspaceBrandLink } from '../components';
import { ThemeGuide } from '../ThemeGuide';
import { api, save } from './api';
import { Catalogue } from './catalogue';
import { MediaLibrary } from './media-library';
import { canManageProducts, newProductHref, readProductPage, returnToCatalogue } from './product-routes';
import { AddProductLink, LoadState, Panel } from './kit';
import { Inventory, Orders, Professionals } from './operations';
import { FinanceLedger, StaffTeam, type Staff } from './team';
import { Reconciliation } from './reconciliation';
import { WorkspaceSettings } from './settings';
import { WorkspaceOverview, WorkspaceSearch } from './workspace-overview';
import { WorkspaceActivity, WorkspaceSystem } from './workspace-system';
import { StaffBugReporter, StaffBugReports, StaffNotificationBell } from './staff-collaboration';
import { SignIn, WorkspaceSetup, type SetupAccess } from './staff-sign-in';
import { CatalogueStructure } from './taxonomy';
import './workspace.css';

const MediaEditor = lazy(() => import('./media-editor'));
const ProductAuthoringPage = lazy(() => import('./product-editor'));
const CountryData = lazy(() => import('./country-data').then(module=>({ default: module.CountryData })));

const sections = {
  overview: { label: 'Overview', title: 'Operations overview', icon: LayoutDashboard, roles: [] },
  catalogue: { label: 'Product catalogue', title: 'Product catalogue', icon: Layers3, roles: [] },
  taxonomy: { label: 'Catalogue structure', title: 'Catalogue structure', icon: Workflow, roles: ['admin', 'catalogue'] },
  media: { label: 'Media library', title: 'Media library', icon: Images, roles: ['admin','catalogue'] },
  stock: { label: 'Stock register', title: 'Stock register', icon: Boxes, roles: [] },
  orders: {
    label: 'Orders & returns',
    title: 'Orders & returns',
    icon: Truck,
    roles: ['admin', 'finance', 'support', 'warehouse'],
  },
  professionals: {
    label: 'Professional review',
    title: 'Professional review',
    icon: ClipboardCheck,
    roles: ['admin', 'catalogue', 'support'],
  },
  finance: { label: 'Finance', title: 'Finance', icon: CreditCard, roles: ['admin', 'finance'] },
  team: { label: 'Staff access', title: 'Staff access', icon: ShieldCheck, roles: ['admin'] },
  activity: { label: 'Activity Log', title: 'Activity Log', icon: Activity, roles: [] },
  'bug-reports': { label: 'Bug reports', title: 'Bug reports', icon: Bug, roles: [] },
  system: { label: 'System status', title: 'System status', icon: Server, roles: ['admin'] },
  countries: { label: 'Country Data', title: 'Country Data', icon: Globe2, roles: ['admin', 'catalogue'] },
  settings: { label: 'Settings', title: 'Settings', icon: Settings, roles: [] },
  theme: { label: 'Theme guide', title: 'Pine & Pearl', icon: Palette, roles: [] },
};
type Section = keyof typeof sections;
const navGroups: { label: string; sections: Section[] }[] = [
  { label: 'Workspace', sections: ['overview', 'activity', 'bug-reports'] },
  { label: 'Commerce', sections: ['catalogue', 'taxonomy', 'media', 'stock', 'orders'] },
  { label: 'Administration', sections: ['professionals', 'finance', 'team', 'countries', 'system', 'settings'] },
];
function permitted(key: Section, role: string) {
  const accepted: string[] = sections[key].roles;
  return !accepted.length || accepted.includes(role);
}
function readSection(route: string): Section {
  const key = route.slice(1).split(/[/?]/)[0];
  return Object.hasOwn(sections, key) ? (key as Section) : 'overview';
}
function Nav({ user, view, adding, close }: { user: Staff; view: Section; adding: boolean; close?: () => void }) {
  return (
    <div className="staff-nav">
      {navGroups.map((group) => {
        const visible = group.sections.filter((key) => permitted(key, user.role));
        if (!visible.length) return null;
        return (
          <div className="staff-nav-group" key={group.label}>
            <p>{group.label}</p>
            {visible.map((key) => {
              const { icon: Icon, label } = sections[key];
              return (
                <Fragment key={key}>
                  <a href={'#' + key} onClick={close} aria-current={view === key && !adding ? 'page' : undefined}>
                    <Icon size={17} aria-hidden="true" />
                    <span>{label}</span>
                  </a>
                  {key === 'catalogue' && canManageProducts(user.role) && (
                    <a href={newProductHref} onClick={close} aria-current={adding ? 'page' : undefined}>
                      <Plus size={18} aria-hidden="true" /><span>Add product</span>
                    </a>
                  )}
                </Fragment>
              );
            })}
          </div>
        );
      })}
      <a className="staff-profile" href="#settings/profile" onClick={close}>
        <span className="staff-monogram" aria-hidden="true">
          {user.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('').toUpperCase()}
        </span>
        <span>
          <strong>{user.name}</strong>
          <small>{user.role}</small>
        </span>
      </a>
    </div>
  );
}
export function StaffWorkspace() {
  const [user, setUser] = useState<Staff | null | undefined>(undefined);
  const [setup, setSetup] = useState<SetupAccess>('complete');
  const [message, setMessage] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [nav, setNav] = useState(false);
  const [route, setRoute] = useState(location.hash);
  const selected = readSection(route);
  const signedIn = Boolean(user);

  useEffect(() => {
    if (!signedIn) return;
    const desktop = window.matchMedia('(any-hover: hover) and (forced-colors: none)');
    const idle = new Map<Element, number>();
    function revealScrollbar(event: Event) {
      if (!desktop.matches) return;
      const scroller = event.target === document ? document.scrollingElement : event.target;
      if (!(scroller instanceof Element) ||
          (scroller !== document.scrollingElement && !scroller.closest('.staff-app'))) return;

      const previous = idle.get(scroller);
      if (previous === undefined) scroller.setAttribute('data-scroll-active', '');
      else window.clearTimeout(previous);
      idle.set(scroller, window.setTimeout(() => {
        scroller.removeAttribute('data-scroll-active');
        idle.delete(scroller);
      }, 850));
    }
    window.addEventListener('scroll', revealScrollbar, { capture: true, passive: true });
    return () => {
      window.removeEventListener('scroll', revealScrollbar, true);
      for (const [scroller, timeout] of idle) {
        window.clearTimeout(timeout);
        scroller.removeAttribute('data-scroll-active');
      }
    };
  }, [signedIn]);

  useEffect(() => {
    const controller = new AbortController();
    api<{ user: Staff | null; setup: SetupAccess }>('/staff/session', { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          setSetup(data.setup ?? 'complete');
          setUser(data.user);
          setMessage('');
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) setMessage(error.message);
      });
    function ended() {
      setUser(null);
      setNav(false);
      setMessage('');
    }
    window.addEventListener('staff-session-ended', ended);
    return () => {
      controller.abort();
      window.removeEventListener('staff-session-ended', ended);
    };
  }, [attempt]);
  useEffect(() => {
    function changed() {
      setRoute(location.hash);
      setNav(false);
      window.scrollTo(0, 0);
    }
    window.addEventListener('hashchange', changed);
    return () => window.removeEventListener('hashchange', changed);
  }, []);
  const view = user && permitted(selected, user.role) ? selected : 'overview';
  const authoring = view === 'catalogue' ? readProductPage(route) : null;
  const mediaEdit = view === 'media' ? /^#media\/edit\/([a-z\d-]{1,80})(\/folder)?$/i.exec(route) : null;
  const editingMedia = mediaEdit?.[1];
  const sectionPart = route.split('?')[0].split('/')[1];
  const financeView = view === 'finance' && (sectionPart === 'refunds' || sectionPart === 'payments') ? sectionPart : 'ledger';
  const adding = authoring?.mode === 'new';
  const title = authoring ? (adding ? 'Add product' : authoring.mode === 'edit' ? 'Edit product' : 'Product unavailable') : editingMedia ? 'Image editor' : sections[view].title;
  useEffect(() => {
    document.title = (user ? title : setup === 'complete' ? 'Staff sign-in' : 'Set up WorkSpace') + ' · Silver Medical';
  }, [title, user, setup]);
  if (user === undefined)
    return (
      <main className="staff-access">
        <Panel title="Staff workspace">
          <LoadState
            error={message}
            retry={() => {
              setMessage('');
              setAttempt((n) => n + 1);
            }}
          />
        </Panel>
      </main>
    );
  if (!user && setup !== 'complete')
    return <WorkspaceSetup access={setup} onComplete={() => {
      location.hash = '#overview';
      setSetup('complete');
    }} />;
  if (!user)
    return (
      <SignIn
        onSession={(u) => {
          setUser(u);
          setMessage('');
        }}
      />
    );
  async function logout() {
    try {
      await save('/staff/logout', {});
      setUser(null);
      setMessage('');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Sign out failed.');
    }
  }
  const managesProducts = canManageProducts(user.role);
  const showPageHeading = !editingMedia && (view !== 'catalogue' ||
    (authoring && (authoring.mode === 'invalid' || !managesProducts)));

  return (
    <>
      <a
        href="#staff-main"
        className="skip"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById('staff-main')?.focus();
        }}
      >
        Skip to workspace
      </a>
      <Dialog title="Staff navigation" className="staff-mobile-nav" open={nav} onOpenChange={setNav}>
        <nav aria-label="Staff navigation">
          <Nav user={user} view={view} adding={adding} close={() => setNav(false)} />
        </nav>
      </Dialog>
      <SplitView
        className="staff-shell"
        paneLabel="Staff navigation"
        toggleLabel="Toggle staff sidebar"
        header={<WorkspaceBrandLink />}
        pane={<Nav user={user} view={view} adding={adding} />}
      >
        <header className="staff-topbar">
          <div className="staff-crumbs">
            <Button className="staff-mobile-toggle" variant="subtle" aria-label="Open staff navigation" aria-haspopup="dialog" aria-expanded={nav} onClick={() => setNav(true)}>
              <Menu size={20} aria-hidden="true" />
            </Button>
            <a className="staff-root-crumb" href="#overview">WorkSpace</a>
            <ChevronRight className="staff-root-crumb" size={14} aria-hidden="true" />
            {authoring && <><a href={returnToCatalogue()}>Catalogue</a><ChevronRight size={14} aria-hidden="true" /></>}
            <span>{authoring || editingMedia ? title : sections[view].label}</span>
          </div>
          <div className="staff-service-actions">
            <WorkspaceSearch />
            <StaffNotificationBell staffId={user.id} />
            <StaffBugReporter staffId={user.id} />
            <Button variant="subtle" className="staff-logout" onClick={logout} aria-label="Sign out">
              <LogOut size={16} aria-hidden="true" /> <span>Sign out</span>
            </Button>
          </div>
        </header>
        <main className={'staff-main' + (editingMedia ? ' staff-main--studio' : '')} tabIndex={-1} id="staff-main">
          {showPageHeading && <header className="staff-page-heading">
            <h1>{title}</h1>
            {view === 'overview' && managesProducts && <AddProductLink />}
          </header>}
          {message && (
            <InfoBar severity="error">{message}</InfoBar>
          )}
          {view === 'overview' && <WorkspaceOverview user={user} />}
          {view === 'catalogue' && !authoring && <Catalogue key={route} role={user.role} />}
          {view === 'taxonomy' && <CatalogueStructure />}
          {authoring && (
            !managesProducts || authoring.mode === 'invalid'
              ? <Panel title="Editor unavailable"><p>{authoring.mode === 'invalid' ? 'Check the product link.' : 'Product changes require catalogue access.'} <a className="text-link" href="#catalogue">Back to catalogue</a></p></Panel>
              : <Suspense fallback={<p className="live-help" role="status">Opening product editor…</p>}>
                  <ProductAuthoringPage key={authoring.mode === 'new' ? 'new-product' : 'edit:' + authoring.sku}
                    sku={authoring.mode === 'edit' ? authoring.sku : undefined}
                    focusImages={authoring.mode === 'edit' && authoring.images} />
                </Suspense>
          )}
          {view === 'media' && (editingMedia
            ? <Suspense fallback={<p className="media-studio-state" role="status">Opening image editor…</p>}>
                <MediaEditor key={route} id={editingMedia} staffId={user.id} fromFolder={Boolean(mediaEdit?.[2])} />
              </Suspense>
            : <MediaLibrary key={route} route={route} />)}
          {view === 'stock' && <Inventory key={route} role={user.role} route={route} />}
          {view === 'orders' && <Orders key={route} role={user.role} route={route} />}
          {view === 'professionals' && <Professionals key={route} role={user.role} route={route} />}
          {view === 'finance' && (
            <div className="live-stack">
              <nav className="workspace-view-tabs" aria-label="Finance views">
                <a href="#finance" aria-current={financeView === 'ledger' ? 'page' : undefined}>Ledger</a>
                <a href="#finance/refunds" aria-current={financeView === 'refunds' ? 'page' : undefined}>Pending refunds</a>
                <a href="#finance/payments" aria-current={financeView === 'payments' ? 'page' : undefined}>Payment exceptions</a>
              </nav>
              <FinanceLedger key={'finance-ledger:' + route} view={financeView} />
              {financeView === 'ledger' && <Reconciliation />}
              {financeView === 'ledger' && <Orders finance key={route} route={route} role={user.role} />}
              {financeView === 'refunds' && route.startsWith('#finance/refunds/') &&
                <Orders finance key={route} route={route} role={user.role} />}
            </div>
          )}
          {view === 'team' && <StaffTeam me={user} />}
          {view === 'settings' && <WorkspaceSettings section={sectionPart} route={route} user={user} onUserChange={setUser} />}
          {view === 'countries' && <Suspense fallback={<p className="live-help" role="status">Opening Country Data…</p>}>
            <CountryData route={route} role={user.role} />
          </Suspense>}
          {view === 'activity' && <WorkspaceActivity route={route} canExport={user.role === 'admin'} />}
          {view === 'system' && <WorkspaceSystem route={route} />}
          {view === 'bug-reports' && <StaffBugReports route={route} staffId={user.id} />}
          {view === 'theme' && <ThemeGuide />}
        </main>
      </SplitView>
    </>
  );
}
