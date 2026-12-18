import { useState } from 'react';
import { Button as ActionButton } from 'tilework-ui';
import { Editor, Field, GridTable, LoadState, Panel, SelectField, TaskForm } from './kit';
import { formText, money, save, useResource } from './api';
import { StaffSessions, type StaffPreferences } from './staff-profile';
import './settings.css';

export interface Staff {
  id: string;
  email: string;
  name: string;
  role: string;
  active?: boolean;
  verified?: boolean;
  isSuperAdmin?: boolean;
}
const roles = ['admin', 'catalogue', 'warehouse', 'support', 'finance'];
const roleName: Record<string, string> = {
  admin: 'Administrator', catalogue: 'Catalogue', warehouse: 'Warehouse', support: 'Support', finance: 'Finance',
};

function RolePermissions() {
  const permissions = useResource<{ roles: string[]; capabilities: { area: string; roles: string[] }[] }>(
    '/admin/staff/permissions',
  );
  if (!permissions.data) return <LoadState error={permissions.error} retry={permissions.reload} />;
  const { capabilities, roles: accessRoles } = permissions.data;
  return (
    <GridTable headings={['Capability', ...accessRoles.map((role) => roleName[role] ?? role)]}>
      {capabilities.map((capability) => (
        <tr key={capability.area}>
          <th scope="row">{capability.area}</th>
          {accessRoles.map((role) => {
            const allowed = capability.roles.includes(role);
            return <td key={role} className={allowed ? 'staff-role-granted' : 'staff-role-restricted'}>
              {allowed ? 'Allowed' : 'Restricted'}
            </td>;
          })}
        </tr>
      ))}
    </GridTable>
  );
}

