'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { createClient } from '@/lib/supabase/browser';
import { normalizeMatric, studentAuthEmail } from '@/lib/identity';
import { BrandLockup } from './brand';
import { Icon } from './icons';

const DEPARTMENTS = [
  'Computer Science',
  'Software Engineering',
  'Cybersecurity',
  'Data Science',
  'Information and Communication Technology',
] as const;

const LEVELS = [
  { value: '100', label: '100 Level' },
  { value: '200', label: '200 Level' },
  { value: '300', label: '300 Level' },
  { value: '400', label: '400 Level' },
  { value: '500', label: '500 Level' },
] as const;

export function AuthPanel() {
  const [kind, setKind] = useState<'student' | 'staff'>('student');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [department, setDepartment] = useState<string>(DEPARTMENTS[0]);
  const [level, setLevel] = useState<string>('100');
  const [session, setSession] = useState('2026/2027');
  const [status, setStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();

  function switchKind(nextKind: 'student' | 'staff') {
    setKind(nextKind);
    setMode('login');
    setIdentifier('');
    setPassword('');
    setStatus(null);
  }

  function switchMode(nextMode: 'login' | 'register') {
    setMode(nextMode);
    setStatus(null);
  }

  async function submit(e: React.FormEvent) {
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
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              account_type: 'student',
              full_name: name.trim(),
              matric_no: cleanMatric,
              department,
              programme: department,
              level,
              admission_session: session.trim(),
            },
          },
        });
        if (error) throw error;
        setStatus({
          type: 'success',
          text: 'Registration complete. Sign in with your matriculation number and password.',
        });
        setMode('login');
        setPassword('');
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) throw error;
        router.push('/dashboard');
        router.refresh();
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

  const isRegister = mode === 'register' && kind === 'student';

  return (
    <section className="card-elevated auth-card" aria-labelledby="auth-heading">
      <div className="auth-brand-banner">
        <BrandLockup size={62} align="center" />
      </div>

      <div className="auth-brand-row">
        <div className="auth-brand-id">
          <h2 id="auth-heading">
            {isRegister ? 'Student registration' : 'Portal sign-in'}
          </h2>
          <p>
            {kind === 'student'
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

      <form className="auth-form" onSubmit={submit}>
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
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="form-grid-2">
              <div className="field">
                <label htmlFor="reg-level">Level</label>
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
                    {LEVELS.map((lvl) => (
                      <option key={lvl.value} value={lvl.value}>
                        {lvl.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field">
                <label htmlFor="reg-session">Admission session</label>
                <div className="input-wrap">
                  <span className="input-icon">
                    <Icon name="calendar" size={16} />
                  </span>
                  <input
                    id="reg-session"
                    type="text"
                    className="has-icon mono"
                    required
                    pattern="^\d{4}/\d{4}$"
                    title="Use YYYY/YYYY format, e.g. 2026/2027"
                    value={session}
                    onChange={(e) => setSession(e.target.value)}
                    placeholder="2026/2027"
                  />
                </div>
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
            ) : null}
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
        {kind === 'student' ? (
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
    </section>
  );
}
