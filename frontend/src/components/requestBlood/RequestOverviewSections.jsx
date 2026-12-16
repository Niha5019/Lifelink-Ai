import React from 'react';

export function RequestOverviewStats({
  isLoading,
  recentRequests,
  currentUserId,
  userId,
  dashboardStats
}) {
  const myReqs = recentRequests.filter(r =>
    r.requester === currentUserId ||
    r.requester?._id === currentUserId ||
    r.requester === userId ||
    r.requester?._id === userId
  );
  const pendingCount = myReqs.filter(r => r.status === 'Pending').length;
  const assignedCount = myReqs.filter(r => ['Accepted', 'Collected'].includes(r.status)).length;
  const completedCountUser = myReqs.filter(r => ['Patient Confirmed', 'Completed'].includes(r.status)).length;

  return (
    <div className="ll-kpi-grid">
      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>🚨</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>My Blood Requests</h4>
        <strong style={{ fontSize: '1.8rem', color: '#ff3e3e', display: 'block', marginTop: '0.2rem' }}>
          {isLoading ? 'Loading...' : myReqs.length}
        </strong>
      </div>

      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>⏳</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Pending Requests</h4>
        <strong style={{ fontSize: '1.8rem', color: '#facc15', display: 'block', marginTop: '0.2rem' }}>
          {isLoading ? 'Loading...' : pendingCount}
        </strong>
      </div>

      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>🤝</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Assigned Donors</h4>
        <strong style={{ fontSize: '1.8rem', color: '#10b981', display: 'block', marginTop: '0.2rem' }}>
          {isLoading ? 'Loading...' : assignedCount}
        </strong>
      </div>

      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '1.5rem', textAlign: 'center' }}>
        <span style={{ fontSize: '2rem' }}>👥</span>
        <h4 style={{ margin: '0.5rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>Available Donors ({completedCountUser} Done)</h4>
        <strong style={{ fontSize: '1.8rem', color: '#00d2ff', display: 'block', marginTop: '0.2rem' }}>
          {isLoading ? 'Loading...' : dashboardStats.totalDonors}
        </strong>
      </div>
    </div>
  );
}

