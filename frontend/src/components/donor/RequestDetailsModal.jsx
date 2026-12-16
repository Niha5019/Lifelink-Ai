import React, { useEffect } from 'react';

export function RequestDetailsModal({
  request,
  isDonor = false,
  currentUserId,
  eligibilityInfo,
  user,
  gpsLat,
  gpsLon,
  onClose,
  onAccept,
  onReject,
  onChatRequester
}) {
  const coords = request?.hospitalLocation?.coordinates;
  const hasHospCoords = Array.isArray(coords) && coords.length === 2 && (coords[0] !== 0 || coords[1] !== 0);
  const hospLat = hasHospCoords ? Number(coords[1]) : null;
  const hospLon = hasHospCoords ? Number(coords[0]) : null;
  const reqLocCoords = request?.requesterLocation?.coordinates;
  const canShowRequesterLoc = Boolean(
    request?.requesterLocationConsent &&
    Array.isArray(reqLocCoords) &&
    reqLocCoords.length === 2 &&
    (reqLocCoords[0] !== 0 || reqLocCoords[1] !== 0)
  );

  useEffect(() => {
    if (!request || !hasHospCoords || typeof window === 'undefined' || !window.L) return;
    const timer = setTimeout(() => {
      const container = document.getElementById('request-details-map');
      if (!container) return;
      if (window.requestDetailsLeafletMap) {
        window.requestDetailsLeafletMap.remove();
        window.requestDetailsLeafletMap = null;
      }
      const map = window.L.map('request-details-map').setView([hospLat, hospLon], 13);
      window.requestDetailsLeafletMap = map;
      window.L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
        attribution: '&copy; OpenStreetMap contributors &copy; CARTO'
      }).addTo(map);
      window.L.marker([hospLat, hospLon])
        .addTo(map)
        .bindPopup(`<b>🏥 ${request.hospitalName || 'Hospital Destination'}</b><br/>${request.hospitalAddress || request.readableAddress || ''}`)
        .openPopup();
      if (canShowRequesterLoc) {
        window.L.circleMarker([Number(reqLocCoords[1]), Number(reqLocCoords[0])], {
          radius: 7,
          color: '#00d2ff',
          fillColor: '#00d2ff',
          fillOpacity: 0.7
        })
          .addTo(map)
          .bindPopup('<b>Consented Requester Location</b>');
      }
      setTimeout(() => map.invalidateSize(), 120);
    }, 100);
    return () => {
      clearTimeout(timer);
      if (window.requestDetailsLeafletMap) {
        window.requestDetailsLeafletMap.remove();
        window.requestDetailsLeafletMap = null;
      }
    };
  }, [request?._id, request?.id, hasHospCoords, hospLat, hospLon, canShowRequesterLoc]);

  if (!request) return null;

  const accId = (request.acceptedDonor?._id || request.acceptedDonor)?.toString();
  const acceptedByMe = Boolean(
    ['Accepted', 'Collected', 'Completed'].includes(request.status) &&
    (accId === currentUserId || (Array.isArray(request.acceptedDonors) && request.acceptedDonors.some(e => (e.donor?._id || e.donor)?.toString() === currentUserId)))
  );
  const acceptedByOther = !acceptedByMe && Boolean(accId) && ['Accepted', 'Collected', 'Completed'].includes(request.status);
  const isLocked = Boolean(eligibilityInfo?.hasActiveCommitment) || (eligibilityInfo && !eligibilityInfo.isEligible);

  let distText = request.distanceKm !== undefined && request.distanceKm !== null ? `${request.distanceKm} km` : 'GPS missing';
  if (distText === 'GPS missing' && hasHospCoords) {
    const lat1 = parseFloat(gpsLat);
    const lon1 = parseFloat(gpsLon);
    if (Number.isFinite(lat1) && Number.isFinite(lon1) && (lat1 !== 0 || lon1 !== 0)) {
      const R = 6371;
      const dLat = ((hospLat - lat1) * Math.PI) / 180;
      const dLon = ((hospLon - lon1) * Math.PI) / 180;
      const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((hospLat * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
      distText = `${(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1)} km`;
    }
  }
  const routeUrl = hasHospCoords
    ? `https://www.google.com/maps/dir/?api=1&destination=${hospLat},${hospLon}`
    : null;
  const lastLocUpdate = request.requesterLocationUpdatedAt || user?.locationUpdatedAt || request.updatedAt || request.createdAt;

  return (
    <div style={{
      position: 'fixed',
      inset: 0,
      background: 'rgba(0, 0, 0, 0.8)',
      backdropFilter: 'blur(8px)',
      zIndex: 9999,
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      padding: '1rem'
    }}>
      <div style={{
        background: '#121620',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        borderRadius: '20px',
        width: '100%',
        maxWidth: '620px',
        maxHeight: '92vh',
        overflowY: 'auto',
        padding: '1.75rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1.15rem',
        boxShadow: '0 20px 60px rgba(0,0,0,0.9)'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.85rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <span style={{ background: '#b91c1c', color: '#fff', padding: '0.35rem 0.75rem', borderRadius: '8px', fontWeight: 900, fontSize: '1.1rem' }}>
              {request.bloodGroup}
            </span>
            <div>
              <h3 style={{ margin: 0, color: '#fff', fontSize: '1.25rem' }}>Blood Request Details</h3>
              <span style={{ fontSize: '0.8rem', color: '#9ca3af' }}>
                {request.unitsRequired || 1} Unit(s) • 🚨 {request.urgency || 'Normal'} • Status: {acceptedByOther ? 'Already Assigned' : request.status}
              </span>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'transparent', border: 'none', color: '#9ca3af', fontSize: '1.4rem', cursor: 'pointer' }}>✕</button>
        </div>

        <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.65rem', fontSize: '0.9rem' }}>
          <div><strong style={{ color: '#9ca3af' }}>🏥 Hospital Destination:</strong> <span style={{ color: '#fff' }}>{request.hospitalName}</span></div>
          <div><strong style={{ color: '#9ca3af' }}>📍 Hospital Address:</strong> <span style={{ color: '#fff' }}>{request.hospitalAddress || request.readableAddress || 'Hospital Location Confirmed'}</span></div>
          <div><strong style={{ color: '#9ca3af' }}>📏 Distance:</strong> <span style={{ color: '#00d2ff', fontWeight: 'bold' }}>{distText}</span></div>
          <div><strong style={{ color: '#9ca3af' }}>🕒 Last Location Update:</strong> <span style={{ color: '#d1d5db' }}>{lastLocUpdate ? new Date(lastLocUpdate).toLocaleString() : 'Not recorded'}</span></div>
          <div><strong style={{ color: '#9ca3af' }}>👤 Requester:</strong> <span style={{ color: '#fff' }}>{request.requester?.name || request.patientName || 'Requester'}</span></div>
          <div>
            <strong style={{ color: '#9ca3af' }}>📞 Contact:</strong>{' '}
            <span style={{ color: acceptedByMe ? '#10b981' : '#facc15' }}>
              {acceptedByMe ? request.contactPhone : 'Protected (shared only after you accept)'}
            </span>
          </div>
          {request.additionalDetails && (
            <div><strong style={{ color: '#9ca3af' }}>📝 Medical Notes:</strong> <span style={{ color: '#d1d5db' }}>{request.additionalDetails}</span></div>
          )}
          <div><strong style={{ color: '#9ca3af' }}>📅 Requested On:</strong> <span style={{ color: '#d1d5db' }}>{request.createdAt ? new Date(request.createdAt).toLocaleString() : 'Recent'}</span></div>
        </div>

        {hasHospCoords && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem' }}>
              <strong style={{ color: '#00d2ff', fontSize: '0.86rem' }}>
                🗺️ Hospital Map {canShowRequesterLoc ? '& Consented Requester Location' : '(Requester GPS Protected)'}
              </strong>
              {routeUrl && (
                <a
                  href={routeUrl}
                  target="_blank"
                  rel="noreferrer"
                  style={{ background: '#10b981', color: '#fff', textDecoration: 'none', padding: '0.35rem 0.75rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold' }}
                >
                  🧭 Open Route to Hospital
                </a>
              )}
            </div>
            <div id="request-details-map" style={{ height: '190px', width: '100%', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.1)', background: '#0a0c10' }} />
          </div>
        )}

        <div style={{ background: 'rgba(0, 210, 255, 0.08)', border: '1px solid rgba(0, 210, 255, 0.25)', borderRadius: '10px', padding: '0.75rem 1rem', fontSize: '0.8rem', color: '#93c5fd' }}>
          🔒 Privacy Notice: {canShowRequesterLoc ? 'Requester consented to share coordinates for coordination.' : 'Requester private GPS coordinates and personal phone details are protected and not exposed publicly.'}
        </div>

        <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end', flexWrap: 'wrap' }}>
          {acceptedByMe ? (
            <button
              onClick={() => {
                onClose();
                onChatRequester({ ...(request.requester && typeof request.requester === 'object' ? request.requester : { _id: request.requester, name: request.patientName }), phone: request.contactPhone, bloodGroup: request.bloodGroup });
              }}
              style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.6rem 1.2rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
            >
              💬 Chat with Requester
            </button>
          ) : acceptedByOther ? (
            <span style={{ background: '#374151', color: '#facc15', padding: '0.6rem 1.2rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.84rem' }}>
              🔒 This request has already been assigned to another donor.
            </span>
          ) : (isDonor && request.status === 'Pending') && (
            <>
              <button
                onClick={() => {
                  onClose();
                  onReject(request._id || request.id);
                }}
                style={{ background: 'transparent', color: '#ef4444', border: '1px solid #ef4444', padding: '0.6rem 1.1rem', borderRadius: '8px', fontWeight: 'bold', cursor: 'pointer' }}
              >
                ✕ Reject
              </button>
              <button
                disabled={isLocked || !user?.isAvailable}
                onClick={() => {
                  onClose();
                  onAccept(request);
                }}
                style={{ background: (isLocked || !user?.isAvailable) ? '#374151' : '#10b981', color: '#fff', border: 'none', padding: '0.6rem 1.3rem', borderRadius: '8px', fontWeight: 'bold', cursor: (isLocked || !user?.isAvailable) ? 'not-allowed' : 'pointer' }}
              >
                {eligibilityInfo?.hasActiveCommitment ? '🔒 Already Committed' : !user?.isAvailable ? 'Enable Availability First' : '❤️ Accept Request'}
              </button>
            </>
          )}
          <button onClick={onClose} className="btn-secondary" style={{ padding: '0.6rem 1rem' }}>Close</button>
        </div>
      </div>
    </div>
  );
}