export function StaffTeam({ me }: { me: Staff }) {
  const users = useResource<{ users: Staff[] }>('/admin/staff');
  const preferences = useResource<StaffPreferences>('/admin/profile/preferences');
  const [invite, setInvite] = useState(false);
  const [selected, setSelected] = useState<Staff | null>(null);
  const [manageView, setManageView] = useState<'account' | 'sessions' | 'deactivate'>('account');
  const [token, setToken] = useState('');
  const canManageAdmins = me.isSuperAdmin || !users.data?.users.some((user) => user.isSuperAdmin);
  const availableRoles = roles.filter((role) => role !== 'admin' || canManageAdmins);
  const staffPath = selected ? '/admin/staff/' + encodeURIComponent(selected.id) : '';
  return (
    <div className="staff-team live-stack">
      <Panel
        title="Staff access"
        tools={
          <ActionButton
            onClick={() => {
              setInvite(true);
              setToken('');
            }}
          >
            Invite staff
          </ActionButton>
        }
      >
        {users.data ? (
          <GridTable
            headings={['Staff', 'Role', 'Access', 'Actions']}
            empty={users.data.users.length ? undefined : 'No staff accounts.'}
          >
            {users.data.users.map((u) => (
              <tr key={u.id}>
                <td>
                  <strong>{u.name}</strong>
                  <small>{u.email}</small>
                </td>
                <td>{u.isSuperAdmin ? 'Super Admin' : roleName[u.role] ?? u.role}</td>
                <td>{u.active ? u.verified ? 'Active' : 'Invitation pending' : 'Inactive'}</td>
                <td>
                  {u.id === me.id ? <a className="text-link" href="#settings/profile">Your profile</a> :
                    u.active && !u.isSuperAdmin && (u.role !== 'admin' || canManageAdmins) && (
                      <ActionButton onClick={() => { setSelected(u); setManageView('account'); setToken(''); }}
                        aria-label={'Manage ' + u.name}>Manage</ActionButton>
                    )}
                </td>
              </tr>
            ))}
          </GridTable>
        ) : (
          <LoadState error={users.error} retry={users.reload} />
        )}
        {invite && (
          <Editor
            title="Invite staff"
            close={() => {
              setInvite(false);
              setToken('');
            }}
          >
            {token ? (
              <div className="live-stack">
                <p>Use this local enrolment token on the staff sign-in screen.</p>
                <code className="secret-output">{token}</code>
              </div>
            ) : (
              <TaskForm
                submit="Create invitation"
                action={async (f) => {
                  const res = await save<{ ok: boolean; devToken?: string }>('/admin/staff/invite', {
                    email: formText(f, 'email'),
                    name: formText(f, 'name'),
                    role: formText(f, 'role'),
                  });
                  users.reload();
                  if (res.devToken) setToken(res.devToken);
                  else setInvite(false);
                }}
              >
                <Field label="Staff name" name="name" required />
                <Field label="Work email" type="email" name="email" required />
                <SelectField label="Role" name="role" defaultValue="support">
                  {availableRoles.map((r) => (
                    <option key={r} value={r}>{roleName[r]}</option>
                  ))}
                </SelectField>
              </TaskForm>
            )}
          </Editor>
        )}
        {selected && (
          <Editor title={manageView === 'sessions' ? 'Staff sessions' : manageView === 'deactivate'
            ? 'Deactivate staff access' : 'Manage staff access'}
            description={selected.name + ' · ' + selected.email} close={() => { setSelected(null); setToken(''); }}>
            {manageView === 'account' && <div className="live-stack">
              <TaskForm submit="Save role" success="Staff role updated." action={async (form) => {
                const next = await save<{ role: string }>(staffPath + '/role', {
                  role: formText(form, 'role'), previousRole: selected.role,
                }, 'PATCH');
                setSelected({ ...selected, role: next.role });
                users.reload();
              }}>
                <SelectField label="Staff role" name="role" defaultValue={selected.role}>
                  {availableRoles.map((role) => <option key={role} value={role}>{roleName[role]}</option>)}
                </SelectField>
              </TaskForm>
              {selected.verified ? (
                <TaskForm submit="Send recovery email" success="Recovery email requested." action={async () => {
                  await save(staffPath + '/recovery', {});
                }}>
                  <p className="live-help">Send a single-use password reset code to this work email.</p>
                </TaskForm>
              ) : (
                <TaskForm submit="Resend invitation" success="Invitation sent." action={async () => {
                  const res = await save<{ devToken?: string }>('/admin/staff/invite', {
                    email: selected.email, name: selected.name, role: selected.role,
                  });
                  if (res.devToken) setToken(res.devToken);
                }}>
                  {token && <code className="secret-output">{token}</code>}
                </TaskForm>
              )}
              <div className="staff-team-actions">
                {selected.verified && <ActionButton onClick={() => setManageView('sessions')}>View active sessions</ActionButton>}
                <ActionButton onClick={() => setManageView('deactivate')}>Deactivate access</ActionButton>
              </div>
            </div>}
            {manageView === 'sessions' && <div className="live-stack">
              <StaffSessions path={staffPath + '/sessions'} preferences={preferences.data} />
              <ActionButton onClick={() => setManageView('account')}>Back to staff access</ActionButton>
            </div>}
            {manageView === 'deactivate' && <div className="live-stack">
            <TaskForm
              submit="Deactivate account"
              action={async () => {
                await save(staffPath + '/deactivate', {});
                setSelected(null);
                users.reload();
              }}
            >
              <p>End all sessions and remove staff access for {selected.name}?</p>
            </TaskForm>
            <ActionButton onClick={() => setManageView('account')}>Back to staff access</ActionButton>
            </div>}
          </Editor>
        )}
      </Panel>
      <Panel title="Role permissions">
        <p className="settings-intro">Each staff account has one role. WorkSpace applies these permissions across the site.</p>
        <RolePermissions />
      </Panel>
    </div>
  );
}
export interface PendingRefund {
  id: string;
  amount: number;
  external_id: string;
  reason: string;
}
export function RefundStatusForm({ refund, reload }: { refund: PendingRefund; reload: () => void }) {
  return <TaskForm submit="Check refund" success="Provider refund checked." action={async form => {
    const externalId = formText(form, 'externalId');
    await save('/admin/finance/refunds/' + encodeURIComponent(refund.id) + '/reconcile', externalId ? { externalId } : {});
    reload();
  }}>
    {!refund.external_id && <Field label="Provider refund ID" name="externalId" required />}
  </TaskForm>;
}

