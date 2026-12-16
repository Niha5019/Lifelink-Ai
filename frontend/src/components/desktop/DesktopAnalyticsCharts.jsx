import React from 'react';

export function DesktopAnalyticsCharts({
  isDonor,
  recentRequests = [],
  requestHistory = [],
  donationHistory = [],
  eligibilityInfo = null,
  inventory = {}
}) {
  if (isDonor) {
    const cooldownDays = eligibilityInfo?.cooldownDaysRequired || 90;
    const remainingDays = Math.max(0, Number(eligibilityInfo?.remainingDays || 0));
    const elapsedDays = Math.max(0, cooldownDays - remainingDays);
    const pct = cooldownDays > 0 ? Math.min(100, Math.round((elapsedDays / cooldownDays) * 100)) : 100;
    const radius = 42;
    const circumference = 2 * Math.PI * radius;
    const dashOffset = circumference - (pct / 100) * circumference;

    const confirmedCount = donationHistory.filter((d) =>
      ['Patient Confirmed', 'Completed', 'Verified'].includes(d.status)
    ).length;
    const acceptedActive = recentRequests.filter((r) => ['Accepted', 'Collected'].includes(r.status)).length;
    const notReceivedCount = donationHistory.filter((d) =>
      ['Not Received', 'Cancelled', 'Unsuccessful'].includes(d.status)
    ).length;

    return (
      <div className="ll-analytics-grid">
        <div className="ll-panel" style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
          <svg width="112" height="112" viewBox="0 0 112 112" style={{ flexShrink: 0 }}>
            <circle cx="56" cy="56" r={radius} stroke="rgba(255,255,255,0.08)" strokeWidth="10" fill="none" />
            <circle
              cx="56"
              cy="56"
              r={radius}
              stroke={remainingDays === 0 ? '#10b981' : '#f59e0b'}
              strokeWidth="10"
              fill="none"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
              strokeLinecap="round"
              transform="rotate(-90 56 56)"
            />
            <text x="56" y="53" textAnchor="middle" fill="#fff" fontSize="16" fontWeight="800">
              {remainingDays === 0 ? 'READY' : `${remainingDays}d`}
            </text>
            <text x="56" y="70" textAnchor="middle" fill="#9ca3af" fontSize="9.5">
              {remainingDays === 0 ? 'Eligible' : 'Cooldown'}
            </text>
          </svg>
          <div style={{ flex: 1, minWidth: '180px' }}>
            <h4 style={{ margin: '0 0 0.35rem 0', color: '#fff', fontSize: '1.05rem' }}>
              🛡️ 90/120-Day Donation Cooldown Status
            </h4>
            <p style={{ margin: 0, color: '#9ca3af', fontSize: '0.86rem', lineHeight: 1.5 }}>
              {remainingDays === 0
                ? 'You have completed any required recovery period and are ready to donate if medically eligible.'
                : `You can donate again in ${remainingDays} day(s). Cooldown starts only after a Patient Confirmed donation.`}
            </p>
            <div style={{ display: 'flex', gap: '1.25rem', marginTop: '0.65rem', fontSize: '0.82rem', flexWrap: 'wrap' }}>
              <span style={{ color: '#9ca3af' }}>
                Last Donation:{' '}
                <strong style={{ color: '#fff' }}>
                  {eligibilityInfo?.lastDonationDate
                    ? new Date(eligibilityInfo.lastDonationDate).toLocaleDateString()
                    : 'No prior record'}
                </strong>
              </span>
              <span style={{ color: '#9ca3af' }}>
                Next Eligible:{' '}
                <strong style={{ color: '#10b981' }}>
                  {eligibilityInfo?.nextEligibleDate
                    ? new Date(eligibilityInfo.nextEligibleDate).toLocaleDateString()
                    : 'Now'}
                </strong>
              </span>
            </div>
          </div>
        </div>

        <div className="ll-panel">
          <h4 style={{ margin: '0 0 0.75rem 0', color: '#fff', fontSize: '1.05rem' }}>
            📊 Donor Impact &amp; Confirmation Summary
          </h4>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
            <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '0.8rem', border: '1px solid rgba(16,185,129,0.25)' }}>
              <span style={{ fontSize: '0.75rem', color: '#9ca3af', display: 'block' }}>Patient Confirmed</span>
              <strong style={{ fontSize: '1.4rem', color: '#10b981' }}>{confirmedCount}</strong>
            </div>
            <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '0.8rem', border: '1px solid rgba(250,204,21,0.25)' }}>
              <span style={{ fontSize: '0.75rem', color: '#9ca3af', display: 'block' }}>Pending Confirmation</span>
              <strong style={{ fontSize: '1.4rem', color: '#facc15' }}>{acceptedActive}</strong>
            </div>
            <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '0.8rem', border: '1px solid rgba(239,68,68,0.25)' }}>
              <span style={{ fontSize: '0.75rem', color: '#9ca3af', display: 'block' }}>Not Received / Closed</span>
              <strong style={{ fontSize: '1.4rem', color: '#f87171' }}>{notReceivedCount}</strong>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Request Blood User Desktop Analytics Overview
  const combined = [...recentRequests, ...requestHistory];
  const seen = new Set();
  const uniqueAll = combined.filter((r) => {
    const id = String(r?._id || r?.id || '');
    if (!id || seen.has(id)) return false;
    seen.add(id);
    return true;
  });

  const pendingCount = uniqueAll.filter((r) => r.status === 'Pending').length;
  const acceptedCount = uniqueAll.filter((r) => ['Accepted', 'Collected'].includes(r.status)).length;
  const confirmedCount = uniqueAll.filter((r) => ['Patient Confirmed', 'Completed'].includes(r.status)).length;
  const groups = ['O+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-', 'AB-'];
  const maxStock = Math.max(5, ...groups.map((g) => Number(inventory[g] || 0)));

  return (
    <div className="ll-analytics-grid">
      <div className="ll-panel">
        <h4 style={{ margin: '0 0 0.75rem 0', color: '#fff', fontSize: '1.05rem' }}>
          📈 My Request Lifecycle Breakdown
        </h4>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '0.75rem' }}>
          <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '0.8rem', border: '1px solid rgba(250,204,21,0.25)' }}>
            <span style={{ fontSize: '0.75rem', color: '#9ca3af', display: 'block' }}>Searching Donors</span>
            <strong style={{ fontSize: '1.4rem', color: '#facc15' }}>{pendingCount}</strong>
          </div>
          <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '0.8rem', border: '1px solid rgba(0,210,255,0.25)' }}>
            <span style={{ fontSize: '0.75rem', color: '#9ca3af', display: 'block' }}>Donor Accepted</span>
            <strong style={{ fontSize: '1.4rem', color: '#00d2ff' }}>{acceptedCount}</strong>
          </div>
          <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '0.8rem', border: '1px solid rgba(16,185,129,0.25)' }}>
            <span style={{ fontSize: '0.75rem', color: '#9ca3af', display: 'block' }}>Patient Confirmed</span>
            <strong style={{ fontSize: '1.4rem', color: '#10b981' }}>{confirmedCount}</strong>
          </div>
        </div>
      </div>

      <div className="ll-panel">
        <h4 style={{ margin: '0 0 0.5rem 0', color: '#fff', fontSize: '1.05rem' }}>
          🩸 Live Network Blood Availability Overview
        </h4>
        <svg viewBox="0 0 420 115" style={{ width: '100%', height: '110px' }}>
          {groups.map((grp, idx) => {
            const count = Number(inventory[grp] || 0);
            const barH = Math.max(6, Math.round((count / maxStock) * 72));
            const x = 14 + idx * 50;
            const y = 90 - barH;
            return (
              <g key={grp}>
                <rect x={x} y={y} width="26" height={barH} rx="4" fill={count > 0 ? '#00d2ff' : '#1e293b'} />
                <text x={x + 13} y={y - 5} textAnchor="middle" fill="#fff" fontSize="9.5" fontWeight="bold">
                  {count}
                </text>
                <text x={x + 13} y="106" textAnchor="middle" fill="#9ca3af" fontSize="9.5">
                  {grp}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
