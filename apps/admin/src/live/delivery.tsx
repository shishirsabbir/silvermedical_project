import { useId, useState } from 'react';
import { Badge, Checkbox, Button as ActionButton, Textarea } from 'tilework-ui';
import { Plus, Truck } from 'lucide-react';
import { ApiError, formText, money, save, useResource } from './api';
import { Editor, Field, GridTable, LoadState, Panel, TaskForm } from './kit';
import { staffDate, type StaffPreferences } from './staff-profile';
import './delivery-profiles.css';

interface Rate {
  territory: 'GB' | 'NI';
  service: 'standard' | 'express';
  enabled: boolean;
  feePence: number | null;
  freeThresholdPence: number | null;
  vatBps: number | null;
  source: 'unset' | 'illustrative' | 'reviewed';
  version: number;
}
interface Revision {
  territory: Rate['territory'];
  service: Rate['service'];
  version: number;
  actor: string;
  actorName?: string;
  reason: string;
  previous: Rate;
  current: Rate;
  createdAt: string;
}
const destinations = { GB: 'Great Britain', NI: 'Northern Ireland' };
const services = { standard: 'Standard', express: 'Express' };
const ratePath = '/admin/settings/delivery';
const profilePath = '/admin/delivery-profiles';
const serviceOptions = Object.keys(services) as Rate['service'][];

interface DeliveryProfile {
  id: string;
  name: string;
  description: string;
  services: Rate['service'][];
  version: number;
}

function ProfileEditor({ profile, close, saved, reload }: {
  profile?: DeliveryProfile; close: () => void; saved: (profile: DeliveryProfile) => void; reload: () => void;
}) {
  const servicesId = useId();
  return <Editor title={profile ? 'Edit delivery profile' : 'Add delivery profile'} description={profile?.name} close={close}>
    <TaskForm submit={profile ? 'Save profile' : 'Create profile'} action={async (form) => {
      const checked = form.getAll('services');
      const chosen = serviceOptions.filter((service) => checked.includes(service));
      if (!chosen.length) throw Error('Choose at least one compatible service.');
      const body = { name: formText(form, 'name'), description: formText(form, 'description'), services: chosen };
      if (!body.name) throw Error('Enter a profile name.');
      try {
        const result = profile
          ? await save<{ profile: DeliveryProfile }>(profilePath + '/' + encodeURIComponent(profile.id), { ...body, version: profile.version }, 'PUT')
          : await save<{ profile: DeliveryProfile }>(profilePath, body);
        saved(result.profile);
      } catch (error) {
        if (error instanceof ApiError && error.status === 409) reload();
        throw error;
      }
    }}>
      <Field label="Profile name" name="name" defaultValue={profile?.name} maxLength={120} required />
      <Textarea label="Description (optional)" name="description" defaultValue={profile?.description} rows={3} maxLength={500} />
      <div className="delivery-profile-choices" role="group" aria-labelledby={servicesId}>
        <strong id={servicesId}>Compatible delivery services</strong>
        {serviceOptions.map((service) => <label key={service} className="check-field">
          <Checkbox name="services" value={service} defaultChecked={profile ? profile.services.includes(service) : service === 'standard'} /> {services[service]}
        </label>)}
      </div>
      {profile && <Field label="Profile ID" value={profile.id} readOnly />}
    </TaskForm>
  </Editor>;
}

