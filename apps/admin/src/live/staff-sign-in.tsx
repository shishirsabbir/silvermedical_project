import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type ReactNode } from 'react';
import { BrandLogo } from '@silver-medical/ui/brand';
import { Button, InfoBar, Input } from 'tilework-ui';
import { ArrowRight, Check, Eye, EyeOff } from 'lucide-react';
import logo from '../../../storefront/public/brand/silver-medical.svg';
import { ApiError, formText, save } from './api';
import { Field, TaskForm } from './kit';
import type { Staff } from './team';
import './staff-sign-in.css';

function PasswordField({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="auth-password tilework-field-label">
      <label htmlFor={id}>{label}</label>
      <div className="auth-password-control">
        <Input {...props} id={id} type={visible ? 'text' : 'password'} />
        <Button
          type="button"
          variant="subtle"
          className="auth-password-toggle"
          aria-controls={id}
          aria-label={visible ? 'Hide password' : 'Show password'}
          onClick={() => setVisible((current) => !current)}
        >
          {visible ? <EyeOff size={21} aria-hidden="true" /> : <Eye size={21} aria-hidden="true" />}
        </Button>
      </div>
    </div>
  );
}

function AuthLayout({ children, setup = false }: { children: ReactNode; setup?: boolean }) {
  return (
    <main className={'staff-access staff-access--sign-in' + (setup ? ' staff-access--setup' : '')}>
      <section className="auth-panel" aria-labelledby="auth-title">
        <div className="auth-brand">
          <BrandLogo size={310} src={logo} />
          <span className="auth-workspace-wordmark">Work<strong>Space</strong></span>
        </div>
        <div className="auth-body">{children}</div>
      </section>
      <div className="auth-still-life" aria-hidden="true" />
    </main>
  );
}

export type SetupAccess = 'complete' | 'token' | 'local' | 'https' | 'configuration' | 'local-only';

export function WorkspaceSetup({ access, onComplete }: {
  access: Exclude<SetupAccess, 'complete'>;
  onComplete: () => void;
}) {
  const [step, setStep] = useState<'welcome' | 'token' | 'account' | 'complete'>('welcome');
  const [token, setToken] = useState('');
  const [completedElsewhere, setCompletedElsewhere] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const needsToken = access === 'token';
  const unavailable = access === 'https' ? 'Open WorkSpace over HTTPS to continue.' :
    access === 'configuration' ? 'Ask your deployment operator to configure the setup token and restart the API.' :
    access === 'local-only' ? 'Open WorkSpace on the development machine to continue.' : '';
  const title = completedElsewhere || step === 'complete' ? 'WorkSpace is ready' :
    step === 'token' ? 'Verify setup token' :
    step === 'account' ? 'Create your Super Admin' : 'Set up WorkSpace';
  useEffect(() => { heading.current?.focus(); }, [title]);

  async function submit(path: string, body: unknown) {
    try {
      await save(path, body);
      return true;
    } catch (error) {
      if (!(error instanceof ApiError) || error.status !== 409) throw error;
      setToken('');
      setCompletedElsewhere(true);
      return false;
    }
  }

  return (
    <AuthLayout setup>
      <h1 id="auth-title" tabIndex={-1} ref={heading}>{title}</h1>
      {completedElsewhere || step === 'complete' ? (
        <>
          <p>{completedElsewhere ? 'An administrator has already set up this workspace.' :
            'Your Super Admin account is ready. Sign in with the work email and password you just created.'}</p>
          <Button type="button" variant="primary" className="setup-continue" onClick={onComplete}>
            Staff sign in <ArrowRight size={18} aria-hidden="true" />
          </Button>
        </>
      ) : step === 'welcome' ? (
        <>
          <p>Create the first administrator account to manage your catalogue, delivery and staff access.</p>
          <ol className="setup-steps">
            {needsToken && <li>Verify your deployment setup token</li>}
            <li>Create your Super Admin account</li>
            <li>Sign in to WorkSpace</li>
          </ol>
          {unavailable ? <InfoBar severity="warning">{unavailable}</InfoBar> :
            <Button type="button" variant="primary" className="setup-continue"
              onClick={() => setStep(needsToken ? 'token' : 'account')}>
              Get started <ArrowRight size={18} aria-hidden="true" />
            </Button>}
        </>
      ) : step === 'token' ? (
        <>
          <p>Enter the setup token provided by your deployment operator.</p>
          <TaskForm key="setup-token" submit="Verify and continue" action={async (form) => {
            const value = String(form.get('token') ?? '');
            if (!await submit('/staff/setup/verify', { token: value })) return;
            setToken(value);
            setStep('account');
          }}>
            <PasswordField label="Setup token" name="token" autoComplete="off" required />
          </TaskForm>
          <Button type="button" variant="subtle" className="auth-switch" onClick={() => setStep('welcome')}>
            Back to welcome
          </Button>
        </>
      ) : (
        <>
          <p>This account manages WorkSpace and can invite staff.</p>
          <TaskForm key="setup-account" submit="Create Super Admin" action={async (form) => {
            const password = String(form.get('password') ?? '');
            if (password !== form.get('confirmPassword')) throw new Error('The passwords must match.');
            const created = await submit('/staff/setup', {
              token, name: formText(form, 'name'), email: formText(form, 'email'), password,
            });
            setToken('');
            if (created) setStep('complete');
          }}>
            {needsToken && <p className="setup-verified"><Check size={16} aria-hidden="true" /> Setup token verified</p>}
            <Field label="Full name" name="name" autoComplete="name" maxLength={160} required />
            <Field label="Work email" name="email" type="email" autoComplete="username" maxLength={254} required />
            <PasswordField label="Password" name="password" autoComplete="new-password" minLength={10}
              maxLength={128} aria-describedby="setup-password-help" required />
            <small id="setup-password-help" className="setup-field-help">Use 10 to 128 characters.</small>
            <PasswordField label="Confirm password" name="confirmPassword" autoComplete="new-password" minLength={10} maxLength={128} required />
          </TaskForm>
          <Button type="button" variant="subtle" className="auth-switch" onClick={() => {
            setToken('');
            setStep(needsToken ? 'token' : 'welcome');
          }}>Back</Button>
        </>
      )}
    </AuthLayout>
  );
}

