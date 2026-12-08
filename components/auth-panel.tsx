'use client';

import { useState } from 'react';
import { createClient } from '@/lib/supabase/browser';
import {
  computeDefaultLevel,
  getAcademicSessions,
  LASU_DEPARTMENTS,
  SECURITY_QUESTIONS,
  type EntryMode,
} from '@/lib/academic';
import { normalizeMatric, studentAuthEmail } from '@/lib/identity';
import { BrandLockup } from './brand';
import { Icon } from './icons';

import {
  DEMO_PROFILES,
  type DemoProfileGroup,
  type DemoProfileKey,
} from '@/lib/demo-profiles';

const ACADEMIC_SESSIONS = getAcademicSessions();

const ALL_LEVELS = [
  { value: '100', label: '100 Level' },
  { value: '200', label: '200 Level' },
  { value: '300', label: '300 Level' },
  { value: '400', label: '400 Level' },
] as const;

type PanelMode = 'login' | 'register' | 'recover';
type RecoveryStep = 'lookup' | 'question' | 'admin_request';

export function AuthPanel() {
  const [kind, setKind] = useState<'student' | 'staff'>('student');
  const [mode, setMode] = useState<PanelMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Student registration fields
  const [name, setName] = useState('');
  const [department, setDepartment] = useState<string>(LASU_DEPARTMENTS[0]);
  const [entryMode, setEntryMode] = useState<EntryMode>('utme');
  const [session, setSession] = useState<string>(ACADEMIC_SESSIONS[0] ?? '2026/2027');
  const [level, setLevel] = useState<string>(() =>
    computeDefaultLevel(ACADEMIC_SESSIONS[0] ?? '2026/2027', 'utme')
  );
  const [securityQuestion, setSecurityQuestion] = useState<string>(
    SECURITY_QUESTIONS[0]
  );
  const [securityAnswer, setSecurityAnswer] = useState('');

  // Non-email Forgot Password recovery state
  const [recoveryStep, setRecoveryStep] = useState<RecoveryStep>('lookup');
  const [foundQuestion, setFoundQuestion] = useState<string | null>(null);
  const [recoveryAnswer, setRecoveryAnswer] = useState('');
  const [recoveryPassword, setRecoveryPassword] = useState('');
  const [recoveryConfirm, setRecoveryConfirm] = useState('');
  const [recoveryNote, setRecoveryNote] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);

  const [status, setStatus] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [demoLoadingKey, setDemoLoadingKey] = useState<DemoProfileKey | null>(null);
  const [demoGroup, setDemoGroup] = useState<'all' | DemoProfileGroup>('all');

  async function handleDemoSignIn(roleKey: DemoProfileKey) {
    if (busy || demoLoadingKey) return;
    setStatus(null);
    setDemoLoadingKey(roleKey);
    try {
      const res = await fetch('/api/auth/demo-signin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roleKey }),
      });
      const payload = (await res.json()) as {
        error?: string;
        redirectTo?: string;
      };
      if (!res.ok || !payload.redirectTo) {
        setStatus({
          type: 'error',
          text: payload.error || 'Demo sign-in is currently unavailable.',
        });
        return;
      }
      window.location.assign(payload.redirectTo);
    } catch {
      setStatus({
        type: 'error',
        text: 'Network error while signing into demo workspace.',
      });
    } finally {
      setDemoLoadingKey(null);
    }
  }

  function switchKind(nextKind: 'student' | 'staff') {
    setKind(nextKind);
    setMode((prev) => (prev === 'register' && nextKind === 'staff' ? 'login' : prev));
    setIdentifier('');
    setPassword('');
    setRecoveryStep('lookup');
    setFoundQuestion(null);
    setStatus(null);
  }

  function switchMode(nextMode: PanelMode) {
    setMode(nextMode);
    setRecoveryStep('lookup');
    setFoundQuestion(null);
    setRecoveryAnswer('');
    setRecoveryPassword('');
    setRecoveryConfirm('');
    setRecoveryNote('');
    setStatus(null);
  }

  function handleEntryModeChange(nextEntryMode: EntryMode) {
    setEntryMode(nextEntryMode);
    setLevel(computeDefaultLevel(session, nextEntryMode));
  }

  function handleSessionChange(nextSession: string) {
    setSession(nextSession);
    setLevel(computeDefaultLevel(nextSession, entryMode));
  }

  async function submitAuth(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    setBusy(true);

    const supabase = createClient();
    const cleanMatric = normalizeMatric(identifier);
    const email =
      kind === 'student'
        ? studentAuthEmail(cleanMatric)
        : identifier.trim().toLowerCase();

    try {
      if (mode === 'register') {
        if (kind !== 'student') {
          throw new Error('Staff accounts are provisioned by an administrator.');
        }
        if (cleanMatric.length < 4) {
          throw new Error('Enter a valid matriculation or registration number.');
        }
        if (securityAnswer.trim().length < 2) {
          throw new Error(
            'Provide a security answer (at least 2 characters) for password recovery.'
          );
        }

        const effectiveLevel =
          entryMode === 'direct_entry' && Number(level) < 200 ? '200' : level;

        // Programmatic server-side student & profile creation avoids browser session conflicts.
        const regRes = await fetch('/api/auth/register-student', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fullName: name.trim(),
            matricNo: cleanMatric,
            department,
            entryMode,
            admissionSession: session,
            level: effectiveLevel,
            password,
            securityQuestion,
            securityAnswer: securityAnswer.trim(),
          }),
        });

        if (regRes.status !== 503) {
          const regPayload = (await regRes.json()) as {
            error?: string;
            matricNo?: string;
          };
          if (!regRes.ok) {
            throw new Error(regPayload.error || 'Unable to create student account.');
          }
          setIdentifier(regPayload.matricNo || cleanMatric);
          setStatus({
            type: 'success',
            text: `Account created for ${regPayload.matricNo || cleanMatric}. Sign in with your password to open your dashboard.`,
          });
          setMode('login');
          setPassword('');
          return;
        }

        throw new Error(
          'Student registration is temporarily unavailable because the server provisioning service is not configured. Please contact the administrator.'
        );
      } else {
        const { data, error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) {
          if (/invalid login credentials/i.test(error.message)) {
            throw new Error(
              kind === 'student'
                ? 'Invalid matriculation number or password. Check your details or use Forgot Password.'
                : 'Invalid staff email or password.'
            );
          }
          throw error;
        }

        if (!data.session) {
          throw new Error(
            'Sign-in succeeded, but no active session cookie was established. Please verify Supabase email confirmation settings.'
          );
        }

        if (kind === 'student') {
          // Ensure student profile exists before navigating so /dashboard never bounces back.
          await supabase.rpc('ensure_student_profile');
        }

        window.location.assign('/dashboard');
      }
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to authenticate.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function submitRecoveryLookup(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    setBusy(true);

    try {
      const res = await fetch('/api/auth/recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'lookup',
          accountType: kind,
          identifier,
        }),
      });
      const payload = (await res.json()) as {
        error?: string;
        found?: boolean;
        hasQuestion?: boolean;
        securityQuestion?: string | null;
      };

      if (!res.ok) {
        throw new Error(payload.error || 'Unable to check account recovery options.');
      }

      if (!payload.found) {
        throw new Error(
          kind === 'student'
            ? 'No student account matches that matriculation/registration number.'
            : 'No staff account matches that email or staff ID.'
        );
      }

      if (payload.hasQuestion && payload.securityQuestion) {
        setFoundQuestion(payload.securityQuestion);
        setRecoveryStep('question');
      } else {
        setFoundQuestion(null);
        setRecoveryStep('admin_request');
      }
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Recovery lookup failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function submitSecurityReset(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);

    if (recoveryPassword.length < 8) {
      setStatus({ type: 'error', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (recoveryPassword !== recoveryConfirm) {
      setStatus({ type: 'error', text: 'New passwords do not match.' });
      return;
    }

    setBusy(true);
    try {
      const res = await fetch('/api/auth/recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'verify_and_reset',
          accountType: kind,
          identifier,
          answer: recoveryAnswer,
          newPassword: recoveryPassword,
        }),
      });
      const payload = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to verify your security answer.');
      }

      setMode('login');
      setPassword('');
      setRecoveryStep('lookup');
      setRecoveryAnswer('');
      setRecoveryPassword('');
      setRecoveryConfirm('');
      setStatus({
        type: 'success',
        text: payload.message || 'Password updated. Sign in with your new password.',
      });
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Password reset failed.',
      });
    } finally {
      setBusy(false);
    }
  }

  async function submitAdminResetRequest(e: React.FormEvent) {
    e.preventDefault();
    setStatus(null);
    setBusy(true);

    try {
      const res = await fetch('/api/auth/recovery', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'request_admin_reset',
          accountType: kind,
          identifier,
          note: recoveryNote,
        }),
      });
      const payload = (await res.json()) as { error?: string; message?: string };
      if (!res.ok) {
        throw new Error(payload.error || 'Unable to submit administrator reset request.');
      }

      setStatus({
        type: 'success',
        text:
          payload.message ||
          'Administrator password reset request submitted. Contact your department admin for your temporary password.',
      });
      setRecoveryNote('');
    } catch (err) {
      setStatus({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to submit reset request.',
      });
    } finally {
      setBusy(false);
    }
  }

  const isRegister = mode === 'register' && kind === 'student';
  const isRecover = mode === 'recover';
  const levelOptions =
    entryMode === 'direct_entry'
      ? ALL_LEVELS.filter((item) => Number(item.value) >= 200)
      : ALL_LEVELS;

  return (
    <section className="card-elevated auth-card" aria-labelledby="auth-heading">
      <div className="auth-brand-banner">
        <BrandLockup size={62} align="center" />
      </div>

      <div className="auth-brand-row">
        <div className="auth-brand-id">
          <h2 id="auth-heading">
            {isRecover
              ? 'Password recovery'
              : isRegister
                ? 'Student registration'
                : 'Portal sign-in'}
          </h2>
          <p>
            {isRecover
              ? 'Non-email account verification & admin reset'
              : kind === 'student'
                ? 'Matriculation number authentication'
                : 'LASU staff institutional credentials'}
          </p>
        </div>
        <span className="auth-badge">
          <Icon name="lock" size={11} />
          <span>TLS Secured</span>
        </span>
      </div>

      <div className="segment" role="tablist" aria-label="Account type">
        <button
          type="button"
          role="tab"
          aria-selected={kind === 'student'}
          className={kind === 'student' ? 'active' : ''}
          onClick={() => switchKind('student')}
        >
          <Icon name="graduation" size={15} />
          <span>Student</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={kind === 'staff'}
          className={kind === 'staff' ? 'active' : ''}
          onClick={() => switchKind('staff')}
        >
          <Icon name="shield" size={15} />
          <span>Staff / Adviser</span>
        </button>
      </div>

      {isRecover ? (
        <div className="recovery-panel">
          {recoveryStep === 'lookup' ? (
            <form className="auth-form" onSubmit={submitRecoveryLookup}>
              <div className="field">
                <div className="field-header">
                  <label htmlFor="recover-identifier">
                    {kind === 'student'
                      ? 'Matriculation / Registration number'
                      : 'Staff email or Staff ID'}
                  </label>
                  <span className="field-hint">No email required</span>
                </div>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name={kind === 'student' ? 'hash' : 'mail'} size={16} />
                  </span>
                  <input
                    id="recover-identifier"
                    type="text"
                    className={`has-icon ${kind === 'student' ? 'is-matric' : ''}`}
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      kind === 'student' ? 'CSC/26/0001' : 'name@lasu.edu.ng or STAFF/001'
                    }
                    spellCheck={false}
                  />
                </div>
              </div>

              <button
                type="submit"
                className="primary-button auth-submit"
                disabled={busy}
              >
                <span>{busy ? 'Checking account…' : 'Continue recovery'}</span>
                <Icon name="arrow" size={16} />
              </button>
            </form>
          ) : null}

          {recoveryStep === 'question' ? (
            <form className="auth-form" onSubmit={submitSecurityReset}>
              <div className="recovery-question-box">
                <span>Security question</span>
                <strong>{foundQuestion}</strong>
              </div>

              <div className="field">
                <label htmlFor="recover-answer">Your security answer</label>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="shield" size={16} />
                  </span>
                  <input
                    id="recover-answer"
                    type="text"
                    className="has-icon"
                    required
                    value={recoveryAnswer}
                    onChange={(e) => setRecoveryAnswer(e.target.value)}
                    placeholder="Enter your answer"
                    autoComplete="off"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="recover-new-password">New password</label>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="lock" size={16} />
                  </span>
                  <input
                    id="recover-new-password"
                    type={showRecoveryPassword ? 'text' : 'password'}
                    className="has-icon has-trailing"
                    required
                    minLength={8}
                    value={recoveryPassword}
                    onChange={(e) => setRecoveryPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    autoComplete="new-password"
                  />
                  <button
                    type="button"
                    className="input-trailing"
                    onClick={() => setShowRecoveryPassword((prev) => !prev)}
                    aria-label={showRecoveryPassword ? 'Hide password' : 'Show password'}
                  >
                    <Icon name={showRecoveryPassword ? 'eyeOff' : 'eye'} size={16} />
                  </button>
                </div>
              </div>

              <div className="field">
                <label htmlFor="recover-confirm-password">Confirm new password</label>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="lock" size={16} />
                  </span>
                  <input
                    id="recover-confirm-password"
                    type={showRecoveryPassword ? 'text' : 'password'}
                    className="has-icon"
                    required
                    minLength={8}
                    value={recoveryConfirm}
                    onChange={(e) => setRecoveryConfirm(e.target.value)}
                    placeholder="Re-enter new password"
                    autoComplete="new-password"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="primary-button auth-submit"
                disabled={busy}
              >
                <span>{busy ? 'Verifying…' : 'Reset password'}</span>
                <Icon name="checkCircle" size={16} />
              </button>

              <button
                type="button"
                className="ghost-button"
                onClick={() => {
                  setStatus(null);
                  setRecoveryStep('admin_request');
                }}
              >
                Forgot your security answer? Request administrator reset
              </button>
            </form>
          ) : null}

          {recoveryStep === 'admin_request' ? (
            <form className="auth-form" onSubmit={submitAdminResetRequest}>
              <div className="recovery-question-box">
                <span>Administrator reset request</span>
                <strong>
                  No self-service security question is active for{' '}
                  <span className="mono">{identifier}</span>. Submit a reset request
                  to your departmental administrator.
                </strong>
              </div>

              <div className="field">
                <div className="field-header">
                  <label htmlFor="recover-note">Verification note (optional)</label>
                  <span className="field-hint">Department, level, or adviser</span>
                </div>
                <textarea
                  id="recover-note"
                  maxLength={400}
                  value={recoveryNote}
                  onChange={(e) => setRecoveryNote(e.target.value)}
                  placeholder="e.g. 200 Level Direct Entry, Computer Science — need password reset"
                />
              </div>

              <button
                type="submit"
                className="primary-button auth-submit"
                disabled={busy}
              >
                <span>{busy ? 'Submitting…' : 'Send admin reset request'}</span>
                <Icon name="send" size={15} />
              </button>
            </form>
          ) : null}
        </div>
      ) : (
        <form className="auth-form" onSubmit={submitAuth}>
          {isRegister ? (
            <>
              <div className="field">
                <label htmlFor="reg-name">Full name</label>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="user" size={16} />
                  </span>
                  <input
                    id="reg-name"
                    type="text"
                    className="has-icon"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Tunde Adewale"
                    autoComplete="name"
                  />
                </div>
              </div>

              <div className="field">
                <label htmlFor="reg-dept">Department</label>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="building" size={16} />
                  </span>
                  <select
                    id="reg-dept"
                    className="has-icon"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                  >
                    {LASU_DEPARTMENTS.map((dept) => (
                      <option key={dept} value={dept}>
                        {dept}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="form-grid-2">
                <div className="field">
                  <label htmlFor="reg-entry-mode">Entry mode</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <Icon name="graduation" size={16} />
                    </span>
                    <select
                      id="reg-entry-mode"
                      className="has-icon"
                      value={entryMode}
                      onChange={(e) =>
                        handleEntryModeChange(e.target.value as EntryMode)
                      }
                    >
                      <option value="utme">UTME (100 Level)</option>
                      <option value="direct_entry">Direct Entry (DE)</option>
                    </select>
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="reg-session">Admission session</label>
                  <div className="input-wrap">
                    <span className="input-icon">
                      <Icon name="calendar" size={16} />
                    </span>
                    <select
                      id="reg-session"
                      className="has-icon mono"
                      value={session}
                      onChange={(e) => handleSessionChange(e.target.value)}
                    >
                      {ACADEMIC_SESSIONS.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="field">
                <div className="field-header">
                  <label htmlFor="reg-level">Current / starting level</label>
                  <span className="field-hint">
                    {entryMode === 'direct_entry'
                      ? `DE starts at 200 Level (${session})`
                      : `UTME starts at 100 Level (${session})`}
                  </span>
                </div>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="layers" size={16} />
                  </span>
                  <select
                    id="reg-level"
                    className="has-icon"
                    value={level}
                    onChange={(e) => setLevel(e.target.value)}
                  >
                    {levelOptions.map((lvl) => (
                      <option key={lvl.value} value={lvl.value}>
                        {lvl.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </>
          ) : null}

          <div className="field">
            <div className="field-header">
              <label htmlFor="auth-identifier">
                {kind === 'student'
                  ? 'Matriculation / Registration number'
                  : 'Staff email address'}
              </label>
              {kind === 'student' ? (
                <span className="field-hint">Format: CSC/26/0001</span>
              ) : null}
            </div>
            <div className="input-wrap">
              <span className="input-icon">
                <Icon name={kind === 'student' ? 'hash' : 'mail'} size={16} />
              </span>
              <input
                id="auth-identifier"
                className={`has-icon ${kind === 'student' ? 'is-matric' : ''}`}
                required
                type={kind === 'student' ? 'text' : 'email'}
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={
                  kind === 'student' ? 'CSC/26/0001' : 'name@lasu.edu.ng'
                }
                autoComplete={kind === 'student' ? 'username' : 'email'}
                spellCheck={false}
              />
            </div>
          </div>

          <div className="field">
            <div className="field-header">
              <label htmlFor="auth-password">Password</label>
              {isRegister ? (
                <span className="field-hint">Minimum 8 characters</span>
              ) : (
                <button
                  type="button"
                  className="field-action-link"
                  onClick={() => switchMode('recover')}
                >
                  Forgot password?
                </button>
              )}
            </div>
            <div className="input-wrap">
              <span className="input-icon">
                <Icon name="lock" size={16} />
              </span>
              <input
                id="auth-password"
                className="has-icon has-trailing"
                required
                minLength={8}
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password"
                autoComplete={isRegister ? 'new-password' : 'current-password'}
              />
              <button
                type="button"
                className="input-trailing"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                <Icon name={showPassword ? 'eyeOff' : 'eye'} size={16} />
              </button>
            </div>
          </div>

          {isRegister ? (
            <>
              <div className="field">
                <div className="field-header">
                  <label htmlFor="reg-security-question">
                    Recovery security question
                  </label>
                  <span className="field-hint">Used instead of email</span>
                </div>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="shield" size={16} />
                  </span>
                  <select
                    id="reg-security-question"
                    className="has-icon"
                    value={securityQuestion}
                    onChange={(e) => setSecurityQuestion(e.target.value)}
                  >
                    {SECURITY_QUESTIONS.map((q) => (
                      <option key={q} value={q}>
                        {q}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="reg-security-answer">Security answer</label>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="check" size={16} />
                  </span>
                  <input
                    id="reg-security-answer"
                    type="text"
                    className="has-icon"
                    required
                    minLength={2}
                    value={securityAnswer}
                    onChange={(e) => setSecurityAnswer(e.target.value)}
                    placeholder="Answer remembered only by you"
                    autoComplete="off"
                  />
                </div>
              </div>
            </>
          ) : null}

          <button
            type="submit"
            className="primary-button auth-submit"
            disabled={busy}
          >
            <span>
              {busy
                ? 'Authenticating…'
                : isRegister
                  ? 'Create student account'
                  : 'Sign in to workspace'}
            </span>
            <Icon name="arrow" size={16} />
          </button>
        </form>
      )}

      {status ? (
        <div
          className={`notice ${status.type === 'error' ? 'error' : ''}`}
          role={status.type === 'error' ? 'alert' : 'status'}
        >
          <Icon
            name={status.type === 'error' ? 'alert' : 'checkCircle'}
            size={16}
          />
          <span>{status.text}</span>
        </div>
      ) : null}

      <div className="auth-footer">
        {isRecover ? (
          <>
            <span className="auth-footer-note">Remembered your credentials?</span>
            <button
              type="button"
              className="auth-switch-link"
              onClick={() => switchMode('login')}
            >
              Back to sign in
            </button>
          </>
        ) : kind === 'student' ? (
          <>
            <span className="auth-footer-note">
              {isRegister
                ? 'Already registered your matric number?'
                : 'New LASU student?'}
            </span>
            <button
              type="button"
              className="auth-switch-link"
              onClick={() => switchMode(isRegister ? 'login' : 'register')}
            >
              {isRegister ? 'Back to sign in' : 'Create student account'}
            </button>
          </>
        ) : (
          <span className="auth-footer-note">
            Staff accounts are provisioned by a university administrator.
          </span>
        )}
      </div>

      {!isRecover && !isRegister ? (
        <div className="demo-switcher" aria-label="One-click example profiles">
          <div className="demo-switcher-head">
            <span>One-click example profiles</span>
            <span className="demo-switcher-note">5 Depts · All roles</span>
          </div>
          <div className="demo-filter-tabs" role="tablist" aria-label="Filter demo roles">
            {(
              [
                { id: 'all', label: 'Key roles' },
                { id: 'leadership', label: 'Dean / Admin' },
                { id: 'hods', label: '5 HODs' },
                { id: 'lecturers', label: 'Lecturers' },
                { id: 'students', label: 'Students' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={demoGroup === tab.id}
                className={demoGroup === tab.id ? 'active' : ''}
                onClick={() => setDemoGroup(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <div className="demo-switcher-grid">
            {DEMO_PROFILES.filter((item) => {
              if (demoGroup === 'all') {
                return (
                  item.key === 'dean' ||
                  item.key === 'hod' ||
                  item.key === 'hod_swe' ||
                  item.key === 'lecturer' ||
                  item.key === 'lecturer_unassigned' ||
                  item.key === 'student' ||
                  item.key === 'student_at_risk' ||
                  item.key === 'admin'
                );
              }
              return item.group === demoGroup;
            }).map((item) => {
              const isItemBusy = demoLoadingKey === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  className="demo-switcher-btn"
                  disabled={busy || Boolean(demoLoadingKey)}
                  onClick={() => handleDemoSignIn(item.key)}
                >
                  <div className="demo-switcher-btn-top">
                    <strong>{isItemBusy ? 'Signing in…' : item.label}</strong>
                    <span className="demo-switcher-role">{item.roleBadge}</span>
                  </div>
                  <span className="demo-switcher-sub">{item.subtitle}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </section>
  );
}
