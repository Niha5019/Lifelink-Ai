import React from 'react';

export function NearbyDonorsView({
  gpsLat,
  gpsLon,
  fetchCurrentGpsLocation,
  donorFilterGroup,
  setDonorFilterGroup,
  donorMaxDistance,
  setDonorMaxDistance,
  donorSearch,
  setDonorSearch,
  donorOnlyAvailable,
  setDonorOnlyAvailable,
  isLoading,
  dbDonors,
  user,
  recentRequests,
  calcDistanceKm,
  getBloodCompatibility,
  setSelectedDonorForRequest,
  setDirectReqPhone,
  setSendRequestModalOpen,
  setActiveDonorForMsg,
  setActiveDonorForRoute
}) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
        <div>
          <h2 style={{ fontSize: '1.8rem', margin: 0 }}>👥 Nearby Compatible Donors</h2>
          <p style={{ color: '#9ca3af', margin: '0.3rem 0 0 0', fontSize: '0.95rem' }}>
            Active registered donors filtered by blood compatibility, availability status, and GPS proximity radius.
          </p>
        </div>
        <button className="btn-secondary" onClick={fetchCurrentGpsLocation} style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>
          📍 Refresh Location ({gpsLat}, {gpsLon})
        </button>
      </div>

      {/* Filters Bar */}
      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '14px', padding: '1.25rem', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '1rem', alignItems: 'center' }}>
        <div>
          <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.4rem' }}>Blood Group</label>
          <select value={donorFilterGroup} onChange={e => setDonorFilterGroup(e.target.value)} style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.5rem', borderRadius: '6px', width: '100%' }}>
            <option value="All">All Blood Groups</option>
            <option value="A+">A+</option>
            <option value="A-">A-</option>
            <option value="B+">B+</option>
            <option value="B-">B-</option>
            <option value="AB+">AB+</option>
            <option value="AB-">AB-</option>
            <option value="O+">O+</option>
            <option value="O-">O-</option>
          </select>
        </div>

        <div>
          <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.4rem' }}>Search Radius ({donorMaxDistance} km)</label>
          <input type="range" min="1" max="50" value={donorMaxDistance} onChange={e => setDonorMaxDistance(parseInt(e.target.value, 10))} style={{ width: '100%', accentColor: '#ff3e3e' }} />
        </div>

        <div>
          <label style={{ fontSize: '0.8rem', color: '#9ca3af', display: 'block', marginBottom: '0.4rem' }}>Search Name / Location</label>
          <input type="text" value={donorSearch} onChange={e => setDonorSearch(e.target.value)} placeholder="Type name or area..." style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.5rem', borderRadius: '6px', width: '100%' }} />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '1rem' }}>
          <input type="checkbox" id="only-avail" checked={donorOnlyAvailable} onChange={e => setDonorOnlyAvailable(e.target.checked)} style={{ accentColor: '#10b981', width: '18px', height: '18px' }} />
          <label htmlFor="only-avail" style={{ fontSize: '0.85rem', color: '#fff', cursor: 'pointer' }}>Available Only</label>
        </div>
      </div>

      {/* Donors Grid */}
      {isLoading ? (
        <p style={{ color: '#9ca3af', fontSize: '1rem', textAlign: 'center', margin: '2rem 0' }}>Loading data...</p>
      ) : dbDonors.length === 0 ? (
        <div style={{ background: '#121620', borderRadius: '12px', padding: '2rem', textAlign: 'center', border: '1px solid rgba(255,255,255,0.05)' }}>
          <p style={{ color: '#9ca3af', fontSize: '1.1rem', margin: 0 }}>No donors found in database.</p>
        </div>
      ) : (() => {
        const seenDonorIds = new Set();
        const filteredDonors = dbDonors
          .filter(d => {
            const did = String(d._id || d.id || '');
            if (!did || seenDonorIds.has(did)) return false;
            seenDonorIds.add(did);
            return true;
          })
          .filter(d => (donorFilterGroup === 'All' || d.bloodGroup === donorFilterGroup || d.isCompatible === true))
          .filter(d => !donorOnlyAvailable || (d.isAvailable === true && d.eligibility?.isEligible !== false))
          .filter(d => (d.name || '').toLowerCase().includes(donorSearch.toLowerCase()) || (d.address || '').toLowerCase().includes(donorSearch.toLowerCase()))
          .filter(d => d._id !== user?._id && d.id !== user?._id && d._id !== user?.id && d.id !== user?.id)
          .map(donor => {
            const dCoords = donor.location?.coordinates;
            const hasValidCoords = Array.isArray(dCoords) && dCoords.length === 2 && (dCoords[0] !== 0 || dCoords[1] !== 0);
            const computedDistance = donor.distance !== undefined && donor.distance !== null
              ? Number(donor.distance)
              : hasValidCoords
                ? parseFloat(calcDistanceKm(parseFloat(gpsLat) || 17.4399, parseFloat(gpsLon) || 78.4983, dCoords[1], dCoords[0]).toFixed(1))
                : null;
            return { ...donor, computedDistance };
          })
          .filter(d => d.hasValidLocation !== false && d.computedDistance !== null && d.computedDistance <= donorMaxDistance);

        if (filteredDonors.length === 0) {
          return (
            <div style={{ background: '#121620', borderRadius: '12px', padding: '2rem', textAlign: 'center', border: '1px solid rgba(255,255,255,0.05)' }}>
              <p style={{ color: '#fca5a5', fontSize: '1.05rem', margin: 0, fontWeight: 600 }}>
                No compatible donors found within {donorMaxDistance} KM.
              </p>
            </div>
          );
        }

        return (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1.5rem' }}>
          {filteredDonors.map((donor) => {
              const compat = getBloodCompatibility(donor.bloodGroup || 'O+');
              const existingReq = recentRequests.find(r =>
                (r.targetDonor === donor._id || r.targetDonor?._id === donor._id || r.targetDonor === donor.id || r.targetDonor?._id === donor.id) &&
                (r.requester === user?._id || r.requester?._id === user?._id || r.requester === user?.id || r.requester?._id === user?.id) &&
                ['Pending', 'Accepted', 'Collected', 'Rejected'].includes(r.status)
              );

              return (
                <div key={donor._id || donor.id} style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', position: 'relative' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div style={{ display: 'flex', gap: '0.8rem', alignItems: 'center' }}>
                      <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.3)', color: '#ff3e3e', width: '52px', height: '52px', borderRadius: '50%', display: 'flex', justifyContent: 'center', alignItems: 'center', fontWeight: 800, fontSize: '1.2rem', boxShadow: '0 0 10px rgba(239, 68, 68, 0.2)' }}>
                        {donor.bloodGroup || 'O+'}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <h4 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 'bold' }}>{donor.name}</h4>
                          <span style={{ background: '#15803d', color: '#fff', fontSize: '0.7rem', padding: '0.15rem 0.45rem', borderRadius: '4px', fontWeight: 'bold' }}>
                            {donor.roleLabel || 'Donor'}
                          </span>
                          {donor.aiMatchPercentage !== null && donor.aiMatchPercentage !== undefined && (
                            <span style={{ background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', fontSize: '0.68rem', padding: '0.12rem 0.4rem', borderRadius: '4px', fontWeight: 'bold' }}>
                              🤖 {donor.aiMatchPercentage}% Match
                            </span>
                          )}
                          {donor.isVerifiedDonor && (
                            <span style={{ background: 'rgba(0, 210, 255, 0.15)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', fontSize: '0.68rem', padding: '0.12rem 0.4rem', borderRadius: '4px', fontWeight: 'bold' }}>
                              🛡️ Verified
                            </span>
                          )}
                        </div>
                        <p style={{ fontSize: '0.8rem', color: '#9ca3af', margin: '0.2rem 0 0 0' }}>📍 {donor.address || 'Registered Location'}</p>
                      </div>
                    </div>

                    <div style={{ background: 'linear-gradient(135deg, #00d2ff, #3b82f6)', color: '#fff', padding: '0.25rem 0.6rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 800 }}>
                      Points: {donor.rewardsPoints || 0}
                    </div>
                  </div>

                  <div style={{ background: 'rgba(255, 255, 255, 0.03)', border: '1px solid rgba(255, 255, 255, 0.05)', borderRadius: '8px', padding: '0.5rem 0.75rem', margin: '0.8rem 0', fontSize: '0.75rem' }}>
                    <span style={{ color: '#9ca3af', display: 'block', marginBottom: '2px' }}>Blood Group: <strong style={{ color: '#ff3e3e' }}>{donor.bloodGroup || 'O+'}</strong></span>
                    <span style={{ color: '#10b981', fontWeight: 600 }}>Can donate to: {compat.donate}</span>
                  </div>

                  <div style={{ borderTop: '1px solid rgba(255,255,255,0.05)', borderBottom: '1px solid rgba(255,255,255,0.05)', marginBottom: '1rem', padding: '0.6rem 0', display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#9ca3af', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <span>Status: <strong style={{ color: (donor.isAvailable && donor.eligibility?.isEligible !== false) ? '#10b981' : '#f59e0b' }}>{donor.eligibility?.statusLabel || (donor.isAvailable ? 'Available' : 'Unavailable')}</strong></span>
                    <span>Proximity: <strong style={{ color: '#00d2ff' }}>📍 {donor.computedDistance !== null ? `${donor.computedDistance} km away` : 'GPS pending'}</strong></span>
                    {donor.lastDonationDate && (
                      <span style={{ fontSize: '0.74rem', color: '#9ca3af' }}>
                        🩸 Last Donation: <strong style={{ color: '#d1d5db' }}>{new Date(donor.lastDonationDate).toISOString().split('T')[0]}</strong>
                      </span>
                    )}
                    {donor.eligibility?.nextEligibleDate && (
                      <span style={{ fontSize: '0.74rem', color: '#9ca3af' }}>
                        📅 Next Eligible: <strong style={{ color: '#10b981' }}>{new Date(donor.eligibility.nextEligibleDate).toISOString().split('T')[0]}</strong>
                      </span>
                    )}
                    <span style={{ width: '100%', fontSize: '0.74rem', color: '#9ca3af' }}>
                      🕒 Last Location Update: <strong style={{ color: '#d1d5db' }}>{donor.locationUpdatedAt ? new Date(donor.locationUpdatedAt).toLocaleString() : 'Not recorded'}</strong>
                    </span>
                  </div>

                  {existingReq ? (
                    existingReq.status === 'Pending' ? (
                      <div style={{ width: '100%', background: 'rgba(234, 179, 8, 0.15)', border: '1px solid rgba(234, 179, 8, 0.4)', color: '#facc15', padding: '0.65rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', textAlign: 'center', marginBottom: '0.5rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem' }}>
                        <span>⏳</span> Request Sent & Pending
                      </div>
                    ) : existingReq.status === 'Accepted' ? (
                      <div style={{ width: '100%', background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.4)', color: '#10b981', padding: '0.65rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', textAlign: 'center', marginBottom: '0.5rem', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem' }}>
                        <span>✅</span> Donor Accepted Request
                      </div>
                    ) : (
                      <div style={{ marginBottom: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                        <div style={{ width: '100%', background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#ef4444', padding: '0.5rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.8rem', textAlign: 'center', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem' }}>
                          <span>✕</span> Request Rejected
                        </div>
                        <button
                          onClick={() => {
                            setSelectedDonorForRequest(donor);
                            setDirectReqPhone(user?.phone || '');
                            setSendRequestModalOpen(true);
                          }}
                          style={{ width: '100%', background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.55rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem' }}
                        >
                          <span>🩸</span> Re-send Blood Request
                        </button>
                      </div>
                    )
                  ) : (
                    <button
                      onClick={() => {
                        setSelectedDonorForRequest(donor);
                        setDirectReqPhone(user?.phone || '');
                        setSendRequestModalOpen(true);
                      }}
                      style={{ width: '100%', background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.65rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem', boxShadow: '0 4px 15px rgba(255,62,62,0.3)' }}
                    >
                      <span>🩸</span> SEND BLOOD REQUEST
                    </button>
                  )}

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginBottom: '0.5rem' }}>
                    {donor.phone ? (
                      <a href={`tel:${donor.phone}`} style={{ textDecoration: 'none' }}>
                        <button style={{ width: '100%', background: '#10b981', color: '#fff', border: 'none', padding: '0.55rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.8rem', cursor: 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.3rem' }}>
                          <span>📞</span> Call Donor
                        </button>
                      </a>
                    ) : (
                      <button
                        disabled
                        title="Donor phone number is protected until they accept an assigned blood request"
                        style={{ width: '100%', background: '#1e293b', color: '#6b7280', border: 'none', padding: '0.55rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.78rem', cursor: 'not-allowed', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.3rem' }}
                      >
                        <span>🔒</span> Call After Accept
                      </button>
                    )}
                    <button
                      disabled={!existingReq || !['Accepted', 'Collected', 'Completed'].includes(existingReq.status)}
                      onClick={() => setActiveDonorForMsg(donor)}
                      title={existingReq && ['Accepted', 'Collected', 'Completed'].includes(existingReq.status) ? 'Open private chat' : 'Chat unlocks once donor accepts your request'}
                      style={{
                        width: '100%',
                        background: (existingReq && ['Accepted', 'Collected', 'Completed'].includes(existingReq.status)) ? '#8b5cf6' : '#1e293b',
                        color: (existingReq && ['Accepted', 'Collected', 'Completed'].includes(existingReq.status)) ? '#fff' : '#6b7280',
                        border: 'none',
                        padding: '0.55rem',
                        borderRadius: '8px',
                        fontWeight: 'bold',
                        fontSize: '0.8rem',
                        cursor: (existingReq && ['Accepted', 'Collected', 'Completed'].includes(existingReq.status)) ? 'pointer' : 'not-allowed',
                        display: 'flex',
                        justifyContent: 'center',
                        alignItems: 'center',
                        gap: '0.3rem'
                      }}
                    >
                      <span>{existingReq && ['Accepted', 'Collected', 'Completed'].includes(existingReq.status) ? '💬' : '🔒'}</span>{' '}
                      {existingReq && ['Accepted', 'Collected', 'Completed'].includes(existingReq.status) ? `Chat (${donor.bloodGroup})` : 'Chat After Accept'}
                    </button>
                  </div>

                  <button
                    disabled={!donor.locationConsent || !Array.isArray(donor.location?.coordinates)}
                    onClick={() => setActiveDonorForRoute({ ...donor, distance: donor.computedDistance ?? donor.distance })}
                    style={{ width: '100%', background: (!donor.locationConsent || !Array.isArray(donor.location?.coordinates)) ? '#111827' : '#1e293b', color: (!donor.locationConsent || !Array.isArray(donor.location?.coordinates)) ? '#6b7280' : '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.25)', padding: '0.55rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.8rem', cursor: (!donor.locationConsent || !Array.isArray(donor.location?.coordinates)) ? 'not-allowed' : 'pointer', display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '0.4rem' }}
                  >
                    {donor.locationConsent && Array.isArray(donor.location?.coordinates) ? '🗺️ View Route Navigation & Live Map' : '🔒 Exact GPS Coordinates Private'}
                  </button>
                </div>
              );
            })}
        </div>
        );
      })()}
    </div>
  );
}