export function SignIn({ onSession }: { onSession: (user: Staff) => void }) {
  const [view, setView] = useState<'login' | 'enrol' | 'recovery' | 'reset'>('login');
  const [requestedRecovery, setRequestedRecovery] = useState(false);
  const [resetComplete, setResetComplete] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const changedForm = useRef(false);
  const titles = {
    login: 'Staff sign in',
    enrol: 'Accept invitation',
    recovery: 'Recover your account',
    reset: 'Choose a new password',
  };
  function changeForm(next: typeof view) {
    changedForm.current = true;
    setView(next);
  }
  useEffect(() => {
    if (changedForm.current) heading.current?.focus();
  }, [view]);

  return (
    <AuthLayout>
          <h1 id="auth-title" ref={heading} tabIndex={-1}>
            {titles[view]}
          </h1>
          {view === 'enrol' && (
            <TaskForm
              key="enrol"
              submit="Activate staff account"
              action={async (form) => {
                const { user } = await save<{ user: Staff }>('/staff/enrol', {
                  token: formText(form, 'token'),
                  password: String(form.get('password')),
                });
                onSession(user);
              }}
            >
              <Field label="Invitation token" name="token" autoComplete="off" required />
              <PasswordField label="New password" name="password" autoComplete="new-password"
                minLength={10} maxLength={128} required />
            </TaskForm>
          )}
          {view === 'login' && <>
            {resetComplete && <InfoBar severity="success">Password updated. Sign in with your new password.</InfoBar>}
            <TaskForm
              key="login"
              submit="Sign in"
              action={async (form) => {
                const { user } = await save<{ user: Staff }>('/staff/login', {
                  email: formText(form, 'email'),
                  password: String(form.get('password')),
                });
                onSession(user);
              }}
            >
              <Field label="Work email" name="email" type="email" autoComplete="username" required />
              <PasswordField label="Password" name="password" autoComplete="current-password" required />
            </TaskForm>
            <Button type="button" variant="subtle" className="auth-switch" onClick={() => changeForm('recovery')}>
              Forgot your password?
            </Button>
            <Button type="button" variant="subtle" className="auth-switch" onClick={() => changeForm('enrol')}>
              Accept a staff invitation
            </Button>
          </>}
          {view === 'recovery' && <>
            <p>Request a single-use recovery code at your work email.</p>
            <TaskForm key="recover-staff" submit="Send recovery code" action={async (form) => {
              await save('/staff/forgot', { email: formText(form, 'email') });
              setRequestedRecovery(true);
              changeForm('reset');
            }}>
              <Field label="Work email" name="email" type="email" autoComplete="username" maxLength={254} required />
            </TaskForm>
            <Button type="button" variant="subtle" className="auth-switch" onClick={() => changeForm('reset')}>
              I have a recovery code
            </Button>
          </>}
          {view === 'reset' && <>
            {requestedRecovery && <InfoBar severity="info">If that address has an active staff account, a recovery code will be sent to it.</InfoBar>}
            <TaskForm key="reset-staff" submit="Reset password" action={async (form) => {
              const password = String(form.get('password') ?? '');
              if (password !== form.get('confirmPassword')) throw new Error('The passwords must match.');
              await save('/staff/reset', { code: formText(form, 'code'), password });
              setResetComplete(true);
              setRequestedRecovery(false);
              changeForm('login');
            }}>
              <Field label="Recovery code" name="code" autoComplete="one-time-code" maxLength={160} required />
              <PasswordField label="New password" name="password" autoComplete="new-password" minLength={10}
                maxLength={128} aria-describedby="recovery-password-help" required />
              <small id="recovery-password-help" className="setup-field-help">Use 10 to 128 characters.</small>
              <PasswordField label="Confirm password" name="confirmPassword" autoComplete="new-password"
                minLength={10} maxLength={128} required />
            </TaskForm>
          </>}
          {view !== 'login' && (
            <Button type="button" variant="subtle" className="auth-switch" onClick={() => changeForm('login')}>
              Back to sign in
            </Button>
          )}
    </AuthLayout>
  );
}
