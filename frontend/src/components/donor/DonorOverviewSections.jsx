import React from 'react';

export function DonorOverviewStats({
  isLoading,
  recentRequests,
  currentUserId,
  user,
  eligibilityInfo,
  donationHistory,
  calcDistKm,
  compatibleBloodCheck
}) {
  const nearbyCompatibleCount = recentRequests.filter((r) => {
    const isMine = (r.requester?._id || r.requester)?.toString() === currentUserId;
    if (isMine || r.status !== 'Pending') return false;
    const isTargeted = (r.targetDonor?._id || r.targetDonor)?.toString() === currentUserId;
    const isCompat = r.isCompatible !== undefined ? r.isCompatible : compatibleBloodCheck(user?.bloodGroup, r.bloodGroup);
    if (!isTargeted && (r.targetDonor || !isCompat)) return false;
    if (r.distanceKm !== undefined && r.distanceKm !== null) return r.distanceKm <= 30;
    return Boolean(r.withinDefaultRadius);
  }).length;

  const pendingConfirmationCount = recentRequests.filter((r) => ['Accepted', 'Collected'].includes(r.status)).length;
  const completedDonationsCount =
    donationHistory.filter((d) => ['Patient Confirmed', 'Completed', 'Verified'].includes(d.status)).length ||
    user?.completedDonations ||
    0;

  return (
    <div className="ll-kpi-grid">
      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>🚨</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Nearby Requests (&le;30km)</h4>
        <strong style={{ fontSize: '1.8rem', color: '#ff3e3e', display: 'block', marginTop: '0.2rem' }}>
          {isLoading ? 'Loading...' : nearbyCompatibleCount}
        </strong>
      </div>

      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>⏳</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Pending Patient Confirmation</h4>
        <strong style={{ fontSize: '1.8rem', color: pendingConfirmationCount > 0 ? '#facc15' : '#10b981', display: 'block', marginTop: '0.2rem' }}>
          {isLoading ? 'Loading...' : pendingConfirmationCount}
        </strong>
      </div>

      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>🏆</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Patient Confirmed Donations</h4>
        <strong style={{ fontSize: '1.8rem', color: '#eab308', display: 'block', marginTop: '0.2rem' }}>
          {isLoading ? 'Loading...' : completedDonationsCount}
        </strong>
      </div>

      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>🩸</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Status ({user?.bloodGroup || 'O+'})</h4>
        <strong style={{ fontSize: '1.35rem', color: user?.isAvailable ? '#10b981' : '#f59e0b', display: 'block', marginTop: '0.35rem' }}>
          {user?.isAvailable ? 'Available' : 'Unavailable'}
        </strong>
      </div>
    </div>
  );
}

