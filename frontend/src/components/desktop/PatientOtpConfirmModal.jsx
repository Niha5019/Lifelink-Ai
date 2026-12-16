import React, { useEffect, useState } from 'react';

function resolveAssignedDonor(request) {
  if (!request) return null;
  if (request.acceptedDonor && typeof request.acceptedDonor === 'object') {
    return request.acceptedDonor;
  }
  if (Array.isArray(request.acceptedDonors) && request.acceptedDonors.length > 0) {
    const first = request.acceptedDonors[0];
    if (first?.donor && typeof first.donor === 'object') return first.donor;
    if (first?.donor) return { _id: first.donor, name: 'Assigned Donor' };
  }
  if (request.targetDonor && typeof request.targetDonor === 'object') {
    return request.targetDonor;
  }
  return request.acceptedDonor ? { _id: request.acceptedDonor, name: 'Assigned Donor' } : null;
}

export function PatientOtpConfirmModal({
  request,
  initialMode = 'confirm',
  apiBase,
  token,
  onUnauthorized,
  onCompleted,
  onClose
}) {
  const [mode, setMode] = useState(initialMode); // 'confirm' | 'not_received'
  const [otpSent, setOtpSent] = useState(Boolean(request?.completionVerification?.otpSentToEmailMasked));
  const [maskedEmail, setMaskedEmail] = useState(request?.completionVerification?.otpSentToEmailMasked || '');
  const [expiresAt, setExpiresAt] = useState(request?.completionVerification?.otpExpiresAt || null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [otpInput, setOtpInput] = useState('');
  const [reason, setReason] = useState('');
  const [sendingOtp, setSendingOtp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState({ type: '', text: '' });

  const requestId = request?._id || request?.id;
  const donorObj = resolveAssignedDonor(request);
  const donorId = donorObj?._id || donorObj?.id || null;
  const donorName = donorObj?.name || 'Assigned Donor';

  useEffect(() => {
    if (!expiresAt) {
      setSecondsLeft(0);
      return;
    }
    const updateClock = () => {
      const diff = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(diff);
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  const formatTimer = (sec) => {
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  };

  const handleSendOtp = async () => {
    if (!requestId || !token) return;
    setSendingOtp(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${apiBase}/donations/${requestId}/send-confirmation-otp`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ donorId })
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setOtpSent(true);
        setMaskedEmail(data.maskedEmail || '');
        setExpiresAt(data.expiresAt || null);
        setFeedback({
          type: 'success',
          text:
            data.message ||
            `6-digit OTP sent to ${donorName}'s registered email. Ask the donor for the code after receiving blood.`
        });
      } else {
        setFeedback({ type: 'error', text: data.message || 'Unable to send confirmation OTP.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Network error while sending confirmation OTP.' });
    } finally {
      setSendingOtp(false);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    const cleanOtp = otpInput.replace(/\D/g, '');
    if (cleanOtp.length !== 6) {
      setFeedback({ type: 'error', text: 'Please enter the exact 6-digit numeric OTP from the donor.' });
      return;
    }

    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${apiBase}/donations/${requestId}/patient-confirm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ otp: cleanOtp, donorId })
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: data.message || 'Donation confirmed as Patient Confirmed.' });
        setTimeout(() => {
          onCompleted?.(data);
        }, 700);
      } else {
        setFeedback({ type: 'error', text: data.message || 'Invalid or expired OTP. Please try again.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Unable to verify OTP right now. Check connection.' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkNotReceived = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback({ type: '', text: '' });
    try {
      const res = await fetch(`${apiBase}/donations/${requestId}/patient-not-received`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ reason: reason.trim() || 'Patient reported blood not received' })
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setFeedback({ type: 'success', text: data.message || 'Request marked Not Received.' });
        setTimeout(() => {
          onCompleted?.(data);
        }, 700);
      } else {
        setFeedback({ type: 'error', text: data.message || 'Could not update request status.' });
      }
    } catch {
      setFeedback({ type: 'error', text: 'Network error while reporting blood not received.' });
    } finally {
      setSubmitting(false);
    }
  };

  if (!request) return null;

  return (
    <div className="ll-modal-backdrop" role="dialog" aria-modal="true" aria-label="Patient Donation Confirmation">
      <div className="ll-modal-card" style={{ maxWidth: '540px' }}>
        <div className="ll-modal-header">
          <div>
            <h3 style={{ margin: 0, color: '#fff', fontSize: '1.25rem' }}>
              🩸 Patient Donation Confirmation
            </h3>
            <p style={{ margin: '0.25rem 0 0 0', color: '#9ca3af', fontSize: '0.85rem' }}>
              {request.bloodGroup} ({request.unitsRequired || 1} unit{Number(request.unitsRequired || 1) > 1 ? 's' : ''}) at {request.hospitalName}
            </p>
          </div>
          <button type="button" className="ll-icon-close" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        {/* Assigned Donor Summary */}
        <div
          style={{
            background: '#0a0c10',
            border: '1px solid rgba(0, 210, 255, 0.25)',
            borderRadius: '10px',
            padding: '0.9rem 1rem',
            marginBottom: '1rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '0.75rem',
            flexWrap: 'wrap'
          }}
        >
          <div>
            <span style={{ fontSize: '0.75rem', color: '#9ca3af', display: 'block' }}>LINKED ASSIGNED DONOR</span>
            <strong style={{ color: '#fff', fontSize: '0.98rem' }}>
              {donorName} ({donorObj?.bloodGroup || request.bloodGroup})
            </strong>
          </div>
          <span
            style={{
              background: 'rgba(16, 185, 129, 0.14)',
              color: '#10b981',
              padding: '0.25rem 0.65rem',
              borderRadius: '999px',
              fontSize: '0.76rem',
              fontWeight: 700
            }}
          >
            {request.status}
          </span>
        </div>

        {/* Mode Tabs */}
        <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem' }}>
          <button
            type="button"
            onClick={() => {
              setMode('confirm');
              setFeedback({ type: '', text: '' });
            }}
            style={{
              flex: 1,
              padding: '0.55rem 0.75rem',
              borderRadius: '8px',
              border: mode === 'confirm' ? '1px solid #10b981' : '1px solid rgba(255,255,255,0.1)',
              background: mode === 'confirm' ? 'rgba(16, 185, 129, 0.18)' : '#0a0c10',
              color: mode === 'confirm' ? '#34d399' : '#9ca3af',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer'
            }}
          >
            ✓ Confirm Blood Received (OTP)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('not_received');
              setFeedback({ type: '', text: '' });
            }}
            style={{
              flex: 1,
              padding: '0.55rem 0.75rem',
              borderRadius: '8px',
              border: mode === 'not_received' ? '1px solid #ef4444' : '1px solid rgba(255,255,255,0.1)',
              background: mode === 'not_received' ? 'rgba(239, 68, 68, 0.16)' : '#0a0c10',
              color: mode === 'not_received' ? '#fca5a5' : '#9ca3af',
              fontWeight: 700,
              fontSize: '0.84rem',
              cursor: 'pointer'
            }}
          >
            ✕ Report Not Received
          </button>
        </div>

        {feedback.text && (
          <div
            className={`ll-alert ${feedback.type === 'success' ? 'll-alert-success' : 'll-alert-error'}`}
            style={{ marginBottom: '1rem' }}
          >
            {feedback.type === 'success' ? '✅ ' : '⚠️ '}
            {feedback.text}
          </div>
        )}

        {mode === 'confirm' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            <div style={{ background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.25)', borderRadius: '10px', padding: '0.85rem 1rem', fontSize: '0.84rem', color: '#bfdbfe', lineHeight: 1.5 }}>
              <strong>How OTP confirmation works:</strong>
              <ol style={{ margin: '0.35rem 0 0 1.1rem', padding: 0 }}>
                <li>Send a single-use 6-digit OTP to <strong>{donorName}</strong>&apos;s registered email.</li>
                <li>Obtain the OTP from the donor after receiving blood.</li>
                <li>Enter the OTP below within 5 minutes (max 3 attempts) to mark <strong>Patient Confirmed</strong>.</li>
              </ol>
            </div>

            <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-primary"
                onClick={handleSendOtp}
                disabled={sendingOtp}
                style={{ background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)', padding: '0.65rem 1.15rem' }}
              >
                {sendingOtp ? 'Sending OTP...' : otpSent ? '🔄 Resend Confirmation OTP' : '📧 Send OTP to Donor Email'}
              </button>
              {maskedEmail && (
                <span style={{ fontSize: '0.82rem', color: '#9ca3af' }}>
                  Sent to: <strong style={{ color: '#00d2ff' }}>{maskedEmail}</strong>
                  {secondsLeft > 0 ? ` • Expires in ${formatTimer(secondsLeft)}` : ''}
                </span>
              )}
            </div>

            <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '0.9rem', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '1rem' }}>
              <div className="form-group" style={{ marginBottom: 0 }}>
                <label>Enter 6-Digit OTP from Donor</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  value={otpInput}
                  onChange={(e) => setOtpInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="6-digit OTP (e.g. 482910)"
                  style={{ fontSize: '1.15rem', letterSpacing: '0.35rem', textAlign: 'center', fontWeight: 700 }}
                />
              </div>

              <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                <button type="button" className="btn-secondary" onClick={onClose}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting || otpInput.replace(/\D/g, '').length !== 6}
                  style={{ background: '#10b981' }}
                >
                  {submitting ? 'Verifying...' : '✓ Verify OTP & Confirm Received'}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <form onSubmit={handleMarkNotReceived} style={{ display: 'flex', flexDirection: 'column', gap: '0.95rem' }}>
            <p style={{ margin: 0, fontSize: '0.86rem', color: '#fca5a5', lineHeight: 1.5 }}>
              Use this only if the assigned donor did not complete the donation or blood was not received. Unconfirmed/unreceived donations do not trigger donor cooldown rewards or completion credit.
            </p>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Reason / Notes (Optional)</label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g., Donor could not reach hospital in time / deferred at screening"
              />
            </div>
            <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
              <button type="button" className="btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={submitting} style={{ background: '#dc2626' }}>
                {submitting ? 'Updating...' : 'Confirm Not Received'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
