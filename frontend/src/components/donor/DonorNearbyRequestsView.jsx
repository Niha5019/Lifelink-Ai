import React from 'react';

export function DonorNearbyRequestsView({
  gpsLat,
  gpsLon,
  fetchCurrentGpsLocation,
  requestUrgencyFilter,
  setRequestUrgencyFilter,
  requestMaxDistance,
  setRequestMaxDistance,
  isLoading,
  recentRequests,
  user,
  currentUserId,
  isDonor,
  eligibilityInfo,
  donorActionBanner = null,
  onDismissBanner,
  submittingRequestId = null,
  getBloodCompatibility,
  onAcceptRequest,
  onRespondRequest,
  onToggleAvailability,
  onOpenRequestDetails,
  onChatRequester
}) {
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

  const filteredRequests = Array.from(
    new Map(
      recentRequests
        .filter(r => requestUrgencyFilter === 'All' || r.urgency === requestUrgencyFilter)
        .filter(r => {
          if (!isDonor) return true;
          const isMine = (r.requester?._id || r.requester)?.toString() === currentUserId;
          if (isMine) return false;
          const compatOk = r.isCompatible !== undefined ? r.isCompatible : compatibleBloodCheck(user?.bloodGroup, r.bloodGroup);
          const isTargeted = (r.targetDonor?._id || r.targetDonor)?.toString() === currentUserId;
          if (!isTargeted && !compatOk) return false;
          const dist = getRawDistanceKm(r);
          return isTargeted || (dist !== null && dist <= requestMaxDistance);
        })
        .map(r => [String(r._id || r.id), r])
    ).values()
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '1.8rem', margin: 0 }}>🚨 Nearby Blood Requests</h2>
          <p style={{ color: '#9ca3af', margin: '0.3rem 0 0 0', fontSize: '0.95rem' }}>
            Compatible blood requests within your {requestMaxDistance} km radius ({gpsLat}, {gpsLon}).
          </p>
        </div>
        <button className="btn-secondary" onClick={fetchCurrentGpsLocation} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
          📍 Refresh GPS ({gpsLat}, {gpsLon})
        </button>
      </div>

      {isDonor && donorActionBanner && (
        <div
          role="status"
          style={{
            background: donorActionBanner.type === 'success' ? 'rgba(16, 185, 129, 0.14)' : 'rgba(239, 68, 68, 0.14)',
            border: donorActionBanner.type === 'success' ? '1px solid rgba(16, 185, 129, 0.45)' : '1px solid rgba(239, 68, 68, 0.45)',
            color: donorActionBanner.type === 'success' ? '#10b981' : '#fca5a5',
            borderRadius: '12px',
            padding: '0.85rem 1.15rem',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontWeight: 700,
            fontSize: '0.9rem'
          }}
        >
          <span>{donorActionBanner.type === 'success' ? '✅ ' : '⚠️ '}{donorActionBanner.text}</span>
          {onDismissBanner && (
            <button onClick={onDismissBanner} style={{ background: 'transparent', border: 'none', color: 'inherit', fontSize: '1.1rem', cursor: 'pointer' }}>✕</button>
          )}
        </div>
      )}

      {/* Filters Bar */}
      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '14px', padding: '1.25rem', display: 'flex', gap: '1.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 200px' }}>
          <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.4rem' }}>Urgency Level</label>
          <select value={requestUrgencyFilter} onChange={e => setRequestUrgencyFilter(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.5rem', borderRadius: '6px', width: '100%' }}>
            <option value="All">All Urgency Levels</option>
            <option value="Critical">Critical Only</option>
            <option value="High">High Urgency</option>
            <option value="Normal">Normal Requests</option>
          </select>
        </div>

        <div style={{ flex: '1 1 200px' }}>
          <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.4rem' }}>Max Radius ({requestMaxDistance} km)</label>
          <input type="range" min="1" max="50" value={requestMaxDistance} onChange={e => setRequestMaxDistance(parseInt(e.target.value, 10))} style={{ width: '100%', accentColor: '#ff3e3e' }} />
        </div>
      </div>

      {/* Requests List */}
      {isLoading ? (
        <p style={{ color: '#9ca3af', fontSize: '1rem', textAlign: 'center', margin: '2rem 0' }}>Loading data...</p>
      ) : filteredRequests.length === 0 ? (
        <div style={{ background: '#121620', borderRadius: '12px', padding: '2rem', textAlign: 'center', border: '1px solid rgba(255,255,255,0.05)' }}>
          <p style={{ color: '#9ca3af', fontSize: '1.1rem', margin: 0 }}>No compatible blood requests found within {requestMaxDistance} km.</p>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {filteredRequests.map((req) => {
            const dist = getRawDistanceKm(req);
            const accId = (req.acceptedDonor?._id || req.acceptedDonor)?.toString();
            const acceptedByMe = Boolean(
              ['Accepted', 'Collected'].includes(req.status) &&
              (accId === currentUserId || (Array.isArray(req.acceptedDonors) && req.acceptedDonors.some(e => (e.donor?._id || e.donor)?.toString() === currentUserId)))
            );
            const acceptedByOther = !acceptedByMe && Boolean(accId) && ['Accepted', 'Collected', 'Completed'].includes(req.status);
            const isTargetedToMe = req.targetDonor && ((req.targetDonor?._id || req.targetDonor)?.toString() === currentUserId);
            const isTargetedToOther = req.targetDonor && !isTargetedToMe;
            const isAlreadyCommitted = Boolean(eligibilityInfo?.hasActiveCommitment);
            const isEligibleAndAvailable = Boolean(user?.isAvailable) && eligibilityInfo?.isEligible === true && !isAlreadyCommitted;
            const isPrivateContact = req.contactPhone === 'Shared upon acceptance' || (!acceptedByMe && req.status === 'Pending');

            return (
              <div key={req._id || req.id} style={{ background: '#121620', border: req.urgency === 'Critical' ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
                <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                  <div style={{ background: req.urgency === 'Critical' ? '#b91c1c' : req.urgency === 'High' ? '#ea580c' : '#2563eb', color: '#fff', width: '56px', height: '56px', borderRadius: '12px', display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', fontWeight: 900 }}>
                    <span style={{ fontSize: '1.2rem', lineHeight: 1 }}>{req.bloodGroup}</span>
                    <span style={{ fontSize: '0.65rem', opacity: 0.8, marginTop: '2px' }}>{req.unitsRequired || 1} Units</span>
                  </div>

                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                      <h4 style={{ fontSize: '1.2rem', margin: 0, fontWeight: 'bold' }}>{req.hospitalName}</h4>
                      <span style={{ background: req.urgency === 'Critical' ? 'rgba(239, 68, 68, 0.2)' : 'rgba(234, 179, 8, 0.2)', color: req.urgency === 'Critical' ? '#f87171' : '#facc15', padding: '0.15rem 0.5rem', borderRadius: '4px', fontSize: '0.75rem', fontWeight: 'bold' }}>
                        🚨 {req.urgency || 'Normal'}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: '#00d2ff', fontWeight: 'bold' }}>
                        📍 {dist !== null ? `${dist} km away` : 'GPS missing'}
                      </span>
                      <span style={{ fontSize: '0.75rem', color: '#9ca3af' }}>
                        Status: {acceptedByOther ? 'Already Assigned' : req.status}
                      </span>
                      {req.aiMatchPercentage !== null && req.aiMatchPercentage !== undefined && (
                        <span style={{ background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 800 }}>
                          🤖 {req.aiMatchPercentage}% AI Match
                        </span>
                      )}
                    </div>

                    <p style={{ fontSize: '0.88rem', color: '#d1d5db', margin: '0.3rem 0 0 0' }}>
                      Requester: {req.requester?.name || req.patientName || 'Patient'} {(req.hospitalAddress || req.readableAddress) ? `• ${req.hospitalAddress || req.readableAddress}` : ''} • 📅 {req.createdAt ? new Date(req.createdAt).toLocaleDateString() : 'Recent'}
                    </p>
                    <p style={{ fontSize: '0.8rem', color: '#9ca3af', margin: '0.2rem 0 0 0' }}>
                      📞 Contact: {isPrivateContact ? 'Shared upon acceptance' : req.contactPhone}
                    </p>
                  </div>
                </div>

                <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <button
                    onClick={() => onOpenRequestDetails(req)}
                    style={{ background: '#1e293b', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.55rem 0.9rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.82rem', cursor: 'pointer' }}
                  >
                    📄 View Details
                  </button>
                  <button
                    onClick={() => onOpenRequestDetails(req)}
                    style={{ background: 'rgba(16, 185, 129, 0.12)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.35)', padding: '0.55rem 0.9rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.82rem', cursor: 'pointer' }}
                  >
                    📍 Check Location
                  </button>

                  {isTargetedToOther || acceptedByOther ? (
                    <span style={{ background: '#374151', color: '#facc15', padding: '0.5rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                      🔒 This request has already been assigned to another donor.
                    </span>
                  ) : acceptedByMe ? (
                    <>
                      <span style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.4)', padding: '0.5rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold' }}>
                        ✅ Your Active Donation Request
                      </span>
                      <button
                        onClick={() => onChatRequester({ ...(req.requester && typeof req.requester === 'object' ? req.requester : { _id: req.requester, name: req.patientName }), phone: req.contactPhone, bloodGroup: req.bloodGroup })}
                        style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.5rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                      >
                        💬 Chat
                      </button>
                    </>
                  ) : (isDonor && req.status === 'Pending') ? (
                    !isEligibleAndAvailable ? (
                      !user?.isAvailable ? (
                        <button
                          onClick={() => onToggleAvailability(true)}
                          style={{ background: '#1e293b', color: '#9ca3af', border: '1px dashed #4b5563', padding: '0.55rem 0.9rem', borderRadius: '8px', fontSize: '0.8rem', cursor: 'pointer' }}
                        >
                          Enable Donor Availability to Accept
                        </button>
                      ) : (
                        <span
                          style={{ background: '#374151', color: '#fbbf24', padding: '0.55rem 0.95rem', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 700 }}
                        >
                          🔒 {isAlreadyCommitted ? 'Already Committed' : (eligibilityInfo?.statusLabel || 'Eligibility Required')}
                        </span>
                      )
                    ) : (
                      <>
                        <button
                          onClick={() => onAcceptRequest(req)}
                          disabled={submittingRequestId === (req._id || req.id)}
                          style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.55rem 1.05rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: submittingRequestId === (req._id || req.id) ? 'wait' : 'pointer' }}
                        >
                          {submittingRequestId === (req._id || req.id) ? 'Accepting...' : '❤️ Accept'}
                        </button>
                        <button
                          onClick={() => onRespondRequest(req._id || req.id, 'reject')}
                          disabled={submittingRequestId === (req._id || req.id)}
                          style={{ background: 'transparent', color: '#ef4444', border: '1px solid #ef4444', padding: '0.55rem 0.9rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: submittingRequestId === (req._id || req.id) ? 'wait' : 'pointer' }}
                        >
                          ✕ Reject
                        </button>
                      </>
                    )
                  ) : (
                    <span style={{ background: '#1e293b', color: '#9ca3af', padding: '0.5rem 0.8rem', borderRadius: '8px', fontSize: '0.8rem', fontWeight: 600 }}>
                      Status: {req.status}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