function DeliveryProfiles() {
  const source = useResource<{ items: DeliveryProfile[] }>(profilePath, true);
  const [form, setForm] = useState<DeliveryProfile | 'new' | null>(null);
  const [savedProfiles, setSavedProfiles] = useState(() => new Map<string, DeliveryProfile>());
  const [notice, setNotice] = useState('');
  const profiles = new Map(source.data?.items.map((profile) => [profile.id, profile]));
  for (const [key, saved] of savedProfiles) {
    if (saved.version > (profiles.get(key)?.version ?? 0)) profiles.set(key, saved);
  }
  function saved(profile: DeliveryProfile) {
    setSavedProfiles((current) => new Map(current).set(profile.id, profile));
    setNotice(`${profile.name} saved.`);
    setForm(null);
    source.reload();
  }
  return <>
    <Panel title="Delivery profiles" tools={<ActionButton variant="primary" onClick={() => { setNotice(''); setForm('new'); }}>
      <Plus size={16} aria-hidden="true" /> Add profile
    </ActionButton>}>
      <p className="settings-intro">A profile limits which services can carry a product. Checkout uses services shared by all items and enabled in the market. Market rates apply.</p>
      {notice && <p className="live-message" role="status">{notice}</p>}
      {(!source.data || source.error) && <LoadState error={source.error} retry={source.reload} stale={Boolean(source.data)} />}
      {profiles.size ? <ul className="delivery-profile-list">
        {Array.from(profiles.values(), (profile) => <li key={profile.id}>
          <div className="delivery-profile-identity">
            <strong>{profile.name}</strong>
            {profile.description && <p>{profile.description}</p>}
            {profile.id === 'standard' && <small>Default for new products</small>}
          </div>
          <ul className="delivery-profile-services" aria-label="Compatible services">
            {serviceOptions.filter((service) => profile.services.includes(service)).map((service) => <li key={service}>
              <Badge>{services[service]}</Badge>
            </li>)}
          </ul>
          <ActionButton variant="default" aria-label={'Edit ' + profile.name} onClick={() => { setNotice(''); setForm(profile); }}>Edit</ActionButton>
        </li>)}
      </ul> : source.data && <p className="settings-empty">No delivery profiles yet.</p>}
    </Panel>
    {form && <ProfileEditor profile={form === 'new' ? undefined : form} close={() => setForm(null)} saved={saved} reload={source.reload} />}
  </>;
}

function summary(rate: Rate) {
  if (rate.source === 'unset') return 'Unconfigured';
  const threshold = rate.freeThresholdPence === null ? '' : ', free from ' + money(rate.freeThresholdPence);
  return (
    (rate.enabled ? 'Enabled' : 'Disabled') +
    ' · ' +
    money(rate.feePence ?? 0) +
    threshold +
    ' · ' +
    Number(rate.vatBps) / 100 +
    '% VAT'
  );
}
function Availability({ rate }: { rate: Rate }) {
  return <>
    <span className="settings-status" data-ready={rate.enabled && rate.source === 'reviewed'}>
      {rate.source === 'unset' ? 'Unconfigured' : rate.enabled ? 'Enabled' : 'Disabled'}
    </span>
    {rate.source === 'illustrative' && <small>Illustrative rate</small>}
  </>;
}

export function DeliverySettings({ preferences }: { preferences?: StaffPreferences }) {
  return <div className="live-stack delivery-settings">
    <DeliveryProfiles />
    <DeliveryRates preferences={preferences} />
  </div>;
}

