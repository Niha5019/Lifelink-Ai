import React from 'react';

export function RequestTrackingView({
  simRequest,
  simRequestId,
  simStatus,
  simDonor,
  simMessage,
  recentRequests,
  currentUserId,
  user,
  isDonor = false,
  trackingData = null,
  isSharingLiveLocation = false,
  locationPermissionError = '',
  onStartLocationSharing,
  onStopLocationSharing,
  matchedDonors = [],
  isMatchingLoading = false,
  onRefreshMatches,
  setActiveDonorForMsg
}) {
  const trackedReq = simRequest ||
    recentRequests.find(r => (r._id || r.id) === simRequestId) ||
    recentRequests.find(r => (r.requester?._id || r.requester) === currentUserId) ||
    null;
  const effectiveStatus = trackingData?.status || trackedReq?.status || simStatus;
  const isActiveTrackingStage = ['Accepted', 'Collected'].includes(effectiveStatus);
  const trackedDonor = trackingData?.assignedDonor ||
    simDonor ||
    (trackedReq?.acceptedDonor && typeof trackedReq.acceptedDonor === 'object' ? trackedReq.acceptedDonor : null) ||
    (trackedReq?.targetDonor && typeof trackedReq.targetDonor === 'object' ? trackedReq.targetDonor : null);
  const donorConsentEnabled = Boolean(
    isActiveTrackingStage &&
    (trackingData?.assignedDonor ? trackingData.assignedDonor.locationConsent : (trackedDonor?.locationConsent))
  );
  const rawDonorCoords = trackingData?.assignedDonor?.coordinates || trackedDonor?.location?.coordinates;
  const donorHasCoords = Boolean(
    donorConsentEnabled &&
    Array.isArray(rawDonorCoords) &&
    rawDonorCoords.length === 2 &&
    (Number(rawDonorCoords[0]) !== 0 || Number(rawDonorCoords[1]) !== 0)
  );
  const hospCoords = trackingData?.hospital?.coordinates || trackedReq?.hospitalLocation?.coordinates;
  const hasHospCoords = Array.isArray(hospCoords) && hospCoords.length === 2 && (Number(hospCoords[0]) !== 0 || Number(hospCoords[1]) !== 0);

  let liveDistanceKm = trackingData?.distanceKm ?? null;
  if (liveDistanceKm === null && donorHasCoords && hasHospCoords) {
    const lat1 = Number(rawDonorCoords[1]);
    const lon1 = Number(rawDonorCoords[0]);
    const lat2 = Number(hospCoords[1]);
    const lon2 = Number(hospCoords[0]);
    const R = 6371;
    const dLat = ((lat2 - lat1) * Math.PI) / 180;
    const dLon = ((lon2 - lon1) * Math.PI) / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
    liveDistanceKm = parseFloat((R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
  }
  const liveEtaMinutes = trackingData?.estimatedArrivalMinutes ??
    (liveDistanceKm !== null ? Math.max(2, Math.round((liveDistanceKm / 30) * 60)) : null);
  const trackingStatusLabel = !isActiveTrackingStage
    ? `Tracking Inactive (${effectiveStatus})`
    : donorHasCoords
      ? 'Live GPS Active'
      : 'Sharing Disabled / Waiting for GPS';
  const lastLocationTime = trackingData?.assignedDonor?.locationUpdatedAt || trackedDonor?.locationUpdatedAt;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div>
        <h2 style={{ fontSize: '1.8rem', margin: 0 }}>
          Request Tracking ({trackedReq?.hospitalName || simRequestId || 'Active Request'})
        </h2>
        {trackedReq && (
          <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: '0.35rem 0 0 0' }}>
            Blood Group: <strong style={{ color: '#ff3e3e' }}>{trackedReq.bloodGroup}</strong> ({trackedReq.unitsRequired || 1} units)
            {(trackedReq.hospitalAddress || trackedReq.readableAddress) ? ` • ${trackedReq.hospitalAddress || trackedReq.readableAddress}` : ''}
          </p>
        )}

        {/* Pipeline Steps Tracker */}
        <div style={{ background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.25)', borderRadius: '12px', padding: '1.5rem', marginTop: '1rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span style={{ fontSize: '1.05rem', fontWeight: 'bold' }}>
              Current Status: <span style={{ color: ['Rejected', 'Cancelled'].includes(effectiveStatus) ? '#ef4444' : '#10b981' }}>
                {['Rejected', 'Cancelled'].includes(effectiveStatus) ? '🔴' : '🟢'} {effectiveStatus}
              </span>
            </span>
            {simMessage && <span style={{ fontSize: '0.9rem', color: '#9ca3af' }}>{simMessage}</span>}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', position: 'relative', padding: '0.5rem 0' }}>
            <div style={{ position: 'absolute', top: '50%', left: '0', right: '0', height: '3px', background: '#374151', zIndex: 1 }}></div>
            {['Pending', 'AI Matching', 'Donors Notified', 'Accepted', 'Collected', 'Completed'].map((step, idx) => {
              const stepsList = ['Pending', 'AI Matching', 'Donors Notified', 'Accepted', 'Collected', 'Completed'];
              const currentIdx = stepsList.indexOf(effectiveStatus);
              const stepIdx = stepsList.indexOf(step);
              const isDone = currentIdx >= 0 && stepIdx <= currentIdx;
              const isCurrent = stepIdx === currentIdx;

              return (
                <div key={step} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', position: 'relative', zIndex: 2, flex: 1 }}>
                  <div style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    background: isCurrent ? '#10b981' : isDone ? '#047857' : '#1f2937',
                    border: isCurrent ? '3px solid #fff' : 'none',
                    display: 'flex',
                    justifyContent: 'center',
                    alignItems: 'center',
                    color: '#fff',
                    fontSize: '0.75rem',
                    fontWeight: 'bold'
                  }}>
                    {isDone ? '✓' : idx + 1}
                  </div>
                  <span style={{ fontSize: '0.8rem', color: isCurrent ? '#10b981' : isDone ? '#fff' : '#9ca3af', marginTop: '0.5rem', fontWeight: isCurrent ? 'bold' : '500' }}>
                    {step}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {trackedDonor && ['Accepted', 'Collected', 'Completed'].includes(effectiveStatus) && (
        <div style={{ background: '#121620', border: '1px solid rgba(16, 185, 129, 0.35)', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <div>
              <strong style={{ color: '#10b981', fontSize: '0.95rem' }}>🩸 Assigned Donor Details & Live Location Status</strong>
              <p style={{ margin: '0.25rem 0 0 0', color: '#fff', fontSize: '0.95rem' }}>
                <strong>{trackedDonor.name}</strong> ({trackedDonor.bloodGroup || trackedReq?.bloodGroup || 'O+'})
                {trackedDonor.phone ? ` • 📞 ${trackedDonor.phone}` : ''}
                {trackedDonor.address ? ` • 📍 ${trackedDonor.address}` : ''}
              </p>
              <p style={{ margin: '0.3rem 0 0 0', fontSize: '0.82rem', color: donorHasCoords ? '#00d2ff' : '#fbbf24' }}>
                {donorHasCoords
                  ? `📍 ${trackingStatusLabel}${liveDistanceKm !== null ? ` • Distance: ${liveDistanceKm} km` : ''}${liveEtaMinutes !== null ? ` • Est. Arrival: ~${liveEtaMinutes} mins` : ''}${lastLocationTime ? ` • Last Updated: ${new Date(lastLocationTime).toLocaleString()}` : ''}`
                  : !isActiveTrackingStage
                    ? `⏹️ ${trackingStatusLabel} — Live location sharing stopped because the request is ${effectiveStatus.toLowerCase()}.`
                    : '🔒 Location sharing is disabled by the assigned donor or GPS is currently unavailable.'}
              </p>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {isDonor && isActiveTrackingStage && (
                (!isSharingLiveLocation && !user?.locationConsent) ? (
                  onStartLocationSharing && (
                    <button
                      onClick={onStartLocationSharing}
                      style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      📍 Start Location Sharing
                    </button>
                  )
                ) : (
                  onStopLocationSharing && (
                    <button
                      onClick={onStopLocationSharing}
                      style={{ background: '#ef4444', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      ⏹️ Stop Sharing
                    </button>
                  )
                )
              )}
              {trackedDonor.phone && (
                <a href={`tel:${trackedDonor.phone}`} style={{ textDecoration: 'none' }}>
                  <button style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}>
                    📞 Call Donor
                  </button>
                </a>
              )}
              {!isDonor && (
                <button
                  onClick={() => setActiveDonorForMsg(trackedDonor)}
                  style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.45rem 0.9rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                >
                  💬 Chat Donor
                </button>
              )}
            </div>
          </div>

          {isDonor && locationPermissionError && (
            <div style={{ background: 'rgba(245, 158, 11, 0.12)', border: '1px solid rgba(245, 158, 11, 0.35)', color: '#fcd34d', padding: '0.55rem 0.85rem', borderRadius: '8px', fontSize: '0.82rem' }}>
              ⚠️ {locationPermissionError}
            </div>
          )}
        </div>
      )}

      {trackedReq && effectiveStatus === 'Pending' && (
        <div style={{ background: '#121620', border: '1px solid rgba(0, 210, 255, 0.25)', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.9rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
            <strong style={{ color: '#00d2ff', fontSize: '1rem' }}>
              🤖 AI Matched Donors Within 30 KM ({matchedDonors.length})
            </strong>
            {onRefreshMatches && (
              <button
                onClick={() => onRefreshMatches(trackedReq._id || trackedReq.id)}
                style={{ background: '#1e293b', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.35rem 0.8rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
              >
                {isMatchingLoading ? 'Refreshing...' : '🔄 Refresh'}
              </button>
            )}
          </div>

          {matchedDonors.length === 0 ? (
            <p style={{ margin: 0, color: '#fca5a5', fontSize: '0.9rem' }}>
              No compatible donors found within 30 KM.
            </p>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '0.85rem' }}>
              {matchedDonors.map((match) => {
                const d = match.donor || {};
                const lastLocText = match.lastLocationUpdate || d.locationUpdatedAt
                  ? new Date(match.lastLocationUpdate || d.locationUpdatedAt).toLocaleString()
                  : 'Not recorded';
                return (
                  <div key={d._id || d.id} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '0.9rem', fontSize: '0.82rem', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem' }}>
                      <strong style={{ color: '#fff' }}>{d.name} ({d.bloodGroup})</strong>
                      {match.aiMatchPercentage !== null && match.aiMatchPercentage !== undefined && (
                        <span style={{ color: '#c4b5fd', fontWeight: 800 }}>🤖 {match.aiMatchPercentage}%</span>
                      )}
                    </div>
                    <span style={{ color: '#00d2ff' }}>📍 Distance: {match.distanceKm} km</span>
                    <span style={{ color: '#10b981' }}>🟢 Status: {match.availabilityStatus || 'Available'}</span>
                    <span style={{ color: '#9ca3af' }}>🕒 Updated: {lastLocText}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <div>
        <label style={{ fontSize: '1rem', color: '#9ca3af', display: 'block', marginBottom: '0.5rem' }}>
          🚨 Real-time GPS & Request Destination Map
        </label>
        <div id="tracking-map" style={{ height: '420px', borderRadius: '16px' }}></div>
      </div>
    </div>
  );
}
