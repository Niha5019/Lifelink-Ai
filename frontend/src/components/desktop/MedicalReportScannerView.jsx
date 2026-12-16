import React, { useState } from 'react';

function classifyBadgeStyle(classification = '') {
  const normalized = String(classification).toLowerCase();
  if (normalized.includes('critical')) {
    return { bg: 'rgba(239, 68, 68, 0.2)', border: '#ef4444', color: '#fca5a5' };
  }
  if (normalized.includes('high')) {
    return { bg: 'rgba(249, 115, 22, 0.18)', border: '#f97316', color: '#fdba74' };
  }
  if (normalized.includes('low')) {
    return { bg: 'rgba(59, 130, 246, 0.18)', border: '#3b82f6', color: '#93c5fd' };
  }
  return { bg: 'rgba(16, 185, 129, 0.18)', border: '#10b981', color: '#6ee7b7' };
}

function concernColor(concern = '') {
  const lower = String(concern).toLowerCase();
  if (lower.includes('high')) return '#f87171';
  if (lower.includes('moderate')) return '#fbbf24';
  return '#34d399';
}

export function MedicalReportScannerView({ apiBase, token, onUnauthorized, savedResult, onResultSaved }) {
  const [selectedFile, setSelectedFile] = useState(null);
  const [fileBase64, setFileBase64] = useState('');
  const [mimeType, setMimeType] = useState('');
  const [reportText, setReportText] = useState('');
  const [age, setAge] = useState('');
  const [sex, setSex] = useState('');
  const [fastingStatus, setFastingStatus] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [result, setResult] = useState(savedResult || null);

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    setErrorMsg('');
    if (!file) return;

    if (file.size > 10 * 1024 * 1024) {
      setErrorMsg('Selected report exceeds 10 MB limit. Please upload a smaller PDF, JPG, JPEG, or PNG.');
      return;
    }

    const lowerName = file.name.toLowerCase();
    let detectedMime = (file.type || '').toLowerCase();
    if (detectedMime === 'image/jpg') detectedMime = 'image/jpeg';
    if (!detectedMime) {
      if (lowerName.endsWith('.pdf')) detectedMime = 'application/pdf';
      else if (lowerName.endsWith('.png')) detectedMime = 'image/png';
      else if (/\.(jpe?g)$/i.test(lowerName)) detectedMime = 'image/jpeg';
    }

    const reader = new FileReader();
    if (detectedMime === 'text/plain' || lowerName.endsWith('.txt')) {
      reader.onload = () => {
        setSelectedFile(file);
        setFileBase64('');
        setMimeType('');
        if (typeof reader.result === 'string') setReportText(reader.result);
      };
      reader.readAsText(file);
      return;
    }

    if (!['application/pdf', 'image/jpeg', 'image/png'].includes(detectedMime)) {
      setErrorMsg('Unsupported file format. Please upload a PDF, JPG, JPEG, or PNG report, or paste text below.');
      return;
    }

    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      const cleanB64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
      setSelectedFile(file);
      setFileBase64(cleanB64);
      setMimeType(detectedMime);
    };
    reader.readAsDataURL(file);
  };

  const clearFile = () => {
    setSelectedFile(null);
    setFileBase64('');
    setMimeType('');
    setErrorMsg('');
  };

  const handleAnalyze = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    if (!fileBase64 && !reportText.trim()) {
      setErrorMsg('Please upload a medical report (PDF, JPG, JPEG, PNG) or enter lab values manually.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/ai/analyze-report`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          reportText: reportText.trim(),
          fileBase64: fileBase64 || undefined,
          mimeType: mimeType || undefined,
          fileName: selectedFile?.name || undefined,
          age: age.trim() || undefined,
          sex: sex || undefined,
          fastingStatus: fastingStatus || undefined,
          notes: notes.trim() || undefined
        })
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.analysis) {
        setResult(data.analysis);
        onResultSaved?.(data.analysis);
      } else {
        setErrorMsg(data.message || 'Unable to analyze this medical report. Please try again.');
      }
    } catch {
      setErrorMsg('Unable to reach backend AI analyzer. Please verify server connection.');
    } finally {
      setLoading(false);
    }
  };

  const params = Array.isArray(result?.parameters) ? result.parameters : [];
  const warnings = Array.isArray(result?.emergencyWarningSigns) ? result.emergencyWarningSigns : [];
  const missingInfo = Array.isArray(result?.missingInformation) ? result.missingInformation : [];
  const precautions = Array.isArray(result?.precautionsAndLifestyle)
    ? result.precautionsAndLifestyle
    : Array.isArray(result?.lifestyleSuggestions)
      ? result.lifestyleSuggestions
      : [];
  const nextSteps = Array.isArray(result?.nextSteps) ? result.nextSteps : [];
  const observations = Array.isArray(result?.observations) ? result.observations : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem', maxWidth: '1040px', margin: '0 auto' }}>
      <div className="ll-panel">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <span style={{ fontSize: '2rem' }}>🩺</span>
            <div>
              <h2 style={{ margin: 0, fontSize: '1.55rem', color: '#fff' }}>AI Medical Report Scanner &amp; Explainer</h2>
              <p style={{ margin: '0.25rem 0 0 0', fontSize: '0.9rem', color: '#9ca3af' }}>
                Upload a PDF, JPG, JPEG, or PNG lab report — or enter values manually — for plain-English educational explanations.
              </p>
            </div>
          </div>
          <span style={{ background: 'rgba(139, 92, 246, 0.16)', color: '#c4b5fd', border: '1px solid rgba(139, 92, 246, 0.35)', padding: '0.35rem 0.75rem', borderRadius: '999px', fontSize: '0.78rem', fontWeight: 700 }}>
            🔒 In-Memory Privacy Protected
          </span>
        </div>

        <div className="ll-alert ll-alert-info" style={{ marginBottom: '1.25rem' }}>
          ℹ️ Educational assistance only — not a medical diagnosis or prescription. Uploaded files are processed in memory and never saved to disk or MongoDB.
        </div>

        <form onSubmit={handleAnalyze} style={{ display: 'flex', flexDirection: 'column', gap: '1.1rem' }}>
          <input
            type="file"
            id="desktop-report-file-input"
            style={{ display: 'none' }}
            accept=".pdf,.jpg,.jpeg,.png,.txt,application/pdf,image/jpeg,image/png"
            onChange={handleFileChange}
          />

          {!selectedFile ? (
            <div
              onClick={() => document.getElementById('desktop-report-file-input')?.click()}
              style={{
                border: '2px dashed rgba(139, 92, 246, 0.45)',
                background: 'rgba(139, 92, 246, 0.06)',
                borderRadius: '14px',
                padding: '2rem 1.5rem',
                textAlign: 'center',
                cursor: 'pointer'
              }}
            >
              <div style={{ fontSize: '2.2rem', marginBottom: '0.5rem' }}>📁</div>
              <h4 style={{ margin: '0 0 0.35rem 0', color: '#fff' }}>Click to Upload Medical Report (PDF / JPG / JPEG / PNG)</h4>
              <p style={{ margin: 0, color: '#9ca3af', fontSize: '0.84rem' }}>Max size 10 MB • Blood CBC, Lipid, Liver, Kidney, Thyroid, HbA1c &amp; general labs</p>
            </div>
          ) : (
            <div style={{ background: '#0a0c10', border: '1px solid rgba(16, 185, 129, 0.45)', borderRadius: '12px', padding: '1rem 1.2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
              <div>
                <strong style={{ color: '#fff', display: 'block' }}>📄 {selectedFile.name}</strong>
                <span style={{ color: '#10b981', fontSize: '0.82rem' }}>
                  {(selectedFile.size / 1024).toFixed(1)} KB • Ready for AI extraction ({mimeType || 'text'})
                </span>
              </div>
              <button type="button" className="btn-secondary" onClick={clearFile} style={{ color: '#fca5a5', borderColor: 'rgba(239,68,68,0.4)' }}>
                Remove File
              </button>
            </div>
          )}

          {/* Optional Patient Context */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.9rem' }}>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Age (optional)</label>
              <input type="number" min="1" max="125" value={age} onChange={(e) => setAge(e.target.value)} placeholder="e.g. 28" />
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Sex (optional)</label>
              <select value={sex} onChange={(e) => setSex(e.target.value)}>
                <option value="">Not specified</option>
                <option value="Female">Female</option>
                <option value="Male">Male</option>
                <option value="Other">Other</option>
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Fasting Status (optional)</label>
              <select value={fastingStatus} onChange={(e) => setFastingStatus(e.target.value)}>
                <option value="">Not specified</option>
                <option value="Fasting">Fasting (8-12 hrs)</option>
                <option value="Non-Fasting">Non-Fasting / Random</option>
              </select>
            </div>
            <div className="form-group" style={{ marginBottom: 0 }}>
              <label>Clinical Context / Symptoms (optional)</label>
              <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. routine checkup, fatigue" />
            </div>
          </div>

          <div className="form-group" style={{ marginBottom: 0 }}>
            <label>Manual Lab Text / Values (optional if file is uploaded)</label>
            <textarea
              rows={4}
              value={reportText}
              onChange={(e) => setReportText(e.target.value)}
              placeholder="Paste or type parameters, e.g. Hemoglobin: 12.1 g/dL, Platelets: 240,000 /mcL, Fasting Glucose: 108 mg/dL"
            />
          </div>

          {errorMsg && <div className="ll-alert ll-alert-error">⚠️ {errorMsg}</div>}

          <button type="submit" className="btn-primary" disabled={loading} style={{ padding: '0.85rem 1.4rem', fontSize: '1rem' }}>
            {loading ? '⏳ Extracting & Analyzing Report with AI...' : '⚡ Analyze Medical Report'}
          </button>
        </form>
      </div>

      {/* Structured AI Explanation */}
      {result && (
        <div className="ll-panel" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {warnings.length > 0 && (
            <div style={{ background: 'rgba(239, 68, 68, 0.16)', border: '1px solid #ef4444', borderRadius: '12px', padding: '1rem 1.2rem' }}>
              <strong style={{ color: '#fca5a5', display: 'block', marginBottom: '0.4rem' }}>
                🚨 Urgent / Emergency Warning Signs Detected
              </strong>
              <ul style={{ margin: 0, paddingLeft: '1.2rem', color: '#fecaca', fontSize: '0.9rem' }}>
                {warnings.map((w, i) => (
                  <li key={i}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '1rem' }}>
            <div>
              <span style={{ fontSize: '0.78rem', color: '#9ca3af', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Overall Report Summary
              </span>
              <h3 style={{ margin: '0.25rem 0', fontSize: '1.35rem', color: '#fff' }}>
                {result.overallSummary || result.reportSummary || result.status || 'Report Evaluation Complete'}
              </h3>
              {result.summary && <p style={{ margin: '0.35rem 0 0 0', color: '#d1d5db', fontSize: '0.92rem' }}>{result.summary}</p>}
            </div>
            {result.donationEligibility && (
              <span style={{ background: 'rgba(0, 210, 255, 0.14)', border: '1px solid rgba(0, 210, 255, 0.35)', color: '#00d2ff', padding: '0.4rem 0.85rem', borderRadius: '8px', fontWeight: 700, fontSize: '0.85rem' }}>
                {result.donationEligibility}
              </span>
            )}
          </div>

          {params.length > 0 && (
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Parameter</th>
                    <th>Measured Value</th>
                    <th>Reference Range</th>
                    <th>Classification</th>
                    <th>Concern Level</th>
                    <th>Simple Explanation</th>
                  </tr>
                </thead>
                <tbody>
                  {params.map((p, idx) => {
                    const cls = classifyBadgeStyle(p.classification || p.status);
                    return (
                      <tr key={idx}>
                        <td><strong style={{ color: '#fff' }}>{p.name || p.parameter}</strong></td>
                        <td style={{ color: '#00d2ff', fontWeight: 700 }}>
                          {p.value} {p.unit || ''}
                        </td>
                        <td style={{ color: '#9ca3af', fontSize: '0.85rem' }}>{p.referenceRange || 'Not printed'}</td>
                        <td>
                          <span style={{ background: cls.bg, border: `1px solid ${cls.border}`, color: cls.color, padding: '0.2rem 0.55rem', borderRadius: '6px', fontSize: '0.75rem', fontWeight: 700, whiteSpace: 'nowrap' }}>
                            {p.classification || p.status || 'Normal'}
                          </span>
                        </td>
                        <td style={{ color: concernColor(p.concernLevel), fontWeight: 700, fontSize: '0.84rem' }}>
                          {p.concernLevel || 'Low concern'}
                        </td>
                        <td style={{ fontSize: '0.85rem', color: '#d1d5db', minWidth: '240px' }}>
                          {p.explanation || p.simpleExplanation || '—'}
                          {Array.isArray(p.possibleReasons) && p.possibleReasons.length > 0 && (
                            <span style={{ display: 'block', color: '#9ca3af', fontSize: '0.78rem', marginTop: '0.25rem' }}>
                              Possible reasons: {p.possibleReasons.join(', ')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
            {precautions.length > 0 && (
              <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '1rem', border: '1px solid rgba(16, 185, 129, 0.25)' }}>
                <strong style={{ color: '#10b981', display: 'block', marginBottom: '0.5rem' }}>🥗 Precautions, Diet &amp; Lifestyle</strong>
                <ul style={{ margin: 0, paddingLeft: '1.1rem', color: '#d1d5db', fontSize: '0.88rem', lineHeight: 1.5 }}>
                  {precautions.map((item, i) => <li key={i}>{item}</li>)}
                </ul>
              </div>
            )}

            {(nextSteps.length > 0 || result.whenToConsultDoctor) && (
              <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '1rem', border: '1px solid rgba(0, 210, 255, 0.25)' }}>
                <strong style={{ color: '#00d2ff', display: 'block', marginBottom: '0.5rem' }}>🧭 Recommended Next Steps &amp; Follow-up</strong>
                {nextSteps.length > 0 && (
                  <ul style={{ margin: 0, paddingLeft: '1.1rem', color: '#d1d5db', fontSize: '0.88rem', lineHeight: 1.5 }}>
                    {nextSteps.map((item, i) => <li key={i}>{item}</li>)}
                  </ul>
                )}
                {result.whenToConsultDoctor && (
                  <p style={{ margin: '0.55rem 0 0 0', color: '#fde68a', fontSize: '0.85rem' }}>
                    <strong>When to consult a doctor:</strong> {result.whenToConsultDoctor}
                  </p>
                )}
              </div>
            )}
          </div>

          {missingInfo.length > 0 && (
            <div style={{ background: 'rgba(234, 179, 8, 0.1)', border: '1px solid rgba(234, 179, 8, 0.35)', borderRadius: '10px', padding: '0.85rem 1rem', fontSize: '0.85rem', color: '#fde68a' }}>
              <strong>Helpful Missing Context:</strong> {missingInfo.join(' • ')}
            </div>
          )}

          {observations.length > 0 && params.length === 0 && (
            <div style={{ background: '#0a0c10', borderRadius: '10px', padding: '1rem', fontSize: '0.88rem', color: '#d1d5db' }}>
              <strong>Clinical Observations:</strong>
              <ul style={{ margin: '0.4rem 0 0 1.1rem', padding: 0 }}>
                {observations.map((obs, idx) => <li key={idx}>{obs}</li>)}
              </ul>
            </div>
          )}

          {result.disclaimer && (
            <p style={{ margin: 0, fontSize: '0.8rem', color: '#9ca3af', fontStyle: 'italic' }}>
              {result.disclaimer}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
