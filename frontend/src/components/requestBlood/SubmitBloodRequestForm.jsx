import React from 'react';

export function SubmitBloodRequestForm({
  reqBloodGroup,
  setReqBloodGroup,
  reqUnits,
  setReqUnits,
  reqUrgency,
  setReqUrgency,
  reqHospitalName,
  setReqHospitalName,
  reqAddress,
  setReqAddress,
  reqPhone,
  setReqPhone,
  reqReason,
  setReqReason,
  reqLocationLat,
  reqLocationLon,
  reqLocationStatus,
  isLocatingReqGps,
  showManualReqMap,
  setShowManualReqMap,
  captureRequestGpsLocation,
  reqLocationConsent = false,
  setReqLocationConsent,
  submitRequestForm,
  isSubmittingRequest = false
}) {
  return (
    <div style={{ maxWidth: '700px', margin: '0 auto' }}>
      <h2 style={{ fontSize: '1.8rem', marginBottom: '1.5rem' }}>Request Blood</h2>

      <form onSubmit={submitRequestForm} style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', background: '#121620', padding: '2.5rem', borderRadius: '16px', border: '1px solid rgba(255,255,255,0.05)' }}>
        <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '1.25rem' }}>
          <div>
            <label style={{ color: '#9ca3af', fontWeight: 600 }}>Blood Group *</label>
            <select
              value={reqBloodGroup}
              onChange={e => setReqBloodGroup(e.target.value)}
              style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.8rem 1rem', borderRadius: '8px', width: '100%', marginTop: '0.4rem' }}
              required
            >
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
            <label style={{ color: '#9ca3af', fontWeight: 600 }}>Units Required *</label>
            <input
              type="number"
              min="1"
              max="10"
              value={reqUnits}
              onChange={e => setReqUnits(e.target.value)}
              style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.8rem 1rem', borderRadius: '8px', width: '100%', marginTop: '0.4rem' }}
              required
            />
          </div>
          <div>
            <label style={{ color: '#9ca3af', fontWeight: 600 }}>Emergency Priority *</label>
            <select
              value={reqUrgency}
              onChange={e => setReqUrgency(e.target.value)}
              style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.8rem 1rem', borderRadius: '8px', width: '100%', marginTop: '0.4rem' }}
              required
            >
              <option value="Critical">Critical</option>
              <option value="High">High</option>
              <option value="Normal">Normal</option>
            </select>
          </div>
        </div>

        <div className="form-group">
          <label style={{ color: '#9ca3af', fontWeight: 600 }}>Hospital Name *</label>
          <input
            type="text"
            placeholder="e.g. Apollo Hospital, Jubilee Hills"
            value={reqHospitalName}
            onChange={e => setReqHospitalName(e.target.value)}
            style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.8rem 1rem', borderRadius: '8px', width: '100%', marginTop: '0.4rem' }}
            required
          />
        </div>

        <div className="form-group">
          <label style={{ color: '#9ca3af', fontWeight: 600 }}>Hospital Address *</label>
          <input
            type="text"
            placeholder="Street, Area, Landmark, City"
            value={reqAddress}
            onChange={e => setReqAddress(e.target.value)}
            style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.8rem 1rem', borderRadius: '8px', width: '100%', marginTop: '0.4rem' }}
            required
          />
        </div>

        <div className="form-group" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1.5rem' }}>
          <div>
            <label style={{ color: '#9ca3af', fontWeight: 600 }}>Contact Phone *</label>
            <input
              type="tel"
              value={reqPhone}
              onChange={e => setReqPhone(e.target.value)}
              style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.8rem 1rem', borderRadius: '8px', width: '100%', marginTop: '0.4rem' }}
              required
            />
          </div>
          <div>
            <label style={{ color: '#9ca3af', fontWeight: 600 }}>Medical Reason</label>
            <input
              type="text"
              value={reqReason}
              onChange={e => setReqReason(e.target.value)}
              style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.1)', color: '#fff', padding: '0.8rem 1rem', borderRadius: '8px', width: '100%', marginTop: '0.4rem' }}
              required
            />
          </div>
        </div>

        <div style={{ background: reqLocationLat && reqLocationLon ? 'rgba(16, 185, 129, 0.1)' : 'rgba(0, 210, 255, 0.08)', border: reqLocationLat && reqLocationLon ? '1px solid rgba(16, 185, 129, 0.35)' : '1px solid rgba(0, 210, 255, 0.3)', borderRadius: '10px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
            <div style={{ color: reqLocationLat && reqLocationLon ? '#10b981' : '#00d2ff', fontSize: '0.9rem' }}>
              <strong style={{ display: 'block', marginBottom: '0.2rem' }}>📍 Requester Current Location *</strong>
              <span>{reqLocationStatus}</span>
            </div>
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={captureRequestGpsLocation}
                disabled={isLocatingReqGps}
                style={{ background: '#00d2ff', color: '#000', border: 'none', padding: '0.55rem 0.9rem', borderRadius: '8px', fontSize: '0.85rem', fontWeight: 'bold', cursor: isLocatingReqGps ? 'wait' : 'pointer' }}
              >
                {isLocatingReqGps ? 'Getting GPS...' : 'Use My Current Location'}
              </button>
              <button
                type="button"
                onClick={() => setShowManualReqMap(prev => !prev)}
                className="btn-secondary"
                style={{ padding: '0.55rem 0.9rem', fontSize: '0.85rem' }}
              >
                {showManualReqMap ? 'Hide Map' : 'Select on Map'}
              </button>
            </div>
          </div>

          {showManualReqMap && (
            <div>
              <p style={{ margin: '0 0 0.45rem 0', fontSize: '0.8rem', color: '#9ca3af' }}>
                Click anywhere on the map to manually select your location if GPS is unavailable.
              </p>
              <div
                id="request-location-map"
                style={{ height: '240px', width: '100%', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.12)', background: '#0a0c10' }}
              />
            </div>
          )}

          {setReqLocationConsent && (
            <label style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', fontSize: '0.82rem', color: '#d1d5db', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={Boolean(reqLocationConsent)}
                onChange={e => setReqLocationConsent(e.target.checked)}
                style={{ accentColor: '#10b981', width: '16px', height: '16px' }}
              />
              <span>Share my requester GPS coordinates with the assigned donor (Hospital destination is always shown)</span>
            </label>
          )}
        </div>

        <button
          type="submit"
          disabled={isSubmittingRequest}
          style={{
            background: isSubmittingRequest ? '#7f1d1d' : '#ff3e3e',
            color: '#fff',
            border: 'none',
            padding: '1rem',
            borderRadius: '8px',
            fontSize: '1rem',
            fontWeight: 'bold',
            cursor: isSubmittingRequest ? 'not-allowed' : 'pointer',
            opacity: isSubmittingRequest ? 0.75 : 1,
            boxShadow: '0 4px 15px rgba(255,62,62,0.3)',
            marginTop: '0.5rem'
          }}
        >
          {isSubmittingRequest ? 'SENDING BLOOD REQUEST...' : 'SEND BLOOD REQUEST'}
        </button>
      </form>
    </div>
  );
}
