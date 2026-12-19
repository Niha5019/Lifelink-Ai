import React from 'react';
import { LifeLinkLogo } from '../common/LifeLinkLogo';

const LEVEL_STYLES = {
  'Gold Savior': {
    icon: '🥇',
    color: '#fbbf24',
    bg: 'rgba(251, 191, 36, 0.14)',
    border: 'rgba(251, 191, 36, 0.45)',
    gradient: 'linear-gradient(90deg, #f59e0b, #fbbf24)'
  },
  'Silver Savior': {
    icon: '🥈',
    color: '#e2e8f0',
    bg: 'rgba(226, 232, 240, 0.12)',
    border: 'rgba(226, 232, 240, 0.4)',
    gradient: 'linear-gradient(90deg, #94a3b8, #e2e8f0)'
  },
  'Bronze Savior': {
    icon: '🥉',
    color: '#f97316',
    bg: 'rgba(249, 115, 22, 0.14)',
    border: 'rgba(249, 115, 22, 0.45)',
    gradient: 'linear-gradient(90deg, #c2410c, #fb923c)'
  }
};

export function downloadAppreciationCertificate(cert) {
  if (!cert || typeof document === 'undefined') return;
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 800;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Dark themed certificate canvas matching LifeLink AI palette
  const bg = ctx.createLinearGradient(0, 0, 1200, 800);
  bg.addColorStop(0, '#0a0c10');
  bg.addColorStop(1, '#121620');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 1200, 800);

  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 6;
  ctx.strokeRect(32, 32, 1136, 736);
  ctx.strokeStyle = 'rgba(0, 210, 255, 0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, 1104, 704);

  ctx.fillStyle = '#00d2ff';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('LIFELINK AI • VERIFIED DONATION APPRECIATION CERTIFICATE', 600, 125);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 46px sans-serif';
  ctx.fillText('Certificate of Appreciation', 600, 195);

  ctx.fillStyle = '#9ca3af';
  ctx.font = '24px sans-serif';
  ctx.fillText('This certificate is proudly awarded to', 600, 275);

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 52px sans-serif';
  ctx.fillText(cert.donorName || 'LifeLink AI Savior', 600, 355);

  ctx.fillStyle = '#e5e7eb';
  ctx.font = '24px sans-serif';
  ctx.fillText(
    `for completing a verified ${cert.donationType || 'Whole Blood'} donation (${cert.bloodGroup || 'O+'})`,
    600,
    430
  );
  ctx.fillText(`at ${cert.hospitalName || 'Authorized Blood Centre'}`, 600, 472);

  const dateText = cert.donationDate ? new Date(cert.donationDate).toLocaleDateString() : new Date().toLocaleDateString();
  ctx.fillStyle = '#00d2ff';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText(`Certificate ID: ${cert.certificateId || 'LLAI-CERT'}`, 350, 620);
  ctx.fillStyle = '#10b981';
  ctx.fillText(`Donation Date: ${dateText}`, 850, 620);

  ctx.fillStyle = '#64748b';
  ctx.font = '18px sans-serif';
  ctx.fillText('LifeLink AI — Real-Time Blood Donation & Savior Rewards Platform', 600, 700);

  const link = document.createElement('a');
  link.download = `${cert.certificateId || 'LifeLinkAI-Certificate'}.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

export function SaviorWalletSection({
  user,
  points,
  rewardLevel,
  levelProgress,
  completedCount,
  livesHelped,
  referralCode,
  badges,
  achievements,
  transactions,
  certificates,
  claimedRewards,
  donationHistory,
  leaderboard,
  rewardConfig,
  rewardCatalog,
  eligibilityInfo,
  isWalletFlipped,
  setIsWalletFlipped,
  onRedeemVoucher,
  onSelectCertificate
}) {
  const currentLevelName = rewardLevel || levelProgress?.currentLevel || (points >= 500 ? 'Gold Savior' : points >= 200 ? 'Silver Savior' : 'Bronze Savior');
  const style = LEVEL_STYLES[currentLevelName] || LEVEL_STYLES['Bronze Savior'];
  const progressPct = levelProgress?.progressPct ?? (points >= 500 ? 100 : points >= 200 ? Math.round(((points - 200) / 300) * 100) : Math.round((points / 200) * 100));
  const nextLevel = levelProgress?.nextLevel ?? (points >= 500 ? null : points >= 200 ? 'Gold Savior' : 'Silver Savior');
  const pointsRemaining = levelProgress?.pointsToNextLevel ?? (points >= 500 ? 0 : points >= 200 ? 500 - points : 200 - points);
  const pointRules = rewardConfig?.pointValues || {
    VERIFIED_DONATION: 100,
    EMERGENCY_REQUEST_HELP: 50,
    VERIFIED_APPOINTMENT: 20,
    REFERRAL_SIGNUP: 10,
    COMPLETE_PROFILE: 5
  };

  const catalogItems = (rewardCatalog && rewardCatalog.length > 0) ? rewardCatalog : [
    { id: 'wellness_checkup', title: 'Free Health Checkup', description: 'Comprehensive clinical blood & wellness diagnostic voucher', pointsCost: 200, icon: '🩺' },
    { id: 'coffee_snack', title: 'Free Coffee Reward', description: 'Complimentary coffee & recovery snack at partner cafes', pointsCost: 80, icon: '☕' },
    { id: 'priority_lab', title: 'Priority Wellness Screening', description: 'Complimentary hemoglobin & iron wellness screening pass', pointsCost: 150, icon: '🧪' }
  ];

  const handleCopyReferral = () => {
    if (!referralCode || typeof navigator === 'undefined') return;
    navigator.clipboard?.writeText(referralCode).then(() => {
      alert(`Referral code ${referralCode} copied! Earn +${pointRules.REFERRAL_SIGNUP} pts when a friend registers as a verified Blood Donor.`);
    }).catch(() => {});
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
      {/* Top Savior Wallet Header & Metrics Strip */}
      <div style={{
        background: 'linear-gradient(135deg, #121620 0%, #1a1f2e 100%)',
        border: `1px solid ${style.border}`,
        borderRadius: '18px',
        padding: '1.75rem'
      }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '1rem', marginBottom: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.85rem' }}>
            <LifeLinkLogo size={46} />
            <div>
              <h2 style={{ margin: 0, color: '#fff', fontSize: '1.45rem' }}>LifeLink AI Savior Wallet</h2>
              <p style={{ margin: '0.2rem 0 0 0', color: '#9ca3af', fontSize: '0.86rem' }}>
                Verified activity points, achievements & appreciation certificates for <strong>{user?.name || 'Member'}</strong>
              </p>
            </div>
          </div>
          <div style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '0.5rem',
            padding: '0.45rem 1rem',
            borderRadius: '999px',
            background: style.bg,
            border: `1px solid ${style.border}`,
            color: style.color,
            fontWeight: 800,
            fontSize: '0.95rem'
          }}>
            <span>{style.icon}</span>
            <span>{currentLevelName}</span>
          </div>
        </div>

        {/* Eligibility / Medical Safety Banner (Never encourage medically ineligible users to donate) */}
        {eligibilityInfo && eligibilityInfo.isEligible === false && (
          <div style={{
            marginBottom: '1.25rem',
            padding: '0.9rem 1.1rem',
            borderRadius: '12px',
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(245, 158, 11, 0.4)',
            color: '#fde68a',
            fontSize: '0.86rem'
          }}>
            <strong>⚕️ Medical & Cooldown Notice:</strong> {eligibilityInfo.statusLabel || 'You are currently not eligible to donate.'} You can still earn points through non-clinical milestones (profile completion & verified donor referrals) while observing your medical rest period.
          </div>
        )}

        {/* 4 Summary Stat Cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '1rem', marginBottom: '1.25rem' }}>
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1rem', border: '1px solid rgba(255,255,255,0.06)' }}>
            <span style={{ fontSize: '0.72rem', color: '#9ca3af', fontWeight: 700, textTransform: 'uppercase' }}>Total Savior Points</span>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#00d2ff', marginTop: '0.2rem' }}>{points}</div>
          </div>
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1rem', border: `1px solid ${style.border}` }}>
            <span style={{ fontSize: '0.72rem', color: '#9ca3af', fontWeight: 700, textTransform: 'uppercase' }}>Current Reward Level</span>
            <div style={{ fontSize: '1.2rem', fontWeight: 800, color: style.color, marginTop: '0.35rem' }}>{style.icon} {currentLevelName}</div>
          </div>
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1rem', border: '1px solid rgba(255,255,255,0.06)' }}>
            <span style={{ fontSize: '0.72rem', color: '#9ca3af', fontWeight: 700, textTransform: 'uppercase' }}>Verified Donations</span>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#ff3e3e', marginTop: '0.2rem' }}>{completedCount}</div>
          </div>
          <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1rem', border: '1px solid rgba(255,255,255,0.06)' }}>
            <span style={{ fontSize: '0.72rem', color: '#9ca3af', fontWeight: 700, textTransform: 'uppercase' }}>Lives Helped</span>
            <div style={{ fontSize: '1.75rem', fontWeight: 800, color: '#10b981', marginTop: '0.2rem' }}>{livesHelped}</div>
          </div>
        </div>

        {/* Animated Progress Bar to Next Reward Level */}
        <div style={{ background: '#0a0c10', borderRadius: '12px', padding: '1rem', border: '1px solid rgba(255,255,255,0.06)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', fontSize: '0.85rem' }}>
            <span style={{ color: '#e2e8f0', fontWeight: 600 }}>
              {nextLevel ? `Progress to ${nextLevel}` : 'Maximum Reward Tier Achieved (Gold Savior)'}
            </span>
            <span style={{ color: style.color, fontWeight: 700 }}>
              {nextLevel ? `${pointsRemaining} pts needed (${progressPct}%)` : '100%'}
            </span>
          </div>
          <div style={{ height: '12px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
            <div style={{
              width: `${progressPct}%`,
              height: '100%',
              background: style.gradient,
              borderRadius: '999px',
              transition: 'width 0.8s cubic-bezier(0.22, 1, 0.36, 1)'
            }} />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.74rem', color: '#9ca3af', marginTop: '0.5rem', flexWrap: 'wrap', gap: '0.5rem' }}>
            <span>🥉 Bronze Savior: 0–199 pts</span>
            <span>🥈 Silver Savior: 200–499 pts</span>
            <span>🥇 Gold Savior: 500+ pts</span>
          </div>
        </div>
      </div>

      {/* Flipping Savior Card + Vouchers, Referral & How Points Work */}
      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '1.75rem', borderRadius: '16px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))', gap: '2rem', alignItems: 'start' }}>
          {/* Flipping Card */}
          <div className={`flip-container ${isWalletFlipped ? 'flipped' : ''}`} onClick={() => setIsWalletFlipped(!isWalletFlipped)} style={{ height: '360px', width: '100%', maxWidth: '320px', margin: '0 auto', cursor: 'pointer' }}>
            <div className="flip-inner">
              <div className="flip-front" style={{ padding: '1.5rem', border: `1px solid ${style.border}` }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#9ca3af' }}>LIFELINK SAVIOR WALLET</span>
                  <span style={{ color: '#ff3e3e', fontWeight: 800 }}>{user?.bloodGroup || 'O+'}</span>
                </div>
                <div style={{ margin: '0.85rem 0', textAlign: 'center' }}>
                  <LifeLinkLogo size={54} />
                  <h3 style={{ fontSize: '1.2rem', margin: '0.5rem 0 0.2rem 0', color: '#fff' }}>{user?.name || 'Savior Member'}</h3>
                  <p style={{ color: style.color, fontSize: '0.85rem', fontWeight: 700, margin: 0 }}>
                    {style.icon} {currentLevelName}
                  </p>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '0.6rem' }}>
                  <div>
                    <span style={{ display: 'block', fontSize: '0.65rem', color: '#9ca3af' }}>SAVIOR POINTS</span>
                    <strong style={{ fontSize: '1.25rem', color: '#00d2ff' }}>{points}</strong>
                  </div>
                  <div>
                    <span style={{ display: 'block', fontSize: '0.65rem', color: '#9ca3af' }}>LIVES HELPED</span>
                    <strong style={{ fontSize: '1.25rem', color: '#10b981' }}>{livesHelped}</strong>
                  </div>
                </div>
                <p style={{ textAlign: 'center', fontSize: '0.72rem', color: '#9ca3af', marginTop: '0.75rem' }}>Tap card to view Digital Donor QR ID</p>
              </div>
              <div className="flip-back">
                <h4 style={{ marginBottom: '0.5rem', color: '#fff', fontSize: '1rem' }}>Digital Donor QR ID</h4>
                <div style={{ background: '#fff', padding: '0.5rem', borderRadius: '8px' }}>
                  <svg width="110" height="110" viewBox="0 0 29 29">
                    <path d="M0 0h7v7H0zm1 1v5h5V1zm22-1h7v7h-7zm1 1v5h5V1zM0 22h7v7H0zm1 1v5h5v-5zm15-18h2v2h-2zm4-4h2v2h-2zm-2 2h2v2h-2zm6 2h2v2h-2zm-6 4h2v2h-2zm4 0h2v2h-2zm2-2h2v2h-2zm2 2h2v2h-2zm-12 8h2v2h-2zm2-2h2v2h-2zm-2 4h2v2h-2zm4-2h2v2h-2zm4-2h2v2h-2zm-2 2h2v2h-2zm6 0h2v2h-2zm-4 4h2v2h-2zm4 0h2v2h-2zm-8 2h2v2h-2zm2-2h2v2h-2zm-2 4h2v2h-2zm4-2h2v2h-2z" fill="#000"/>
                  </svg>
                </div>
                <p style={{ marginTop: '0.75rem', fontSize: '0.75rem', color: '#9ca3af' }}>Scan at authorized blood centers.</p>
                <button className="btn-secondary" style={{ marginTop: '0.5rem', padding: '0.25rem 0.75rem', fontSize: '0.75rem' }}>Flip Card</button>
              </div>
            </div>
          </div>

          {/* Right column: Referral, Configured Earning Rules, and Rewards Catalog */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Referral Banner */}
            <div style={{ background: '#0a0c10', border: '1px solid rgba(0, 210, 255, 0.28)', borderRadius: '12px', padding: '1rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
                <div>
                  <strong style={{ color: '#00d2ff', fontSize: '0.95rem' }}>🤝 Refer a New Registered Donor (+{pointRules.REFERRAL_SIGNUP} pts)</strong>
                  <p style={{ margin: '0.2rem 0 0 0', fontSize: '0.8rem', color: '#9ca3af' }}>
                    Share your code: <strong style={{ color: '#fff' }}>{referralCode || 'Generating...'}</strong>
                  </p>
                </div>
                <button type="button" onClick={handleCopyReferral} className="btn-secondary" style={{ padding: '0.4rem 0.85rem', fontSize: '0.8rem' }}>
                  Copy Code
                </button>
              </div>
            </div>

            {/* Admin-Configured Earning Rules */}
            <div style={{ background: '#0a0c10', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '12px', padding: '1rem' }}>
              <strong style={{ color: '#fff', fontSize: '0.9rem' }}>Verified Point Rules</strong>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: '0.5rem', marginTop: '0.6rem', fontSize: '0.8rem', color: '#cbd5e1' }}>
                <div>🩸 Verified Donation: <strong style={{ color: '#10b981' }}>+{pointRules.VERIFIED_DONATION} pts</strong></div>
                <div>🚨 Emergency Request: <strong style={{ color: '#ff3e3e' }}>+{pointRules.EMERGENCY_REQUEST_HELP} pts</strong></div>
                <div>📅 Verified Appointment: <strong style={{ color: '#00d2ff' }}>+{pointRules.VERIFIED_APPOINTMENT} pts</strong></div>
                <div>🤝 Donor Referral: <strong style={{ color: '#fbbf24' }}>+{pointRules.REFERRAL_SIGNUP} pts</strong></div>
                <div>🪪 Complete Profile: <strong style={{ color: '#a78bfa' }}>+{pointRules.COMPLETE_PROFILE} pts</strong></div>
              </div>
            </div>

            {/* Redeemable Vouchers */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem' }}>
              {catalogItems.map((item) => (
                <div key={item.id} style={{ padding: '0.95rem', border: '1px solid rgba(255,255,255,0.06)', borderRadius: '10px', background: '#0a0c10', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: '0.5rem' }}>
                  <div>
                    <strong style={{ color: '#fff', fontSize: '0.9rem' }}>{item.icon} {item.title}</strong>
                    <p style={{ fontSize: '0.76rem', color: '#9ca3af', margin: '0.25rem 0 0 0' }}>{item.description}</p>
                  </div>
                  <button
                    className="btn-primary"
                    disabled={points < item.pointsCost}
                    onClick={() => onRedeemVoucher(item.title, item.pointsCost)}
                    style={{ fontSize: '0.78rem', padding: '0.35rem 0.75rem', opacity: points < item.pointsCost ? 0.55 : 1 }}
                  >
                    Redeem {item.pointsCost} pts
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Points Transaction History & Leaderboard */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1.5rem' }}>
        <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '1.5rem', borderRadius: '16px' }}>
          <h3 style={{ fontSize: '1.15rem', color: '#fff', marginTop: 0 }}>📊 Recent Points Transaction History ({transactions.length})</h3>
          {transactions.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: '0.88rem' }}>No verified point transactions recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem', maxHeight: '300px', overflowY: 'auto' }}>
              {transactions.map((tx) => (
                <div key={tx._id || `${tx.activityType}-${tx.referenceKey}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: '#0a0c10', borderRadius: '10px', padding: '0.75rem 0.9rem', border: '1px solid rgba(255,255,255,0.05)' }}>
                  <div>
                    <strong style={{ color: '#fff', fontSize: '0.88rem', display: 'block' }}>{tx.title}</strong>
                    <span style={{ color: '#9ca3af', fontSize: '0.75rem' }}>{new Date(tx.createdAt).toLocaleString()}</span>
                  </div>
                  <strong style={{ color: tx.points >= 0 ? '#10b981' : '#f87171', fontSize: '0.95rem', whiteSpace: 'nowrap' }}>
                    {tx.points >= 0 ? `+${tx.points}` : tx.points} pts
                  </strong>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '1.5rem', borderRadius: '16px' }}>
          <h3 style={{ fontSize: '1.15rem', color: '#fff', marginTop: 0 }}>🏅 Top Saviors Leaderboard</h3>
          {leaderboard.length === 0 ? (
            <p style={{ color: '#9ca3af', fontSize: '0.88rem' }}>Leaderboard populates as verified donors earn Savior Points.</p>
          ) : (
            leaderboard.map((ld, i) => (
              <div key={ld._id || i} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.55rem 0', borderBottom: '1px solid rgba(255,255,255,0.05)', fontSize: '0.88rem' }}>
                <span>{i + 1}. <strong>{ld.name}</strong> ({ld.bloodGroup || 'Donor'}) • <span style={{ color: '#9ca3af', fontSize: '0.78rem' }}>{ld.rewardLevel || 'Bronze Savior'}</span></span>
                <span style={{ color: '#00d2ff', fontWeight: 700 }}>{ld.rewardsPoints} pts</span>
              </div>
            ))
          )}
          {claimedRewards.length > 0 && (
            <div style={{ marginTop: '1rem', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '0.75rem' }}>
              <strong style={{ color: '#fff', fontSize: '0.9rem' }}>Claimed Vouchers ({claimedRewards.length})</strong>
              {claimedRewards.slice(0, 4).map((rw) => (
                <div key={rw._id} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', color: '#cbd5e1', marginTop: '0.35rem' }}>
                  <span>{rw.title}</span>
                  <strong style={{ color: '#fbbf24' }}>{rw.code}</strong>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Digital Achievement Badges */}
      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '1.75rem', borderRadius: '16px' }}>
        <h3 style={{ fontSize: '1.25rem', color: '#fff', margin: '0 0 1rem 0' }}>🏆 Digital Achievement Badges</h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: '1rem' }}>
          {[
            { id: 'tier_bronze', title: 'Bronze Savior', description: 'Reach 0–199 Savior Points', icon: '🥉', unlocked: true, progress: 1, target: 1 },
            { id: 'tier_silver', title: 'Silver Savior', description: 'Earn 200+ Savior Points', icon: '🥈', unlocked: points >= 200 || badges.includes('Silver Savior'), progress: Math.min(points, 200), target: 200 },
            { id: 'tier_gold', title: 'Gold Savior', description: 'Earn 500+ Savior Points', icon: '🥇', unlocked: points >= 500 || badges.includes('Gold Savior'), progress: Math.min(points, 500), target: 500 },
            ...(achievements || [])
          ].map((ach) => (
            <div key={ach.id} style={{
              background: '#0a0c10',
              border: ach.unlocked ? '1px solid rgba(16, 185, 129, 0.4)' : '1px solid rgba(255,255,255,0.06)',
              borderRadius: '12px',
              padding: '1rem',
              opacity: ach.unlocked ? 1 : 0.7
            }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '1.5rem' }}>{ach.icon}</span>
                <span style={{ fontSize: '0.72rem', fontWeight: 'bold', color: ach.unlocked ? '#10b981' : '#9ca3af' }}>
                  {ach.unlocked ? 'UNLOCKED' : `${ach.progress}/${ach.target}`}
                </span>
              </div>
              <h4 style={{ margin: '0.5rem 0 0.2rem 0', color: '#fff', fontSize: '0.96rem' }}>{ach.title}</h4>
              <p style={{ margin: 0, fontSize: '0.76rem', color: '#9ca3af' }}>{ach.description}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Digital Appreciation Certificates & Donation History */}
      <div style={{ background: '#121620', border: '1px solid rgba(255,255,255,0.05)', padding: '1.75rem', borderRadius: '16px' }}>
        <h3 style={{ fontSize: '1.25rem', color: '#fff', margin: '0 0 1rem 0' }}>📜 Digital Appreciation Certificates ({certificates.length})</h3>
        {certificates.length === 0 ? (
          <p style={{ color: '#9ca3af', fontSize: '0.88rem' }}>Appreciation certificates appear automatically after a verified blood donation.</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(270px, 1fr))', gap: '1rem' }}>
            {certificates.map((cert) => (
              <div key={cert.id} style={{ background: '#0a0c10', border: '1px solid rgba(0, 210, 255, 0.3)', borderRadius: '12px', padding: '1.15rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ color: '#00d2ff', fontWeight: 'bold', fontSize: '0.78rem' }}>{cert.certificateId}</span>
                  <span style={{ background: '#b91c1c', color: '#fff', padding: '0.15rem 0.5rem', borderRadius: '4px', fontSize: '0.74rem', fontWeight: 'bold' }}>{cert.bloodGroup}</span>
                </div>
                <strong style={{ color: '#fff', fontSize: '1rem' }}>{cert.donorName || user?.name}</strong>
                <span style={{ color: '#cbd5e1', fontSize: '0.82rem' }}>{cert.hospitalName}</span>
                <span style={{ color: '#9ca3af', fontSize: '0.78rem' }}>{cert.donationType} • {new Date(cert.donationDate).toLocaleDateString()}</span>
                <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.4rem' }}>
                  <button onClick={() => onSelectCertificate(cert)} style={{ flex: 1, background: '#2563eb', color: '#fff', border: 'none', padding: '0.48rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}>
                    View Certificate
                  </button>
                  <button onClick={() => downloadAppreciationCertificate(cert)} style={{ flex: 1, background: '#10b981', color: '#042f2e', border: 'none', padding: '0.48rem', borderRadius: '6px', fontSize: '0.78rem', fontWeight: 'bold', cursor: 'pointer' }}>
                    Download PNG
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <h4 style={{ fontSize: '1.1rem', color: '#fff', margin: '1.5rem 0 0.75rem 0' }}>Donation History ({donationHistory.length})</h4>
        {donationHistory.length === 0 ? (
          <p style={{ color: '#9ca3af', fontSize: '0.88rem', margin: 0 }}>No donations recorded yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Date</th>
                <th>Hospital</th>
                <th>Blood Group</th>
                <th>Type</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {donationHistory.map((don) => (
                <tr key={don._id}>
                  <td>{new Date(don.donationDate).toLocaleDateString()}</td>
                  <td>{don.hospitalName || don.hospital?.name || 'Authorized Center'}</td>
                  <td><span style={{ color: '#ff3e3e', fontWeight: 700 }}>{don.bloodGroup}</span></td>
                  <td>{don.donationType || 'Whole Blood'}</td>
                  <td>{don.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
