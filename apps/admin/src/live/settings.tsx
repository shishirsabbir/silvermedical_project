import { lazy, Suspense, useState } from 'react';
import { Building2, CircleUser, Clock3, Bell, Truck, ShieldCheck, Plug, Globe2, Flag } from 'lucide-react';
import { InfoBar } from 'tilework-ui';
import { formText, save, useResource } from './api';
import { DeliverySettings } from './delivery';
import { Field, LoadState, Panel, TaskForm } from './kit';
import { StaffNotificationPreferences } from './staff-collaboration';
import { StaffPreferenceForm, StaffProfile, staffDate, type StaffPreferences } from './staff-profile';
import type { Staff } from './team';
import './settings.css';

const MarketsSettings = lazy(() => import('./markets-settings').then(module=>({ default: module.MarketsSettings })));

interface StoreDetails {
  tradingName: string;
  legalName: string;
  companyNumber: string;
  vatNumber: string;
  address: string;
  supportEmail: string;
  supportPhone: string;
  supportHours: string;
}
interface StoreRecord { details: StoreDetails; version: number; updatedAt: string | null }

const workspaceLinks = [
  { key: 'store', label: 'Store identity', icon: Building2 },
  { key: 'markets', label: 'Markets', icon: Globe2 },
  { key: 'delivery', label: 'Delivery', icon: Truck },
  { key: 'integrations', label: 'Integrations', icon: Plug },
];
const accountLinks = [
  { key: 'profile', label: 'Staff profile', icon: CircleUser },
  { key: 'preferences', label: 'Preferences', icon: Clock3 },
  { key: 'notifications', label: 'Notifications', icon: Bell },
];

function StoreSettings({ preferences }: { preferences?: StaffPreferences }) {
  const source = useResource<StoreRecord>('/admin/settings/store');
  const [saved, setSaved] = useState<StoreRecord | null>(null);
  const record = saved && (!source.data || saved.version > source.data.version) ? saved : source.data;
  if (!record) return <LoadState error={source.error} retry={source.reload} />;
  const { details, version, updatedAt } = record;
  return (
    <Panel title="Store identity and support">
      <p className="settings-intro">Keep the store identity and customer support details on file in WorkSpace.</p>
      {saved?.version === version && <InfoBar severity="success">Store settings saved.</InfoBar>}
      <TaskForm key={version} submit="Save store details" action={async (form) => {
        const values = Object.fromEntries(Object.keys(details).map((key) => [key, formText(form, key)]));
        setSaved(await save<StoreRecord>('/admin/settings/store', { version, details: values }, 'PUT'));
        source.reload();
      }}>
        <div className="settings-fields">
          <Field label="Trading name" name="tradingName" defaultValue={details.tradingName} maxLength={160} />
          <Field label="Legal seller name" name="legalName" defaultValue={details.legalName} maxLength={160} />
          <Field label="Company number" name="companyNumber" defaultValue={details.companyNumber} maxLength={40} />
          <Field label="VAT registration number" name="vatNumber" defaultValue={details.vatNumber} maxLength={40} />
          <label className="settings-address">
            Registered address
            <textarea name="address" className="tilework-input" rows={3} defaultValue={details.address} maxLength={600} />
          </label>
        </div>
        <h3 className="settings-subtitle">Customer support</h3>
        <div className="settings-fields">
          <Field label="Support email" name="supportEmail" type="email" defaultValue={details.supportEmail} maxLength={254} />
          <Field label="Support phone" name="supportPhone" type="tel" defaultValue={details.supportPhone} maxLength={60} />
          <Field label="Support hours" name="supportHours" defaultValue={details.supportHours} maxLength={240} />
        </div>
        {updatedAt && <p className="live-help">Last saved {staffDate(updatedAt, preferences)}</p>}
      </TaskForm>
    </Panel>
  );
}

function Integrations() {
  const status = useResource<{
    openProviderOrders: number;
    mail: { state: string; count: number }[];
  }>('/admin/operations');
  return <Panel title="Integration status" tools={<a className="text-link" href="#system">Open System status</a>}>
    <p className="settings-intro">System status shows payment providers, service email, media storage, and backup verification.</p>
    {status.data?.mail ? (
      <dl className="settings-integration-stats">
        <div><dt>Provider orders awaiting reconciliation</dt><dd>{status.data.openProviderOrders}</dd></div>
        <div><dt>Failed service emails</dt><dd>{status.data.mail.find((group) => group.state === 'failed')?.count ?? 0}</dd></div>
      </dl>
    ) : status.error ? <LoadState error={status.error} retry={status.reload} /> : null}
    <p className="live-help">Connection credentials are managed by your deployment operator.</p>
  </Panel>;
}

export function WorkspaceSettings({ section, route, user, onUserChange }: {
  section?: string; route: string; user: Staff; onUserChange: (user: Staff) => void;
}) {
  const admin = user.role === 'admin';
  const links = admin ? [...workspaceLinks, ...accountLinks] : accountLinks;
  const active = links.some((link) => link.key === section) ? section : admin ? 'store' : 'profile';
  const preferences = useResource<StaffPreferences>('/admin/profile/preferences');
  const [savedPreferences, setSavedPreferences] = useState<StaffPreferences | undefined>();
  const displayPreferences = savedPreferences ?? preferences.data;

  return (
    <div className="settings-layout">
      <nav className="settings-nav panel" aria-label="Settings navigation">
        {admin && (
          <div>
            <h2>WorkSpace</h2>
            {workspaceLinks.map(({ key, label, icon: Icon }) => (
              <a href={'#settings/' + key} key={key} aria-current={active === key ? 'page' : undefined}>
                <Icon size={17} aria-hidden="true" />{label}
              </a>
            ))}
            <a href="#countries"><Flag size={17} aria-hidden="true" />Country Data</a>
            <a href="#team"><ShieldCheck size={17} aria-hidden="true" />Staff access</a>
          </div>
        )}
        <div>
          <h2>Your account</h2>
          {accountLinks.map(({ key, label, icon: Icon }) => (
            <a href={'#settings/' + key} key={key} aria-current={active === key ? 'page' : undefined}>
              <Icon size={17} aria-hidden="true" />{label}
            </a>
          ))}
        </div>
      </nav>
      <div className="settings-body">
        {active === 'store' && <StoreSettings preferences={displayPreferences} />}
        {active === 'delivery' && <DeliverySettings preferences={displayPreferences} />}
        {active === 'markets' && <Suspense fallback={<p className="live-help" role="status">Opening Markets…</p>}>
          <MarketsSettings route={route} />
        </Suspense>}
        {active === 'profile' && <StaffProfile user={user} onUserChange={onUserChange} preferences={displayPreferences} />}
        {active === 'preferences' && (displayPreferences ? (
          <StaffPreferenceForm preferences={displayPreferences} onSave={setSavedPreferences} />
        ) : <LoadState error={preferences.error} retry={preferences.reload} />)}
        {active === 'notifications' && <StaffNotificationPreferences />}
        {active === 'integrations' && <Integrations />}
      </div>
    </div>
  );
}
