import React, { useEffect, useState } from 'react';
import { LifeLinkLogo } from '../common/LifeLinkLogo';

export function ForgotPasswordModal({ apiBase, onClose }) {
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState({ type: '', text: '' });

  const handleSubmit = async (e) => {
    e.preventDefault();
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setStatus({ type: 'error', text: 'Please enter a valid registered email address.' });
      return;
    }

    setLoading(true);
    setStatus({ type: '', text: '' });
    try {
      const res = await fetch(`${apiBase}/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setStatus({
          type: 'success',
          text:
            data.message ||
            'If an account exists for that email, a password reset link has been sent. Please check your inbox and spam folder.'
        });
      } else {
        setStatus({
          type: 'error',
          text: data.message || 'Unable to send reset email right now. Please try again.'
        });
      }
    } catch {
      setStatus({
        type: 'error',
        text: 'Unable to reach backend server to send reset link. Please verify connection.'
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ll-modal-backdrop" role="dialog" aria-modal="true" aria-label="Forgot Password">
      <div className="ll-modal-card" style={{ maxWidth: '480px' }}>
        <div className="ll-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <LifeLinkLogo size={40} />
            <div>
              <h3 style={{ margin: 0, color: '#fff', fontSize: '1.25rem' }}>Forgot Password</h3>
              <p style={{ margin: '0.25rem 0 0 0', color: '#9ca3af', fontSize: '0.86rem' }}>
                Enter your registered email address for your LifeLink AI account to receive a reset link.
              </p>
            </div>
          </div>
          <button type="button" className="ll-icon-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div className="form-group" style={{ marginBottom: 0 }}>
            <label>Registered Email Address</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              required
              autoFocus
            />
          </div>

          {status.text && (
            <div className={`ll-alert ${status.type === 'success' ? 'll-alert-success' : 'll-alert-error'}`}>
              {status.type === 'success' ? '✅ ' : '⚠️ '}
              {status.text}
            </div>
          )}

          <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', marginTop: '0.25rem' }}>
            <button type="button" className="btn-secondary" onClick={onClose} style={{ padding: '0.6rem 1.1rem' }}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={loading} style={{ padding: '0.6rem 1.3rem' }}>
              {loading ? 'Sending...' : 'Send Reset Link'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ResetPasswordScreen({ apiBase, resetToken, onBackToLogin }) {
  const [validating, setValidating] = useState(true);
  const [tokenValid, setTokenValid] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState({ type: '', text: '' });

  useEffect(() => {
    let active = true;
    const validateToken = async () => {
      if (!resetToken || !resetToken.trim()) {
        if (active) {
          setValidating(false);
          setTokenValid(false);
          setValidationError('Reset link is missing a valid token. Please request a new reset email.');
        }
        return;
      }

      setValidating(true);
      setValidationError('');
      try {
        const res = await fetch(
          `${apiBase}/auth/reset-password/validate?token=${encodeURIComponent(resetToken.trim())}`
        );
        const data = await res.json().catch(() => ({}));
        if (!active) return;
        if (res.ok && data.success) {
          setTokenValid(true);
        } else {
          setTokenValid(false);
          setValidationError(data.message || 'This password reset link is invalid or has expired.');
        }
      } catch {
        if (active) {
          setTokenValid(false);
          setValidationError('Unable to verify reset link with backend server.');
        }
      } finally {
        if (active) setValidating(false);
      }
    };
    validateToken();
    return () => {
      active = false;
    };
  }, [apiBase, resetToken]);

  const handleResetSubmit = async (e) => {
    e.preventDefault();
    if (password.length < 6) {
      setSubmitResult({ type: 'error', text: 'Password must be at least 6 characters long.' });
      return;
    }
    if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setSubmitResult({
        type: 'error',
        text: 'Use a strong password containing at least one letter and one number.'
      });
      return;
    }
    if (password !== confirmPassword) {
      setSubmitResult({ type: 'error', text: 'New password and confirmation do not match.' });
      return;
    }

    setSubmitting(true);
    setSubmitResult({ type: '', text: '' });
    try {
      const res = await fetch(`${apiBase}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: resetToken.trim(), password })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setSubmitResult({
          type: 'success',
          text: data.message || 'Password Reset Successful. Redirecting to login...'
        });
        setTimeout(() => {
          onBackToLogin();
        }, 1600);
      } else {
        setSubmitResult({
          type: 'error',
          text: data.message || 'Could not reset password. The link may have expired.'
        });
      }
    } catch {
      setSubmitResult({
        type: 'error',
        text: 'Network error while updating password. Please check backend connection.'
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="app-container">
      <header>
        <div className="logo" style={{ cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.55rem' }} onClick={onBackToLogin}>
          <LifeLinkLogo size={34} />
          <span>LifeLink AI</span>
        </div>
        <div className="nav-links">
          <button className="btn-secondary" onClick={onBackToLogin} style={{ padding: '0.45rem 1rem' }}>
            Back to Login
          </button>
        </div>
      </header>
      <main className="main-content auth-wrapper">
        <div className="glass-card" style={{ maxWidth: '470px' }}>
          <h2 style={{ marginBottom: '0.5rem', textAlign: 'center' }}>Reset Your Password</h2>
          <p style={{ textAlign: 'center', color: 'var(--color-text-muted)', fontSize: '0.9rem', marginBottom: '1.5rem' }}>
            Choose a strong new password for your LifeLink AI account.
          </p>

          {validating ? (
            <div className="ll-alert ll-alert-info">⏳ Verifying secure password reset token...</div>
          ) : !tokenValid ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="ll-alert ll-alert-error">⚠️ {validationError}</div>
              <button className="btn-primary" type="button" onClick={onBackToLogin} style={{ width: '100%' }}>
                Return to Login
              </button>
            </div>
          ) : (
            <form onSubmit={handleResetSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>New Password (min 6 chars, letter + number)</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter new password"
                    required
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setShowPassword((prev) => !prev)}
                    style={{ padding: '0 0.85rem', whiteSpace: 'nowrap' }}
                  >
                    {showPassword ? 'Hide' : 'Show'}
                  </button>
                </div>
              </div>

              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Confirm New Password</label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter new password"
                  required
                />
              </div>

              {submitResult.text && (
                <div className={`ll-alert ${submitResult.type === 'success' ? 'll-alert-success' : 'll-alert-error'}`}>
                  {submitResult.type === 'success' ? '✅ ' : '⚠️ '}
                  {submitResult.text}
                </div>
              )}

              <button type="submit" className="btn-primary" disabled={submitting} style={{ width: '100%' }}>
                {submitting ? 'Updating Password...' : 'Update Password'}
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
}