export function DonorOverviewSections({
  user,
  isDonor = true,
  currentUserId,
  eligibilityInfo,
  recentRequests,
  donationHistory,
  unsuccessfulHistory = [],
  certificates,
  achievements,
  gpsLat,
  gpsLon,
  donorActionBanner = null,
  onDismissBanner,
  submittingRequestId = null,
  isSharingLiveLocation = false,
  locationPermissionError = '',
  onStartLocationSharing,
  onStopLocationSharing,
  onNavigateTab,
  onToggleAvailability,
  onTriggerReminder,
  onRequestVerification,
  onAcceptRequest,
  onRespondRequest,
  onCancelRequest,
  onOpenRequestDetails,
  onChatRequester,
  onTrackActiveDonation,
  onSelectCertificate,
  getBloodCompatibility
}) {

  const isRequestAcceptedByMe = (r) => {
    const accId = (r.acceptedDonor?._id || r.acceptedDonor)?.toString();
    if (accId && accId === currentUserId) return true;
    if (Array.isArray(r.acceptedDonors) && r.acceptedDonors.some(e => (e.donor?._id || e.donor)?.toString() === currentUserId)) return true;
    return false;
  };

  const isTargetedToMe = (r) => {
    const tId = (r.targetDonor?._id || r.targetDonor)?.toString();
    return Boolean(tId && tId === currentUserId);
  };

  const compatibleBloodCheck = (donorGrp, reqGrp) => {
    if (!donorGrp || !reqGrp) return true;
    const compat = getBloodCompatibility(donorGrp);
    return compat.donate.includes('All') || compat.donate.split(',').map(s => s.trim()).includes(reqGrp);
  };

  const getRawDistanceKm = (r) => {
    if (r.distanceKm !== undefined && r.distanceKm !== null) return Number(r.distanceKm);
    if (r.distanceKm === null) return null;
    const coords = r.hospitalLocation?.coordinates;
    if (!coords || coords.length < 2 || (coords[0] === 0 && coords[1] === 0)) return null;
    const uCoords = user?.location?.coordinates;
    if (!Array.isArray(uCoords) || uCoords.length < 2 || (uCoords[0] === 0 && uCoords[1] === 0)) return null;
    const lat1 = Number(uCoords[1]);
    const lon1 = Number(uCoords[0]);
    const lat2 = Number(coords[1]);
    const lon2 = Number(coords[0]);
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    return parseFloat((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
  };

  const calcDistKm = (r) => {
    const d = getRawDistanceKm(r);
    return d !== null ? `${d} km` : 'GPS missing';
  };

  const myIncomingRequests = Array.from(
    new Map(
      recentRequests
        .filter(r => {
          const isMine = (r.requester?._id || r.requester)?.toString() === currentUserId;
          if (isMine) return false;
          if (isRequestAcceptedByMe(r)) return true;
          if (isTargetedToMe(r)) return true;
          if (!r.targetDonor && r.status === 'Pending') {
            const compatOk = r.isCompatible !== undefined ? r.isCompatible : compatibleBloodCheck(user?.bloodGroup, r.bloodGroup);
            const dist = getRawDistanceKm(r);
            const within30Km = r.withinDefaultRadius !== undefined ? r.withinDefaultRadius : (dist !== null && dist <= 30);
            return compatOk && within30Km;
          }
          if (!r.targetDonor && r.status === 'Accepted' && r.acceptedDonor && !isRequestAcceptedByMe(r)) {
            const compatOk = r.isCompatible !== undefined ? r.isCompatible : compatibleBloodCheck(user?.bloodGroup, r.bloodGroup);
            return compatOk;
          }
          return false;
        })
        .map(r => [String(r._id || r.id), r])
    ).values()
  );

  const activeDonationReq = myIncomingRequests.find(r => ['Accepted', 'Collected'].includes(r.status) && isRequestAcceptedByMe(r));
  const hasActiveCommitment = Boolean(activeDonationReq || eligibilityInfo?.hasActiveCommitment);
  const pendingCount = myIncomingRequests.filter(r => r.status === 'Pending').length;

  const hasRecordedHistory = Boolean(eligibilityInfo?.lastDonationDate || donationHistory.some(d => d.status === 'Completed'));
  const nextDateStr = eligibilityInfo?.nextEligibleDate
    ? new Date(eligibilityInfo.nextEligibleDate).toISOString().split('T')[0]
    : null;
  const nextEligibilityText = eligibilityInfo?.pendingMedicalScreening
    ? 'Donation interval completed – pending medical screening'
    : nextDateStr
      ? (!eligibilityInfo?.isCooldownComplete && eligibilityInfo?.daysRemaining > 0
          ? `You can donate again on ${nextDateStr} • You can donate again in ${eligibilityInfo.daysRemaining} days`
          : `You can donate again on ${nextDateStr}`)
      : hasRecordedHistory
        ? 'Donation interval completed – pending medical screening'
        : 'Cannot be determined (no verified completed donation recorded)';

  return (
    <div id="donor-dashboard-sections" style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
      {donorActionBanner && (
        <div
          role="status"
          style={{
            background: donorActionBanner.type === 'success' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
            border: donorActionBanner.type === 'success' ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(239, 68, 68, 0.45)',
            color: donorActionBanner.type === 'success' ? '#10b981' : '#fca5a5',
            borderRadius: '12px',
            padding: '0.9rem 1.25rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            fontWeight: 700,
            fontSize: '0.92rem'
          }}
        >
          <span>{donorActionBanner.type === 'success' ? '✅ ' : '⚠️ '}{donorActionBanner.text}</span>
          {onDismissBanner && (
            <button onClick={onDismissBanner} style={{ background: 'transparent', border: 'none', color: 'inherit', fontSize: '1.1rem', cursor: 'pointer' }}>✕</button>
          )}
        </div>
      )}

      {/* DONOR ELIGIBILITY & PROFILE SUMMARY */}
      <div id="donor-eligibility-section" style={{ background: '#121620', border: eligibilityInfo?.isEligible === false ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '16px', padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
              <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0, color: '#fff' }}>
                🩺 Donor Eligibility & Profile Summary
              </h3>
              <span style={{ background: eligibilityInfo?.isEligible === false ? 'rgba(245, 158, 11, 0.2)' : 'rgba(16, 185, 129, 0.2)', color: eligibilityInfo?.isEligible === false ? '#fbbf24' : '#10b981', padding: '0.25rem 0.7rem', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 800 }}>
                {eligibilityInfo?.statusLabel || 'Checking Eligibility...'}
              </span>
              <span style={{ background: (user?.isVerifiedDonor || eligibilityInfo?.verification?.isVerifiedDonor) ? 'rgba(0, 210, 255, 0.15)' : 'rgba(156, 163, 175, 0.15)', color: (user?.isVerifiedDonor || eligibilityInfo?.verification?.isVerifiedDonor) ? '#00d2ff' : '#9ca3af', padding: '0.25rem 0.65rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 700 }}>
                {(user?.isVerifiedDonor || eligibilityInfo?.verification?.isVerifiedDonor) ? '🛡️ Verified Donor' : `Verification: ${user?.verificationStatus || eligibilityInfo?.verification?.verificationStatus || 'Unverified'}`}
              </span>
            </div>
            <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: '0.4rem 0 0 0' }}>
              Role: <strong style={{ color: '#10b981' }}>Donor (Donate Blood)</strong> • Donor: <strong style={{ color: '#fff' }}>{user?.name}</strong> • Group: <strong style={{ color: '#ff3e3e' }}>{user?.bloodGroup || 'Unset'}</strong> • Phone: <strong style={{ color: '#fff' }}>{user?.phone || 'N/A'}</strong>
            </p>
            <p style={{ color: '#9ca3af', fontSize: '0.86rem', margin: '0.3rem 0 0 0' }}>
              Medical Interval: <strong>{eligibilityInfo?.cooldownDays || (user?.gender === 'Female' ? 120 : 90)} days</strong> ({user?.gender || 'Whole Blood'}) • Last Donation: <strong style={{ color: '#fff' }}>{eligibilityInfo?.lastDonationDate ? new Date(eligibilityInfo.lastDonationDate).toISOString().split('T')[0] : 'None recorded'}</strong> • Next Eligibility: <strong style={{ color: '#10b981' }}>{nextEligibilityText}</strong>
            </p>
          </div>

          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
            <button onClick={() => onNavigateTab('donate_blood')} style={{ background: '#3b82f6', color: '#fff', border: 'none', padding: '0.5rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}>
              🩺 Smart Eligibility Checker
            </button>
            <button onClick={onTriggerReminder} style={{ background: '#1e293b', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.5rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}>
              ⏰ Next Donation Reminder
            </button>
            {!(user?.isVerifiedDonor || eligibilityInfo?.verification?.isVerifiedDonor) && (user?.verificationStatus !== 'Pending') && (
              <button onClick={onRequestVerification} style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.4)', padding: '0.5rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}>
                🛡️ Request Verification
              </button>
            )}
          </div>
        </div>

        {eligibilityInfo?.hasActiveCommitment && eligibilityInfo?.activeCommitment && (
          <div style={{ background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.35)', borderRadius: '10px', padding: '0.9rem 1.1rem', color: '#fca5a5', fontSize: '0.88rem' }}>
            <strong>🔒 One Donor – One Active Donation at a Time:</strong> Active commitment at {eligibilityInfo.activeCommitment.hospitalName} ({eligibilityInfo.activeCommitment.bloodGroup} • {eligibilityInfo.activeCommitment.status}). Additional requests remain locked until completion or cancellation.
          </div>
        )}

        {eligibilityInfo && !eligibilityInfo.hasActiveCommitment && !eligibilityInfo.isCooldownComplete && (
          <div style={{ background: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.35)', borderRadius: '10px', padding: '0.9rem 1.1rem', color: '#fcd34d', fontSize: '0.88rem' }}>
            <strong>⏳ Recovery Cooldown Active:</strong> You can donate again in {eligibilityInfo.daysRemaining} days ({nextDateStr}).
          </div>
        )}
        {eligibilityInfo && !eligibilityInfo.hasActiveCommitment && eligibilityInfo.isCooldownComplete && eligibilityInfo.pendingMedicalScreening && (
          <div style={{ background: 'rgba(0, 210, 255, 0.1)', border: '1px solid rgba(0, 210, 255, 0.35)', borderRadius: '10px', padding: '0.9rem 1.1rem', color: '#93c5fd', fontSize: '0.88rem' }}>
            <strong>🩺 Medical Screening Required:</strong> Donation interval completed – pending medical screening by an authorized blood-centre professional.
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '0.75rem', fontSize: '0.82rem', color: '#9ca3af', flexWrap: 'wrap', gap: '0.75rem' }}>
          <span>📜 Donation History: <strong style={{ color: '#fff' }}>{donationHistory.length} record(s)</strong> • Digital Certificates: <strong style={{ color: '#10b981' }}>{certificates.length}</strong> • Achievements: <strong style={{ color: '#eab308' }}>{achievements.filter(a => a.unlocked).length}/{achievements.length || 6} unlocked</strong></span>
          <button onClick={() => onNavigateTab('analytics_certificates')} style={{ background: 'transparent', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.3rem 0.75rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}>
            View Certificates & Achievements →
          </button>
        </div>
      </div>

      {/* DEDICATED ACTIVE DONATION COMMITMENT SECTION */}
      <div id="donor-active-donation-section" style={{ background: '#121620', border: activeDonationReq ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(255,255,255,0.06)', borderRadius: '16px', padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, color: activeDonationReq ? '#10b981' : '#fff' }}>
              🩸 Active Donation Commitment
            </h3>
            <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: '0.25rem 0 0 0' }}>
              Your currently accepted blood donation commitment with requester contact, hospital destination, chat, and live tracking.
            </p>
          </div>
          {activeDonationReq && (
            <span style={{ background: '#10b981', color: '#fff', padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 800 }}>
              Status: {activeDonationReq.status}
            </span>
          )}
        </div>

        {!activeDonationReq ? (
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1.25rem', border: '1px dashed rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <span style={{ color: '#9ca3af', fontSize: '0.9rem' }}>
              You have no active donation commitment right now. Accept a compatible blood request below to begin.
            </span>
            <button
              onClick={() => onNavigateTab('nearby_requests')}
              style={{ background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.5rem 1rem', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
            >
              🚨 View Nearby Requests (30km)
            </button>
          </div>
        ) : (() => {
          const reqUser = activeDonationReq.requester && typeof activeDonationReq.requester === 'object'
            ? activeDonationReq.requester
            : { _id: activeDonationReq.requester, name: activeDonationReq.patientName || 'Requester', phone: activeDonationReq.contactPhone, bloodGroup: activeDonationReq.bloodGroup };
          const steps = ['Accepted', 'Collected', 'Completed'];
          const currentIdx = Math.max(0, steps.indexOf(activeDonationReq.status));

          return (
            <div style={{ background: '#0a0c10', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '14px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                  <h4 style={{ margin: 0, fontSize: '1.15rem', color: '#fff' }}>
                    Requester: {reqUser.name || activeDonationReq.patientName} • <span style={{ color: '#ff3e3e' }}>{activeDonationReq.bloodGroup}</span> ({activeDonationReq.unitsRequired || 1} units)
                  </h4>
                  <p style={{ margin: '0.35rem 0 0 0', fontSize: '0.88rem', color: '#d1d5db' }}>
                    🏥 {activeDonationReq.hospitalName}{(activeDonationReq.hospitalAddress || activeDonationReq.readableAddress) ? ` • ${activeDonationReq.hospitalAddress || activeDonationReq.readableAddress}` : ''} ({calcDistKm(activeDonationReq)})
                  </p>
                  <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.84rem', color: '#9ca3af' }}>
                    📞 Contact: <strong style={{ color: '#fff' }}>{activeDonationReq.contactPhone}</strong> • 🚨 Urgency: <strong style={{ color: '#f87171' }}>{activeDonationReq.urgency}</strong>
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {activeDonationReq.contactPhone && activeDonationReq.contactPhone !== 'Shared upon acceptance' && (
                    <a href={`tel:${activeDonationReq.contactPhone}`} style={{ textDecoration: 'none' }}>
                      <button style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}>
                        📞 Call Requester
                      </button>
                    </a>
                  )}
                  <button
                    onClick={() => onChatRequester({ ...reqUser, phone: activeDonationReq.contactPhone, bloodGroup: activeDonationReq.bloodGroup })}
                    style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    💬 Chat with Requester
                  </button>
                  <button
                    onClick={() => onTrackActiveDonation(activeDonationReq)}
                    style={{ background: 'rgba(0, 210, 255, 0.12)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    🗺️ Live Map & Route
                  </button>
                  <button
                    onClick={() => onCancelRequest(activeDonationReq._id || activeDonationReq.id)}
                    style={{ background: 'transparent', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.45)', padding: '0.45rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                  >
                    ✕ Cancel Commitment
                  </button>
                </div>
              </div>

              {/* Live Location Sharing Controls & Donation Progress Bar */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', paddingTop: '0.6rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                <div style={{ fontSize: '0.82rem', color: '#9ca3af' }}>
                  📍 Live Location Sharing:{' '}
                  <strong style={{ color: (user?.locationConsent || isSharingLiveLocation) ? '#10b981' : '#f59e0b' }}>
                    {isSharingLiveLocation ? 'Active (Streaming GPS with Consent)' : user?.locationConsent ? 'Enabled' : 'Disabled'}
                  </strong>
                  {user?.locationUpdatedAt && (
                    <span> • Last Updated: <strong style={{ color: '#d1d5db' }}>{new Date(user.locationUpdatedAt).toLocaleString()}</strong></span>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                  {!isSharingLiveLocation && !user?.locationConsent ? (
                    onStartLocationSharing && (
                      <button
                        onClick={onStartLocationSharing}
                        style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.4rem 0.85rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                      >
                        📍 Start Location Sharing
                      </button>
                    )
                  ) : (
                    onStopLocationSharing && (
                      <button
                        onClick={onStopLocationSharing}
                        style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.4rem 0.85rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                      >
                        ⏹️ Stop Location Sharing
                      </button>
                    )
                  )}
                </div>
              </div>

              {locationPermissionError && (
                <div style={{ background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)', color: '#fcd34d', padding: '0.55rem 0.85rem', borderRadius: '8px', fontSize: '0.8rem' }}>
                  ⚠️ {locationPermissionError}
                </div>
              )}

              {/* Donation Progress Bar */}
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', paddingTop: '0.5rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
                {steps.map((st, idx) => (
                  <div key={st} style={{ flex: 1, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span style={{ width: '20px', height: '20px', borderRadius: '50%', background: idx <= currentIdx ? '#10b981' : '#1f2937', color: '#fff', fontSize: '0.7rem', fontWeight: 'bold', display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                      {idx <= currentIdx ? '✓' : idx + 1}
                    </span>
                    <span style={{ fontSize: '0.8rem', fontWeight: idx === currentIdx ? 700 : 500, color: idx <= currentIdx ? '#10b981' : '#9ca3af' }}>
                      {st === 'Accepted' ? 'Donor Accepted' : st === 'Collected' ? 'Units Collected' : 'Verified Completed'}
                    </span>
                  </div>
                ))}
              </div>

              {/* Patient-Initiated OTP Confirmation Status (Read-Only for Donor) */}
              {(() => {
                const cv = activeDonationReq.completionVerification || {};
                const isPatientConfirmed =
                  cv.patientConfirmationStatus === 'Patient Confirmed' ||
                  activeDonationReq.status === 'Patient Confirmed' ||
                  activeDonationReq.status === 'Completed';
                const isNotReceived =
                  cv.patientConfirmationStatus === 'Not Received' ||
                  activeDonationReq.status === 'Not Received';

                return (
                  <div style={{ background: '#121620', border: '1px solid rgba(0, 210, 255, 0.25)', borderRadius: '10px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
                      <strong style={{ color: '#00d2ff', fontSize: '0.88rem' }}>
                        🔐 Patient Confirmation Status
                      </strong>
                      <span style={{
                        padding: '0.2rem 0.6rem',
                        borderRadius: '999px',
                        fontSize: '0.76rem',
                        fontWeight: 700,
                        background: isPatientConfirmed ? 'rgba(16, 185, 129, 0.16)' : isNotReceived ? 'rgba(239, 68, 68, 0.16)' : 'rgba(250, 204, 21, 0.15)',
                        color: isPatientConfirmed ? '#10b981' : isNotReceived ? '#fca5a5' : '#fde047'
                      }}>
                        {isPatientConfirmed
                          ? '✅ Patient Confirmed'
                          : isNotReceived
                            ? '❌ Marked Not Received'
                            : '⏳ Pending Patient Confirmation'}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.82rem', color: '#9ca3af', lineHeight: 1.5 }}>
                      {isPatientConfirmed
                        ? `The requester verified this donation${cv.requesterConfirmedAt ? ` on ${new Date(cv.requesterConfirmedAt).toLocaleString()}` : ''}. Your cooldown & donation history have been updated.`
                        : cv.otpSentToEmailMasked
                          ? `The patient initiated confirmation. Check your registered email (${cv.otpSentToEmailMasked}) for the 6-digit OTP and share it with the patient after completing your blood donation.`
                          : 'After you donate blood, ask the patient to click "Confirm Blood Received" — an OTP will be emailed to you to share with the patient.'}
                    </p>
                  </div>
                );
              })()}
            </div>
          );
        })()}
      </div>

      {/* NEARBY BLOOD REQUESTS FEED (<= 30 KM AI MATCHED) */}
      <div id="donor-incoming-requests-section" style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h3 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span>🚨</span> Nearby Blood Requests ({myIncomingRequests.length})
            </h3>
            <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: '0.25rem 0 0 0' }}>
              AI-matched compatible blood requests within 30 km: inspect hospital destination or accept/reject pending requests.
            </p>
          </div>
          {pendingCount > 0 && (
            <span style={{ background: '#b91c1c', color: '#fff', fontSize: '0.8rem', fontWeight: 800, padding: '0.3rem 0.85rem', borderRadius: '999px', boxShadow: '0 0 12px rgba(185, 28, 28, 0.5)' }}>
              {pendingCount} PENDING ACTION
            </span>
          )}
        </div>

        {myIncomingRequests.length === 0 ? (
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '2.5rem', textAlign: 'center', border: '1px dashed rgba(255,255,255,0.1)' }}>
            <span style={{ fontSize: '2.5rem', display: 'block', marginBottom: '0.75rem' }}>🔕</span>
            <h4 style={{ fontSize: '1.15rem', color: '#fff', margin: 0 }}>No compatible blood requests within 30 km right now</h4>
            <p style={{ color: '#9ca3af', fontSize: '0.9rem', marginTop: '0.4rem' }}>
              Keep your donation status <strong style={{ color: user?.isAvailable ? '#10b981' : '#f59e0b' }}>{user?.isAvailable ? 'AVAILABLE (ONLINE)' : 'OFF DUTY'}</strong> to receive matching alerts.
            </p>
            {!user?.isAvailable && (
              <button
                onClick={() => onToggleAvailability(true)}
                style={{ marginTop: '1rem', background: '#10b981', color: '#fff', border: 'none', padding: '0.55rem 1.25rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer' }}
              >
                Turn On Availability
              </button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {myIncomingRequests.map((req) => {
              const acceptedByMe = ['Accepted', 'Collected'].includes(req.status) && isRequestAcceptedByMe(req);
              const acceptedByAnother = !acceptedByMe && Boolean(req.acceptedDonor) && ['Accepted', 'Collected', 'Completed'].includes(req.status);
              const isOtherLocked = req.status === 'Pending' && hasActiveCommitment;
              const isEligibleAndAvailable = Boolean(user?.isAvailable) && eligibilityInfo?.isEligible === true && !hasActiveCommitment;
              const canAcceptOrReject = isDonor && req.status === 'Pending' && !acceptedByAnother && isEligibleAndAvailable && (!req.targetDonor || isTargetedToMe(req));
              const requesterLabel = req.requester?.name || req.patientName || 'Permitted Requester';
              const reqDateLabel = req.createdAt ? new Date(req.createdAt).toLocaleDateString() : 'Today';
              const isPrivateContact = req.contactPhone === 'Shared upon acceptance' || (!acceptedByMe && req.status === 'Pending');

              return (
                <div
                  key={req._id || req.id}
                  style={{
                    background: acceptedByMe ? 'rgba(16, 185, 129, 0.08)' : req.status === 'Pending' ? '#181e2b' : '#0a0c10',
                    border: acceptedByMe ? '1px solid rgba(16, 185, 129, 0.5)' : req.status === 'Pending' ? '1px solid rgba(255, 62, 62, 0.4)' : '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '14px',
                    padding: '1.5rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '1.25rem'
                  }}
                >
                  <div style={{ display: 'flex', gap: '1.2rem', alignItems: 'center' }}>
                    <div style={{
                      background: req.urgency === 'Critical' ? '#b91c1c' : req.urgency === 'High' ? '#ea580c' : '#2563eb',
                      color: '#fff',
                      width: '56px',
                      height: '56px',
                      borderRadius: '12px',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'center',
                      alignItems: 'center',
                      fontWeight: 900
                    }}>
                      <span style={{ fontSize: '1.2rem', lineHeight: 1 }}>{req.bloodGroup}</span>
                      <span style={{ fontSize: '0.65rem', opacity: 0.85, marginTop: '2px' }}>{req.unitsRequired || 1} Units</span>
                    </div>

                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <h4 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 'bold', color: '#fff' }}>
                          Requester: {requesterLabel}
                        </h4>
                        <span style={{
                          background: req.urgency === 'Critical' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(234, 179, 8, 0.2)',
                          color: req.urgency === 'Critical' ? '#f87171' : '#facc15',
                          padding: '0.15rem 0.5rem',
                          borderRadius: '4px',
                          fontSize: '0.75rem',
                          fontWeight: 'bold'
                        }}>
                          🚨 {req.urgency || 'Normal'}
                        </span>
                        {req.aiMatchPercentage !== null && req.aiMatchPercentage !== undefined && (
                          <span style={{ background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                            🤖 {req.aiMatchPercentage}% AI Match
                          </span>
                        )}
                        <span style={{ background: '#1e293b', color: '#00d2ff', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 700 }}>
                          Status: {acceptedByAnother ? 'Already Assigned' : req.status}
                        </span>
                        {acceptedByMe && (
                          <span style={{ background: '#10b981', color: '#fff', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                            Your Active Donation Request
                          </span>
                        )}
                        {acceptedByAnother && (
                          <span style={{ background: '#374151', color: '#facc15', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                            Already Assigned
                          </span>
                        )}
                        {isOtherLocked && (
                          <span style={{ background: 'rgba(245, 158, 11, 0.2)', color: '#fbbf24', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                            Already Committed
                          </span>
                        )}
                      </div>

                      <p style={{ fontSize: '0.85rem', color: '#d1d5db', margin: '0.3rem 0 0 0' }}>
                        🏥 {req.hospitalName}{(req.hospitalAddress || req.readableAddress) ? ` • ${req.hospitalAddress || req.readableAddress}` : ''} • 📍 {calcDistKm(req)} • 📅 {reqDateLabel}
                      </p>

                      <div style={{ fontSize: '0.8rem', color: '#9ca3af', marginTop: '0.3rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                        <span>🩸 Units: <strong style={{ color: '#fff' }}>{req.unitsRequired || 1}</strong></span>
                        <span>📞 Contact: <strong style={{ color: '#fff' }}>{isPrivateContact ? 'Shared upon acceptance' : req.contactPhone}</strong></span>
                        {req.additionalDetails && <span>📝 Note: <span style={{ color: '#d1d5db' }}>{req.additionalDetails}</span></span>}
                      </div>
                    </div>
                  </div>

                  {/* Action Buttons */}
                  <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                    <button
                      onClick={() => onOpenRequestDetails(req)}
                      style={{ background: '#1e293b', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.55rem 0.9rem', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      📄 View Details
                    </button>
                    <button
                      onClick={() => onOpenRequestDetails(req)}
                      style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.35)', padding: '0.55rem 0.9rem', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      📍 Check Location
                    </button>

                    {acceptedByMe ? (
                      <button
                        onClick={() => onChatRequester({ ...(req.requester && typeof req.requester === 'object' ? req.requester : { _id: req.requester, name: requesterLabel }), phone: req.contactPhone, bloodGroup: req.bloodGroup })}
                        style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.55rem 1rem', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 'bold', cursor: 'pointer' }}
                      >
                        💬 Chat
                      </button>
                    ) : acceptedByAnother ? (
                      <span style={{ background: '#374151', color: '#facc15', padding: '0.55rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.82rem' }}>
                        🔒 This request has already been assigned to another donor.
                      </span>
                    ) : (isDonor && req.status === 'Pending') ? (
                      !isEligibleAndAvailable ? (
                        !user?.isAvailable ? (
                          <button
                            onClick={() => onToggleAvailability(true)}
                            style={{ background: '#1e293b', color: '#9ca3af', border: '1px dashed #4b5563', padding: '0.55rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', cursor: 'pointer' }}
                          >
                            Enable Availability to Accept
                          </button>
                        ) : (
                          <span
                            style={{
                              background: '#374151',
                              color: '#fbbf24',
                              padding: '0.55rem 1rem',
                              borderRadius: '8px',
                              fontWeight: 'bold',
                              fontSize: '0.82rem'
                            }}
                          >
                            🔒 {hasActiveCommitment ? 'Already Committed' : (eligibilityInfo?.statusLabel || 'Eligibility Required')}
                          </span>
                        )
                      ) : canAcceptOrReject ? (
                        <>
                          <button
                            onClick={() => onAcceptRequest(req)}
                            disabled={submittingRequestId === (req._id || req.id)}
                            style={{
                              background: '#10b981',
                              color: '#fff',
                              border: 'none',
                              padding: '0.6rem 1.2rem',
                              borderRadius: '8px',
                              fontWeight: 'bold',
                              fontSize: '0.88rem',
                              cursor: submittingRequestId === (req._id || req.id) ? 'wait' : 'pointer'
                            }}
                          >
                            {submittingRequestId === (req._id || req.id) ? 'Accepting...' : '❤️ ACCEPT REQUEST'}
                          </button>
                          <button
                            onClick={() => onRespondRequest(req._id || req.id, 'reject')}
                            disabled={submittingRequestId === (req._id || req.id)}
                            style={{
                              background: 'transparent',
                              color: '#ef4444',
                              border: '1px solid #ef4444',
                              padding: '0.6rem 1rem',
                              borderRadius: '8px',
                              fontWeight: 'bold',
                              fontSize: '0.85rem',
                              cursor: submittingRequestId === (req._id || req.id) ? 'wait' : 'pointer'
                            }}
                          >
                            ✕ REJECT
                          </button>
                        </>
                      ) : null
                    ) : (
                      <span style={{ background: 'rgba(156, 163, 175, 0.15)', color: '#d1d5db', padding: '0.45rem 0.9rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.82rem' }}>
                        {req.status}
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* DONATION HISTORY (PATIENT CONFIRMED DONATIONS SEPARATED FROM NOT RECEIVED / CANCELLED REQUESTS) */}
      {(() => {
        const completedList = donationHistory.filter(d => ['Patient Confirmed', 'Completed', 'Verified'].includes(d.status));
        const unsuccessfulList = unsuccessfulHistory.length > 0
          ? unsuccessfulHistory
          : donationHistory.filter(d => ['Not Received', 'Cancelled', 'Rejected'].includes(d.status));

        return (
          <div id="donor-donation-history-section" style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div>
              <h3 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, color: '#fff' }}>
                📜 My Donation History ({completedList.length} Patient Confirmed • {unsuccessfulList.length} Unsuccessful)
              </h3>
              <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: '0.25rem 0 0 0' }}>
                Patient-confirmed blood donations separated from cancelled, rejected, or not-received requests.
              </p>
            </div>

            {/* Patient Confirmed Donations Table */}
            <div>
              <h4 style={{ margin: '0 0 0.75rem 0', fontSize: '1rem', color: '#10b981' }}>✅ Patient Confirmed Donations ({completedList.length})</h4>
              {completedList.length === 0 ? (
                <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: 0 }}>No patient-confirmed donations recorded in MongoDB yet.</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Donor</th>
                        <th>Blood Group</th>
                        <th>Hospital</th>
                        <th>Units</th>
                        <th>Donation Date</th>
                        <th>Verification Status</th>
                        <th>Next Eligible Date</th>
                        <th>Days Remaining</th>
                        <th>Certificate</th>
                      </tr>
                    </thead>
                    <tbody>
                      {completedList.map(don => {
                        const nextDt = don.nextEligibleDate ? new Date(don.nextEligibleDate) : null;
                        const daysRem = don.daysRemaining !== undefined
                          ? don.daysRemaining
                          : (nextDt && nextDt.getTime() > Date.now()
                              ? Math.max(1, Math.ceil((nextDt.getTime() - Date.now()) / (24 * 60 * 60 * 1000)))
                              : 0);
                        return (
                        <tr key={don._id}>
                          <td>{don.donorName || don.donor?.name || user?.name || 'Donor'}</td>
                          <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>{don.bloodGroup}</td>
                          <td>{don.hospitalName || don.hospital?.name || 'Authorized Blood Centre'}</td>
                          <td>{don.units || 1}</td>
                          <td>{don.donationDate ? new Date(don.donationDate).toLocaleDateString() : '—'}</td>
                          <td>
                            <span style={{ padding: '0.2rem 0.55rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 'bold', background: 'rgba(16, 185, 129, 0.15)', color: '#10b981' }}>
                              {don.verificationStatus || 'Patient Confirmed'}
                            </span>
                          </td>
                          <td>{nextDt ? nextDt.toISOString().split('T')[0] : '—'}</td>
                          <td style={{ color: daysRem > 0 ? '#facc15' : '#93c5fd', fontWeight: 600 }}>
                            {daysRem > 0 ? `${daysRem} day(s)` : 'Interval Completed'}
                          </td>
                          <td>
                            {don.certificateIssued ? (
                              <button
                                onClick={() => onSelectCertificate({
                                  certificateId: don.certificateId || `LLAI-CERT-${String(don._id).slice(-6).toUpperCase()}`,
                                  donorName: user?.name || 'Donor',
                                  bloodGroup: don.bloodGroup,
                                  donationType: don.donationType || 'Whole Blood',
                                  units: don.units || 1,
                                  hospitalName: don.hospitalName || don.hospital?.name || 'Authorized Blood Centre',
                                  donationDate: don.donationDate,
                                  nextEligibleDate: don.nextEligibleDate
                                })}
                                style={{ background: 'rgba(0, 210, 255, 0.15)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.3rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' }}
                              >
                                📜 View Certificate
                              </button>
                            ) : '—'}
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {/* Unsuccessful (Cancelled & Rejected) Requests Table */}
            <div style={{ borderTop: '1px solid rgba(255,255,255,0.06)', paddingTop: '1.25rem' }}>
              <h4 style={{ margin: '0 0 0.75rem 0', fontSize: '1rem', color: '#9ca3af' }}>🗂️ Cancelled &amp; Rejected Requests ({unsuccessfulList.length})</h4>
              {unsuccessfulList.length === 0 ? (
                <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: 0 }}>No cancelled or rejected requests recorded.</p>
              ) : (
                <div style={{ overflowX: 'auto' }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Hospital</th>
                        <th>Blood Group</th>
                        <th>Units</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {unsuccessfulList.map(item => (
                        <tr key={item._id}>
                          <td>{item.donationDate ? new Date(item.donationDate).toLocaleDateString() : '—'}</td>
                          <td>{item.hospitalName}{item.hospitalAddress ? ` • ${item.hospitalAddress}` : ''}</td>
                          <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>{item.bloodGroup}</td>
                          <td>{item.units || 1}</td>
                          <td>
                            <span style={{
                              padding: '0.2rem 0.55rem',
                              borderRadius: '6px',
                              fontSize: '0.75rem',
                              fontWeight: 'bold',
                              background: 'rgba(239, 68, 68, 0.15)',
                              color: '#ef4444'
                            }}>
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
