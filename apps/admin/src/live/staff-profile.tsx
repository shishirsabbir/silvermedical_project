import { useState } from 'react';
import { Button } from 'tilework-ui';
import { formText, save, useResource } from './api';
import { Editor, Field, GridTable, LoadState, Panel, SelectField, TaskForm } from './kit';
import type { Staff } from './team';

export interface StaffPreferences {
  timeZone: string;
  hourCycle: '12h' | '24h';
}

interface Session {
  id: string;
  device: string;
  createdAt: string | null;
  expiresAt: string;
  current: boolean;
}

export function staffDate(value: string, preferences?: StaffPreferences) {
  return new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: preferences?.timeZone || undefined,
    hour12: preferences?.hourCycle === '12h',
  }).format(new Date(value));
}

export function StaffSessions({
  path, preferences,
}: { path: string; preferences?: StaffPreferences }) {
  const data = useResource<{ sessions: Session[] }>(path);
  const [selected, setSelected] = useState<Session | null>(null);

  if (!data.data) return <LoadState error={data.error} retry={data.reload} />;
  if (data.data.sessions.length === 0) return <p className="settings-empty">There are no active sessions.</p>;
  return (
    <div className="live-stack">
      <GridTable headings={['Device', 'Signed in', 'Expires', 'Action']}>
        {data.data.sessions.map((session) => (
          <tr key={session.id}>
            <td>
              <strong>{session.device}</strong>
              {session.current && <small>This session</small>}
            </td>
            <td>{session.createdAt ? staffDate(session.createdAt, preferences) : 'Unknown'}</td>
            <td>{staffDate(session.expiresAt, preferences)}</td>
            <td>
              <Button variant="default" onClick={() => setSelected(session)}>
                {session.current ? 'Sign out' : 'Revoke'}
              </Button>
            </td>
          </tr>
        ))}
      </GridTable>
      {selected && (
        <TaskForm submit={selected.current ? 'Sign out now' : 'Revoke session'}
          action={async () => {
            const result = await save<{ current: boolean }>(
              path + '/' + encodeURIComponent(selected.id) + '/revoke', {},
            );
            setSelected(null);
            if (result.current) window.dispatchEvent(new Event('staff-session-ended'));
            else data.reload();
          }}>
          <div className="settings-confirm">
            <p>{selected.current ? 'Sign out of WorkSpace on this device?' : 'End this session on ' + selected.device + '?'}</p>
            <Button variant="subtle" onClick={() => setSelected(null)}>Cancel</Button>
          </div>
        </TaskForm>
      )}
    </div>
  );
}

export function StaffProfile({ user, onUserChange, preferences }: {
  user: Staff; onUserChange: (user: Staff) => void; preferences?: StaffPreferences;
}) {
  return <div className="live-stack">
    <Panel title="Staff profile">
      <TaskForm submit="Save profile" success="Profile saved." action={async (form) => {
        const { name } = await save<{ name: string }>('/admin/profile', { name: formText(form, 'name') }, 'PATCH');
        onUserChange({ ...user, name });
      }}>
        <div className="settings-fields">
          <Field label="Full name" name="name" defaultValue={user.name} autoComplete="name" maxLength={160} required />
          <Field label="Work email" type="email" value={user.email} readOnly />
        </div>
        <p className="live-help">Your work email is used for sign-in and password recovery.</p>
      </TaskForm>
    </Panel>
    <Panel title="Active sessions">
      <StaffSessions path="/admin/profile/sessions" preferences={preferences} />
    </Panel>
  </div>;
}

const standardTimeZones = [
  ['', 'Device time zone'], ['Europe/London', 'United Kingdom'], ['UTC', 'UTC'], ['Asia/Shanghai', 'China Standard Time'],
];

export function StaffPreferenceForm({ preferences, onSave }: {
  preferences: StaffPreferences; onSave: (preferences: StaffPreferences) => void;
}) {
  const zones = standardTimeZones.some(([value]) => value === preferences.timeZone)
    ? standardTimeZones : [...standardTimeZones, [preferences.timeZone, preferences.timeZone]];
  const [savedDate, setSavedDate] = useState(() => new Date().toISOString());
  return (
    <Panel title="Regional preferences">
      <TaskForm submit="Save preferences" success="Preferences saved." action={async (form) => {
        const updated = await save<StaffPreferences>('/admin/profile/preferences', {
          timeZone: formText(form, 'timeZone'), hourCycle: formText(form, 'hourCycle'),
        }, 'PUT');
        onSave(updated);
        setSavedDate(new Date().toISOString());
      }}>
        <div className="settings-fields">
          <SelectField label="Time zone" name="timeZone" defaultValue={preferences.timeZone} required={false}>
            {zones.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </SelectField>
          <SelectField label="Clock format" name="hourCycle" defaultValue={preferences.hourCycle}>
            <option value="24h">24-hour clock</option>
            <option value="12h">12-hour clock</option>
          </SelectField>
        </div>
        <p className="live-help">Date and time display for your sessions and delivery reviews. Current time {staffDate(savedDate, preferences)}.</p>
      </TaskForm>
    </Panel>
  );
}