export function FinanceLedger({ view = 'ledger' }: { view?: 'ledger' | 'refunds' | 'payments' }) {
  const list = useResource<{
    entries: {
      order_id: string;
      reference: string;
      kind: string;
      amount: number;
      currency: string;
      provider: string;
      external_ref: string;
      created_at: string;
    }[];
    exceptions: { order_id: string; external_id: string; reference: string; expires_at: string }[];
    pendingRefunds: (PendingRefund & { order_id: string; reference: string; currency: string })[];
  }>('/admin/finance', true);
  return (
    <>
      {list.error && <LoadState error={list.error} retry={list.reload} stale={Boolean(list.data)} />}
      {!list.data && !list.error && <LoadState retry={list.reload} />}
      {view === 'ledger' && list.data && <Panel
        title="Payment ledger"
        tools={
          <ActionButton variant="default" onClick={list.reload}>
            Refresh
          </ActionButton>
        }
      >
        {list.data ? (
          <GridTable
            headings={['Order', 'Event', 'Amount', 'Provider reference']}
            empty={list.data.entries.length ? undefined : 'No payment events.'}
          >
            {list.data.entries.map((e, i) => (
              <tr key={i}>
                <td>
                  <a className="text-link" href={'#orders/' + encodeURIComponent(e.order_id) + '?from=finance'}>{e.reference}</a>
                  <small>{new Date(e.created_at).toLocaleDateString('en-GB')}</small>
                </td>
                <td>{e.kind}</td>
                <td>{money(e.amount,e.currency)}</td>
                <td>
                  {e.provider}
                  <small>{e.external_ref}</small>
                </td>
              </tr>
            ))}
          </GridTable>
        ) : null}
      </Panel>}
      {list.data && (
        <>
          {view !== 'refunds' && <Panel title="Unresolved payment handoffs">
            <GridTable
              headings={['Order', 'Provider reference', 'Expired at', 'Status check']}
              empty={list.data.exceptions.length ? undefined : 'No unresolved handoffs.'}
            >
              {list.data.exceptions.map((e) => (
                <tr key={e.order_id}>
                  <td><a className="text-link" href={'#orders/' + encodeURIComponent(e.order_id) + '?from=payments'}>{e.reference}</a></td>
                  <td>{e.external_id}</td>
                  <td>{new Date(e.expires_at).toLocaleString('en-GB')}</td>
                  <td>
                    <TaskForm
                      submit="Check provider"
                      success="Provider checked."
                      action={async (form) => {
                        const externalId = formText(form, 'externalId');
                        await save(
                          '/admin/orders/' + encodeURIComponent(e.order_id) + '/reconcile',
                          externalId ? { externalId } : {},
                        );
                        list.reload();
                      }}
                    >
                      {e.external_id.startsWith('setup-') && (
                        <Field label="Provider order ID, if known" name="externalId" />
                      )}
                    </TaskForm>
                  </td>
                </tr>
              ))}
            </GridTable>
          </Panel>}
          {view !== 'payments' && <Panel title="Pending refunds" tools={<a className="text-link" href="#activity?area=orders&action=refund">Refund activity</a>}>
            <GridTable
              headings={['Order', 'Amount', 'Reason', 'Provider reference', 'Status check']}
              empty={list.data.pendingRefunds.length ? undefined : 'No pending refunds.'}
            >
              {list.data.pendingRefunds.map((e) => (
                <tr key={e.id}>
                  <td><a className="text-link" href={'#finance/refunds/' + encodeURIComponent(e.order_id) + '?refund=' + encodeURIComponent(e.id)}>
                    {e.reference || e.order_id}
                  </a></td>
                  <td>{money(e.amount,e.currency)}</td>
                  <td>{e.reason}</td>
                  <td>{e.external_id || 'Awaiting confirmation'}</td>
                  <td>
                    <RefundStatusForm refund={e} reload={list.reload} />
                  </td>
                </tr>
              ))}
            </GridTable>
          </Panel>}
        </>
      )}
    </>
  );
}