function DeliveryRates({ preferences }: { preferences?: StaffPreferences }) {
  const data = useResource<{ rates: Rate[]; history: Revision[] }>(ratePath, true);
  const [selected, setSelected] = useState<Rate | null>(null);
  if (!data.data) return <LoadState error={data.error} retry={data.reload} />;
  const { rates, history } = data.data;
  return (
    <>
      {data.error && <LoadState error={data.error} retry={data.reload} stale />}
      <Panel
        title="Delivery services"
        tools={
          <ActionButton variant="default" onClick={data.reload}>
            Refresh
          </ActionButton>
        }
      >
        <div className="delivery-destinations">
          {(Object.keys(destinations) as Rate['territory'][]).map((territory) => (
            <section className="delivery-destination" key={territory} aria-labelledby={'delivery-' + territory}>
              <h3 id={'delivery-' + territory}><Truck size={18} aria-hidden="true" />{destinations[territory]}</h3>
              <GridTable headings={['Service', 'Availability', 'Gross fee', 'Free from', 'VAT', 'Action']}>
                {rates.filter((rate) => rate.territory === territory).map((rate) => (
                  <tr key={rate.service}>
                    <td>
                      <strong>{services[rate.service]}</strong>
                      <div className="delivery-rate-meta">
                        <Availability rate={rate} />
                        {rate.feePence !== null && <span className="delivery-rate-fee">
                          {money(rate.feePence)} · {Number(rate.vatBps) / 100}% VAT
                        </span>}
                        {rate.freeThresholdPence !== null && <span>Free from {money(rate.freeThresholdPence)}</span>}
                      </div>
                    </td>
                    <td><Availability rate={rate} /></td>
                    <td>{rate.feePence === null ? '—' : money(rate.feePence)}</td>
                    <td>{rate.freeThresholdPence === null ? '—' : money(rate.freeThresholdPence)}</td>
                    <td>{rate.vatBps === null ? '—' : rate.vatBps / 100 + '%'}</td>
                    <td>
                      <ActionButton onClick={() => setSelected(rate)}
                        aria-label={(rate.source === 'unset' ? 'Set up ' : 'Review ') + destinations[territory] + ' ' + services[rate.service] + ' rate'}>
                        {rate.source === 'unset' ? 'Set up rate' : 'Review rate'}
                      </ActionButton>
                    </td>
                  </tr>
                ))}
              </GridTable>
            </section>
          ))}
        </div>
      </Panel>
      <Panel title="Delivery review history">
        {history.length === 0 ? (
          <p className="settings-empty">Approved changes will appear here after the first rate review.</p>
        ) : <>
          <div className="delivery-history-table">
            <GridTable headings={['Date / reviewer', 'Service', 'Previous policy', 'Reviewed policy', 'Reason']}>
              {history.map((revision) => (
                <tr key={revision.territory + revision.service + revision.version}>
                  <td>
                    {staffDate(revision.createdAt, preferences)}
                    <small>{revision.actorName ?? revision.actor}</small>
                  </td>
                  <td>
                    <strong>{destinations[revision.territory]}</strong>
                    <small>{services[revision.service]}</small>
                  </td>
                  <td>{summary(revision.previous)}</td>
                  <td>{summary(revision.current)}</td>
                  <td>{revision.reason}</td>
                </tr>
              ))}
            </GridTable>
          </div>
          <ul className="delivery-history-list">
            {history.map((revision) => (
              <li key={revision.territory + revision.service + revision.version}>
                <header>
                  <strong>{destinations[revision.territory]} · {services[revision.service]}</strong>
                  <small>{staffDate(revision.createdAt, preferences)} · {revision.actorName ?? revision.actor}</small>
                </header>
                <dl>
                  <div><dt>Previous policy</dt><dd>{summary(revision.previous)}</dd></div>
                  <div><dt>Reviewed policy</dt><dd>{summary(revision.current)}</dd></div>
                  <div><dt>Reason</dt><dd>{revision.reason}</dd></div>
                </dl>
              </li>
            ))}
          </ul>
        </>}
      </Panel>
      {selected && (
        <Editor
          title={(selected.source === 'unset' ? 'Set up ' : 'Review ') + services[selected.service].toLowerCase() + ' delivery'}
          description={destinations[selected.territory]}
          close={() => setSelected(null)}
        >
          <TaskForm
            submit={selected.source === 'unset' ? 'Save rate' : 'Save reviewed policy'}
            action={async (f) => {
              const threshold = formText(f, 'threshold');
              await save(
                ratePath + '/' + selected.territory + '/' + selected.service,
                {
                  version: selected.version,
                  enabled: f.has('enabled'),
                  feePence: Math.round(Number(f.get('fee')) * 100),
                  freeThresholdPence: threshold === '' ? null : Math.round(Number(threshold) * 100),
                  vatBps: Math.round(Number(f.get('vat')) * 100),
                  reason: formText(f, 'reason'),
                },
                'PUT',
              );
              setSelected(null);
              data.reload();
            }}
          >
            <label className="check-field">
              <Checkbox name="enabled" defaultChecked={selected.enabled} /> Available at checkout
            </label>
            <Field
              label="Gross delivery fee (£)"
              name="fee"
              type="number"
              min="0"
              max="20000000"
              step=".01"
              defaultValue={selected.feePence === null ? undefined : selected.feePence / 100}
              required
            />
            <Field
              label="Free delivery from goods subtotal (£), optional"
              name="threshold"
              type="number"
              min="0"
              max="20000000"
              step=".01"
              defaultValue={
                selected.freeThresholdPence === null ? undefined : selected.freeThresholdPence / 100
              }
            />
            <Field
              label="Delivery VAT rate (%)"
              name="vat"
              type="number"
              min="0"
              max="100"
              step=".01"
              required
              defaultValue={selected.vatBps === null ? undefined : selected.vatBps / 100}
            />
            <Field label="Review reason" name="reason" maxLength={500} required />
          </TaskForm>
        </Editor>
      )}
    </>
  );
}