export function RequestOverviewSections({
  recentRequests,
  currentUserId,
  userId,
  matchedDonors = [],
  matchedRequestMeta = null,
  isMatchingLoading = false,
  onRefreshMatches,
  onOpenMatchedDonorsModal,
  onOpenPatientConfirmModal,
  onConfirmRequesterCompletion,
  onViewHistoryRequestDetails,
  requestHistory = null,
  onNavigateTab,
  onCancelRequest,
  onChatDonor,
  onTrackRequest
}) {
  const mySentRequests = Array.from(
    new Map(
      recentRequests
        .filter(r =>
          r.requester === currentUserId ||
          r.requester?._id === currentUserId ||
          r.requester === userId ||
          r.requester?._id === userId
        )
        .map(r => [String(r._id || r.id), r])
    ).values()
  );

  const resolveAssignedDonor = (req) => {
    if (req.acceptedDonor && typeof req.acceptedDonor === 'object') return req.acceptedDonor;
    if (Array.isArray(req.acceptedDonors) && req.acceptedDonors[0]?.donor && typeof req.acceptedDonors[0].donor === 'object') {
      return req.acceptedDonors[0].donor;
    }
    if (req.targetDonor && typeof req.targetDonor === 'object') return req.targetDonor;
    return null;
  };

  const activeMyRequests = mySentRequests.filter(r => ['Pending', 'Accepted', 'Collected', 'Rejected'].includes(r.status));
  const assignedActiveRequests = activeMyRequests.filter(r => ['Accepted', 'Collected'].includes(r.status) && resolveAssignedDonor(r));
  const historyMyRequests = Array.isArray(requestHistory)
    ? requestHistory
    : mySentRequests.filter(r => ['Patient Confirmed', 'Completed', 'Not Received', 'Cancelled', 'Rejected'].includes(r.status));

  return (
    <>
      {/* ASSIGNED DONOR DETAILS & CHAT SECTION */}
      <div id="assigned-donor-section" style={{ background: '#121620', border: '1px solid rgba(16, 185, 129, 0.25)', borderRadius: '16px', padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, color: '#10b981', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span>🤝</span> Assigned Donor Details ({assignedActiveRequests.length})
            </h3>
            <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: '0.25rem 0 0 0' }}>
              Verified donor who accepted your active blood request — call, chat, or track live arrival.
            </p>
          </div>
        </div>

        {assignedActiveRequests.length === 0 ? (
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1.25rem', border: '1px dashed rgba(255,255,255,0.1)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
            <span style={{ color: '#9ca3af', fontSize: '0.9rem' }}>
              No donor has accepted an active request yet. Once a donor accepts your request, their name, blood group, contact, chat, and live tracking will appear here.
            </span>
            <button
              onClick={() => onNavigateTab('nearby_donors')}
              style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '0.5rem 1rem', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
            >
              👥 Browse Nearby Donors
            </button>
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '1rem' }}>
            {assignedActiveRequests.map((req) => {
              const donorObj = resolveAssignedDonor(req);
              return (
                <div key={req._id || req.id} style={{ background: '#0a0c10', border: '1px solid rgba(16, 185, 129, 0.4)', borderRadius: '12px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                    <strong style={{ color: '#fff', fontSize: '1.08rem' }}>
                      {donorObj.name} ({donorObj.bloodGroup || req.bloodGroup})
                    </strong>
                    <span style={{ background: 'rgba(16, 185, 129, 0.15)', color: '#10b981', border: '1px solid rgba(16, 185, 129, 0.35)', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: 'bold' }}>
                      {donorObj.isVerifiedDonor ? '🛡️ Verified • ' : ''}{req.status}
                    </span>
                  </div>
                  <div style={{ fontSize: '0.84rem', color: '#9ca3af', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <span>🏥 Destination: <strong style={{ color: '#d1d5db' }}>{req.hospitalName}{(req.hospitalAddress || req.readableAddress) ? ` • ${req.hospitalAddress || req.readableAddress}` : ''}</strong></span>
                    {donorObj.phone && <span>📞 Phone: <strong style={{ color: '#fff' }}>{donorObj.phone}</strong></span>}
                    {donorObj.address && <span>📍 Donor Area: <strong style={{ color: '#d1d5db' }}>{donorObj.address}</strong></span>}
                  </div>
                  <div style={{ display: 'flex', gap: '0.45rem', flexWrap: 'wrap', fontSize: '0.76rem', alignItems: 'center' }}>
                    {req.completionVerification?.patientConfirmationStatus === 'Patient Confirmed' || req.status === 'Patient Confirmed' || req.status === 'Completed' ? (
                      <span style={{ padding: '0.2rem 0.6rem', borderRadius: '6px', background: 'rgba(16, 185, 129, 0.16)', border: '1px solid rgba(16, 185, 129, 0.4)', color: '#10b981', fontWeight: 700 }}>
                        ✅ Patient Confirmed{req.completionVerification?.requesterConfirmedAt ? ` • ${new Date(req.completionVerification.requesterConfirmedAt).toLocaleString()}` : ''}
                      </span>
                    ) : req.completionVerification?.patientConfirmationStatus === 'Not Received' || req.status === 'Not Received' ? (
                      <span style={{ padding: '0.2rem 0.6rem', borderRadius: '6px', background: 'rgba(239, 68, 68, 0.16)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#fca5a5', fontWeight: 700 }}>
                        ❌ Marked Not Received
                      </span>
                    ) : (
                      <span style={{ padding: '0.2rem 0.6rem', borderRadius: '6px', background: 'rgba(250, 204, 21, 0.14)', border: '1px solid rgba(250, 204, 21, 0.35)', color: '#fde047', fontWeight: 700 }}>
                        ⏳ Pending Patient Confirmation
                      </span>
                    )}
                    {req.completionVerification?.otpSentToEmailMasked && !req.completionVerification?.requesterConfirmed && (
                      <span style={{ color: '#93c5fd' }}>
                        📧 OTP sent to {req.completionVerification.otpSentToEmailMasked}
                      </span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginTop: '0.25rem' }}>
                    {donorObj.phone && (
                      <a href={`tel:${donorObj.phone}`} style={{ textDecoration: 'none' }}>
                        <button style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.4rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}>
                          📞 Call
                        </button>
                      </a>
                    )}
                    <button
                      onClick={() => onChatDonor(donorObj)}
                      style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.4rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      💬 Chat with Donor
                    </button>
                    {['Accepted', 'Collected'].includes(req.status) &&
                      req.completionVerification?.patientConfirmationStatus !== 'Patient Confirmed' &&
                      req.completionVerification?.patientConfirmationStatus !== 'Not Received' && (
                        <>
                          <button
                            onClick={() =>
                              onOpenPatientConfirmModal
                                ? onOpenPatientConfirmModal(req, 'confirm')
                                : onConfirmRequesterCompletion?.(req._id || req.id)
                            }
                            style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '0.4rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                          >
                            ✓ Confirm Blood Received
                          </button>
                          <button
                            onClick={() => onOpenPatientConfirmModal?.(req, 'not_received')}
                            style={{ background: 'rgba(239, 68, 68, 0.14)', color: '#fca5a5', border: '1px solid rgba(239, 68, 68, 0.45)', padding: '0.4rem 0.75rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                          >
                            ✕ Not Received
                          </button>
                        </>
                      )}
                    <button
                      onClick={() => onTrackRequest(req, donorObj)}
                      style={{ background: 'rgba(0, 210, 255, 0.12)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.4rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer' }}
                    >
                      📍 Track Donor
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* AI MATCHED DONORS SECTION (30 KM REAL BACKEND MATCHING) */}
      <div id="ai-matched-donors-section" style={{ background: '#121620', border: '1px solid rgba(0, 210, 255, 0.25)', borderRadius: '16px', padding: '1.75rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
          <div>
            <h3 style={{ fontSize: '1.3rem', fontWeight: 800, margin: 0, color: '#00d2ff', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
              <span>🤖</span> AI Matched Donors ({matchedDonors.length})
            </h3>
            <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: '0.25rem 0 0 0' }}>
              {matchedRequestMeta
                ? `Compatible, available & medically eligible donors within ${matchedRequestMeta.radiusKm || 30} km for ${matchedRequestMeta.bloodGroup} (${matchedRequestMeta.urgency}) at ${matchedRequestMeta.hospitalName}.`
                : 'Submit a blood request or click "Matched Donors" on a pending request to run live AI donor matching within 30 KM.'}
            </p>
          </div>
          {matchedRequestMeta?.requestId && onRefreshMatches && (
            <button
              onClick={() => onRefreshMatches(matchedRequestMeta.requestId)}
              style={{ background: 'rgba(0, 210, 255, 0.12)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.35)', padding: '0.45rem 0.9rem', borderRadius: '8px', fontSize: '0.82rem', fontWeight: 'bold', cursor: 'pointer' }}
            >
              {isMatchingLoading ? 'Refreshing...' : '🔄 Refresh Matches'}
            </button>
          )}
        </div>

        {!matchedRequestMeta ? (
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1.25rem', border: '1px dashed rgba(255,255,255,0.1)', color: '#9ca3af', fontSize: '0.9rem' }}>
            No active pending request selected for AI matching right now.
          </div>
        ) : isMatchingLoading ? (
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1.25rem', color: '#9ca3af', fontSize: '0.9rem' }}>
            Running AI compatibility, eligibility, and 30 KM distance matching...
          </div>
        ) : matchedDonors.length === 0 ? (
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1.25rem', border: '1px dashed rgba(239, 68, 68, 0.3)', color: '#fca5a5', fontSize: '0.95rem', fontWeight: 600 }}>
            No compatible donors found within {matchedRequestMeta.radiusKm || 30} KM.
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: '1rem' }}>
            {matchedDonors.map((match) => {
              const d = match.donor || {};
              const lastLocText = match.lastLocationUpdate || d.locationUpdatedAt
                ? new Date(match.lastLocationUpdate || d.locationUpdatedAt).toLocaleString()
                : 'Not recorded';
              return (
                <div key={d._id || d.id} style={{ background: '#0a0c10', border: '1px solid rgba(0, 210, 255, 0.28)', borderRadius: '12px', padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <strong style={{ color: '#fff', fontSize: '1.05rem' }}>
                      {d.name} <span style={{ color: '#ff3e3e' }}>({d.bloodGroup})</span>
                    </strong>
                    {match.aiMatchPercentage !== null && match.aiMatchPercentage !== undefined && (
                      <span style={{ background: 'rgba(139, 92, 246, 0.2)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', padding: '0.15rem 0.55rem', borderRadius: '999px', fontSize: '0.75rem', fontWeight: 800 }}>
                        🤖 {match.aiMatchPercentage}% AI Match
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.83rem', color: '#9ca3af', display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
                    <span>📍 Distance: <strong style={{ color: '#00d2ff' }}>{match.distanceKm} km</strong></span>
                    <span>🟢 Availability: <strong style={{ color: '#10b981' }}>{match.availabilityStatus || (d.isAvailable ? 'Available' : 'Unavailable')}</strong></span>
                    <span>🕒 Last Location Update: <strong style={{ color: '#d1d5db' }}>{lastLocText}</strong></span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MY BLOOD REQUESTS SECTION */}
      <div id="my-blood-requests-section" style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem' }}>
          <div>
            <h3 style={{ fontSize: '1.35rem', fontWeight: 800, margin: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span>📋</span> My Active Blood Requests ({activeMyRequests.length})
            </h3>
            <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: '0.25rem 0 0 0' }}>
              Real-time status of your blood requests, assigned donor details, chat, and live tracking.
            </p>
          </div>
          <button
            onClick={() => onNavigateTab('request_blood')}
            style={{ background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.55rem 1.1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem', boxShadow: '0 4px 15px rgba(255, 62, 62, 0.3)' }}
          >
            <span>+</span> New Blood Request
          </button>
        </div>

        {activeMyRequests.length === 0 ? (
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '2.5rem', textAlign: 'center', border: '1px dashed rgba(255,255,255,0.1)' }}>
            <span style={{ fontSize: '2.5rem', display: 'block', marginBottom: '0.75rem' }}>🩸</span>
            <h4 style={{ fontSize: '1.15rem', color: '#fff', margin: 0 }}>No active blood requests right now</h4>
            <p style={{ color: '#9ca3af', fontSize: '0.9rem', marginTop: '0.4rem', marginBottom: '1.25rem' }}>
              When you need blood, find compatible donors nearby or submit an urgent blood request.
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', gap: '1rem' }}>
              <button
                onClick={() => onNavigateTab('nearby_donors')}
                style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '0.6rem 1.25rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer' }}
              >
                👥 Find Compatible Donors
              </button>
              <button
                onClick={() => onNavigateTab('request_blood')}
                style={{ background: '#ff3e3e', color: '#fff', border: 'none', padding: '0.6rem 1.25rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', cursor: 'pointer' }}
              >
                🚨 Request Blood Now
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
            {activeMyRequests.map((req) => {
              const assignedDonorObj = resolveAssignedDonor(req);
              const isAcceptedStage = ['Accepted', 'Collected'].includes(req.status);
              const assignedDonorName = assignedDonorObj?.name || 'Assigned Donor';
              const assignedDonorPhone = assignedDonorObj?.phone || '';

              return (
                <div
                  key={req._id || req.id}
                  style={{
                    background: '#0a0c10',
                    border: isAcceptedStage ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '14px',
                    padding: '1.5rem',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: '1.25rem'
                  }}
                >
                  <div style={{ display: 'flex', gap: '1.2rem', alignItems: 'center', flex: '1 1 360px' }}>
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

                    <div style={{ flex: 1 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <h4 style={{ fontSize: '1.15rem', margin: 0, fontWeight: 'bold', color: '#fff' }}>
                          Patient: {req.patientName || 'Emergency Patient'}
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
                      </div>

                      <p style={{ fontSize: '0.85rem', color: '#d1d5db', margin: '0.3rem 0 0 0' }}>
                        🏥 {req.hospitalName}{(req.hospitalAddress || req.readableAddress) ? ` • ${req.hospitalAddress || req.readableAddress}` : ''}
                      </p>

                      <div style={{ fontSize: '0.8rem', color: '#9ca3af', marginTop: '0.35rem', display: 'flex', gap: '1rem', flexWrap: 'wrap' }}>
                        <span>🆔 Request ID: <strong style={{ color: '#d1d5db', fontFamily: 'monospace' }}>{req._id || req.id}</strong></span>
                        <span>📅 Date: <strong style={{ color: '#d1d5db' }}>{req.createdAt ? new Date(req.createdAt).toLocaleDateString() : 'Recent'}</strong></span>
                        <span>📞 Contact: <strong style={{ color: '#fff' }}>{req.contactPhone}</strong></span>
                        <span>
                          👤 Assigned Donor:{' '}
                          <strong style={{ color: isAcceptedStage && assignedDonorObj ? '#10b981' : '#00d2ff' }}>
                            {assignedDonorObj
                              ? `${assignedDonorName} (${assignedDonorObj.bloodGroup || req.bloodGroup})${assignedDonorObj.isVerifiedDonor ? ' • 🛡️ Verified' : ''}`
                              : 'Awaiting Donor Acceptance'}
                          </strong>
                        </span>
                        {assignedDonorObj?.address && isAcceptedStage && (
                          <span>📍 Donor Area: <strong style={{ color: '#d1d5db' }}>{assignedDonorObj.address}</strong></span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Live Status, Assigned Donor Actions & Tracking */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', alignItems: 'flex-end' }}>
                    {req.status === 'Pending' && (
                      <div style={{ background: 'rgba(234, 179, 8, 0.15)', border: '1px solid rgba(234, 179, 8, 0.4)', color: '#facc15', padding: '0.45rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span>⏳</span> Pending Donor Response
                      </div>
                    )}

                    {req.status === 'Accepted' && (
                      <div style={{ background: 'rgba(16, 185, 129, 0.15)', border: '1px solid rgba(16, 185, 129, 0.4)', color: '#10b981', padding: '0.45rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span>✅</span> Donor Assigned & Accepted
                      </div>
                    )}

                    {req.status === 'Collected' && (
                      <div style={{ background: 'rgba(0, 210, 255, 0.15)', border: '1px solid rgba(0, 210, 255, 0.4)', color: '#00d2ff', padding: '0.45rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span>📦</span> Units Collected at Hospital
                      </div>
                    )}

                    {req.status === 'Rejected' && (
                      <div style={{ background: 'rgba(239, 68, 68, 0.15)', border: '1px solid rgba(239, 68, 68, 0.4)', color: '#f87171', padding: '0.45rem 1rem', borderRadius: '8px', fontWeight: 'bold', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                        <span>❌</span> Rejected by Donor
                      </div>
                    )}

                    {isAcceptedStage && assignedDonorObj && (
                      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                        {assignedDonorPhone && (
                          <a href={`tel:${assignedDonorPhone}`} style={{ textDecoration: 'none' }}>
                            <button style={{ background: '#10b981', color: '#fff', border: 'none', padding: '0.35rem 0.8rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                              <span>📞</span> Call Donor
                            </button>
                          </a>
                        )}
                        <button
                          onClick={() => onChatDonor(assignedDonorObj)}
                          style={{ background: '#8b5cf6', color: '#fff', border: 'none', padding: '0.35rem 0.8rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                        >
                          <span>💬</span> Chat Donor
                        </button>
                        {req.completionVerification?.patientConfirmationStatus !== 'Patient Confirmed' &&
                          req.completionVerification?.patientConfirmationStatus !== 'Not Received' && (
                            <>
                              <button
                                onClick={() =>
                                  onOpenPatientConfirmModal
                                    ? onOpenPatientConfirmModal(req, 'confirm')
                                    : onConfirmRequesterCompletion?.(req._id || req.id)
                                }
                                style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '0.35rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                              >
                                <span>✓</span> Confirm Blood Received
                              </button>
                              <button
                                onClick={() => onOpenPatientConfirmModal?.(req, 'not_received')}
                                style={{ background: 'rgba(239, 68, 68, 0.14)', color: '#fca5a5', border: '1px solid rgba(239, 68, 68, 0.45)', padding: '0.35rem 0.7rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                              >
                                ✕ Not Received
                              </button>
                            </>
                          )}
                      </div>
                    )}

                    <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                      {['Pending', 'Accepted'].includes(req.status) && (
                        <button
                          onClick={() => onCancelRequest(req._id || req.id)}
                          style={{ background: 'transparent', color: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.45)', padding: '0.32rem 0.8rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}
                        >
                          ✕ Cancel Request
                        </button>
                      )}

                      {req.status === 'Pending' && onOpenMatchedDonorsModal && (
                        <button
                          onClick={() => onOpenMatchedDonorsModal(req)}
                          style={{ background: 'rgba(139, 92, 246, 0.18)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.4)', padding: '0.35rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                        >
                          <span>🤖</span> Matched Donors
                        </button>
                      )}

                      <button
                        onClick={() => onTrackRequest(req, assignedDonorObj)}
                        style={{ background: 'rgba(0, 210, 255, 0.1)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.35rem 0.85rem', borderRadius: '6px', fontSize: '0.8rem', fontWeight: 'bold', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem' }}
                      >
                        <span>📍</span> {isAcceptedStage ? 'Track Donor' : 'Track Request Status'}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* REQUEST HISTORY SECTION */}
      <div id="request-history-section" style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', borderRadius: '16px', padding: '2rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
        <div>
          <h3 style={{ fontSize: '1.25rem', fontWeight: 800, margin: 0, color: '#fff', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span>📜</span> Request History ({historyMyRequests.length})
          </h3>
          <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: '0.25rem 0 0 0' }}>
            Completed, cancelled, and declined blood requests stored in MongoDB.
          </p>
        </div>

        {historyMyRequests.length === 0 ? (
          <p style={{ color: '#9ca3af', fontSize: '0.9rem', margin: 0 }}>No past requests in your history yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Hospital</th>
                  <th>Blood Group</th>
                  <th>Assigned Donor</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {historyMyRequests.map((req) => {
                  const assignedDonorObj = resolveAssignedDonor(req);
                  return (
                    <tr key={req._id || req.id}>
                      <td>{req.createdAt ? new Date(req.createdAt).toLocaleDateString() : '—'}</td>
                      <td>
                        <strong style={{ color: '#fff' }}>{req.hospitalName}</strong>
                        {(req.hospitalAddress || req.readableAddress) && (
                          <span style={{ display: 'block', fontSize: '0.78rem', color: '#9ca3af' }}>
                            {req.hospitalAddress || req.readableAddress}
                          </span>
                        )}
                      </td>
                      <td style={{ color: '#ff3e3e', fontWeight: 'bold' }}>
                        {req.bloodGroup} ({req.unitsRequired || 1}u)
                      </td>
                      <td>
                        {assignedDonorObj
                          ? `${assignedDonorObj.name} (${assignedDonorObj.bloodGroup || req.bloodGroup})`
                          : '—'}
                      </td>
                      <td>
                        <span style={{
                          padding: '0.2rem 0.55rem',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: 'bold',
                          background: ['Patient Confirmed', 'Completed'].includes(req.status)
                            ? 'rgba(16, 185, 129, 0.15)'
                            : ['Rejected', 'Not Received'].includes(req.status)
                              ? 'rgba(239, 68, 68, 0.15)'
                              : 'rgba(156, 163, 175, 0.15)',
                          color: ['Patient Confirmed', 'Completed'].includes(req.status)
                            ? '#10b981'
                            : ['Rejected', 'Not Received'].includes(req.status)
                              ? '#ef4444'
                              : '#9ca3af'
                        }}>
                          {req.status}
                        </span>
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
                          <button
                            onClick={() => (onViewHistoryRequestDetails ? onViewHistoryRequestDetails(req, assignedDonorObj) : onTrackRequest(req, assignedDonorObj))}
                            style={{ background: 'rgba(0, 210, 255, 0.1)', color: '#00d2ff', border: '1px solid rgba(0, 210, 255, 0.3)', padding: '0.3rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' }}
                          >
                            View Details
                          </button>
                          {req.status === 'Rejected' && (
                            <button
                              onClick={() => onNavigateTab('nearby_donors')}
                              style={{ background: '#2563eb', color: '#fff', border: 'none', padding: '0.3rem 0.65rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 'bold', cursor: 'pointer' }}
                            >
                              Find Another Donor
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
