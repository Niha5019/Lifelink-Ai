const nodemailer = require('nodemailer');
const { safeLog } = require('../middleware/security');

function isPlaceholderValue(val) {
  return !val || /^(MY_SENDER_GMAIL|MY_GMAIL_APP_PASSWORD|your[-_]|replace[-_]|example@)/i.test(val);
}

function getEmailProviderConfig() {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  const sendgridKey = (process.env.SENDGRID_API_KEY || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT) || 587;
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const rawPass = (process.env.SMTP_PASS || '').trim();
  const smtpPass = smtpHost.toLowerCase().includes('gmail')
    ? rawPass.replace(/\s+/g, '')
    : rawPass;
  const fromAddress = (process.env.SMTP_FROM || process.env.EMAIL_FROM || smtpUser || '').trim();

  if (!isPlaceholderValue(resendKey) && !isPlaceholderValue(fromAddress)) {
    return {
      configured: true,
      provider: 'resend',
      fromAddress,
      resendKey
    };
  }

  if (!isPlaceholderValue(brevoKey) && !isPlaceholderValue(fromAddress)) {
    return {
      configured: true,
      provider: 'brevo',
      fromAddress,
      brevoKey
    };
  }

  if (!isPlaceholderValue(sendgridKey) && !isPlaceholderValue(fromAddress)) {
    return {
      configured: true,
      provider: 'sendgrid',
      fromAddress,
      sendgridKey
    };
  }

  if (!isPlaceholderValue(smtpHost) && !isPlaceholderValue(smtpUser) && !isPlaceholderValue(smtpPass) && !isPlaceholderValue(fromAddress)) {
    const smtpSecure = process.env.SMTP_SECURE === 'true' || smtpPort === 465;
    return {
      configured: true,
      provider: 'smtp',
      fromAddress,
      smtpHost,
      smtpPort,
      smtpSecure,
      smtpUser,
      smtpPass
    };
  }

  return {
    configured: false,
    provider: 'none'
  };
}

function isEmailDeliveryConfigured() {
  return getEmailProviderConfig().configured;
}

function escapeHtmlText(str) {
  return String(str || '').replace(/[<>&"]/g, '');
}

function buildResetEmailContent({ name, resetUrl, expiresMinutes }) {
  const displayName = escapeHtmlText((name || 'User').trim());
  const subject = 'LifeLink AI – Reset Your Password';
  const text = [
    `Hello ${displayName},`,
    '',
    'We received a request to reset the password for your LifeLink AI account.',
    '',
    'Click the Reset Password link below to choose a new password:',
    resetUrl,
    '',
    `This single-use link expires in ${expiresMinutes} minutes.`,
    '',
    'If you did not request this password reset, you can safely ignore this email.',
    '',
    'Regards,',
    'LifeLink AI Team.'
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; background: #0A0C10; color: #F8FAFC; padding: 28px; border-radius: 14px; border: 1px solid #1E293B;">
      <div style="margin-bottom: 18px; border-bottom: 1px solid #1E293B; padding-bottom: 12px;">
        <h2 style="color: #FF3E3E; margin: 0; font-size: 20px;">LifeLink AI – Reset Your Password</h2>
      </div>
      <p style="font-size: 14px; color: #E2E8F0;">Hello ${displayName},</p>
      <p style="font-size: 14px; color: #E2E8F0; line-height: 1.55;">We received a request to reset the password for your LifeLink AI account. Click the Reset Password button below to set a new password.</p>
      <p style="margin: 24px 0;">
        <a href="${resetUrl}" style="display: inline-block; background: #FF3E3E; color: #FFFFFF; text-decoration: none; font-weight: bold; padding: 13px 24px; border-radius: 8px; font-size: 14px;">Reset Password</a>
      </p>
      <p style="font-size: 13px; color: #FCA5A5;">This single-use link expires in ${expiresMinutes} minutes.</p>
      <p style="font-size: 13px; color: #94A3B8; line-height: 1.5;">Or open this link in your browser:<br><a href="${resetUrl}" style="color: #38BDF8; word-break: break-all;">${resetUrl}</a></p>
      <p style="font-size: 13px; color: #94A3B8;">If you did not request this password reset, you can safely ignore this email.</p>
      <p style="font-size: 13px; color: #E2E8F0; margin-top: 22px; margin-bottom: 0;">Regards,<br><strong>LifeLink AI Team.</strong></p>
    </div>
  `.trim();

  return { subject, text, html };
}

function buildDonationOtpEmailContent({ donorName, patientName, bloodGroup, hospitalName, otp, expiresMinutes }) {
  const safeDonor = escapeHtmlText((donorName || 'Donor').trim());
  const safePatient = escapeHtmlText((patientName || 'Patient').trim());
  const safeGroup = escapeHtmlText((bloodGroup || '').trim());
  const safeHospital = escapeHtmlText((hospitalName || 'Donation Location').trim());
  const safeOtp = escapeHtmlText(otp);
  const subject = 'LifeLink AI – Blood Donation Confirmation OTP';
  const text = [
    `Hello ${safeDonor},`,
    '',
    `The patient (${safePatient}) has initiated donation confirmation for blood request (${safeGroup}) at ${safeHospital}.`,
    '',
    `Your single-use Confirmation OTP is: ${safeOtp}`,
    '',
    `This OTP is valid for ${expiresMinutes} minutes and allows up to 3 verification attempts.`,
    'Please share this OTP with the patient ONLY after your blood donation has been completed.',
    '',
    'Note: This confirmation records patient-reported receipt in LifeLink AI and is not independent medical verification.',
    '',
    'Thank you for saving a life,',
    'LifeLink AI Team.'
  ].join('\n');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; background: #0A0C10; color: #F8FAFC; padding: 28px; border-radius: 14px; border: 1px solid #1E293B;">
      <div style="margin-bottom: 18px; border-bottom: 1px solid #1E293B; padding-bottom: 12px;">
        <h2 style="color: #10B981; margin: 0; font-size: 20px;">LifeLink AI – Donation Confirmation OTP</h2>
      </div>
      <p style="font-size: 14px; color: #E2E8F0;">Hello ${safeDonor},</p>
      <p style="font-size: 14px; color: #E2E8F0; line-height: 1.55;">
        <strong>${safePatient}</strong> has initiated confirmation for your blood donation (<strong>${safeGroup}</strong>) at <strong>${safeHospital}</strong>.
      </p>
      <div style="margin: 22px 0; padding: 18px; background: #121620; border: 1px solid #10B981; border-radius: 10px; text-align: center;">
        <div style="font-size: 12px; color: #94A3B8; text-transform: uppercase; letter-spacing: 1px; margin-bottom: 6px;">Confirmation OTP</div>
        <div style="font-size: 32px; font-weight: bold; letter-spacing: 8px; color: #10B981;">${safeOtp}</div>
      </div>
      <p style="font-size: 13px; color: #FCA5A5;">This single-use OTP expires in ${expiresMinutes} minutes (maximum 3 attempts).</p>
      <p style="font-size: 13px; color: #CBD5E1; line-height: 1.5;">Share this OTP with the patient only after your donation is completed so they can mark the donation as <strong>Patient Confirmed</strong>.</p>
      <p style="font-size: 12px; color: #94A3B8;">If you have not donated or do not recognize this request, do not share this code.</p>
      <p style="font-size: 13px; color: #E2E8F0; margin-top: 22px; margin-bottom: 0;">Regards,<br><strong>LifeLink AI Team.</strong></p>
    </div>
  `.trim();

  return { subject, text, html };
}

async function postEmailApi(url, headers, payload, providerName, errorMsg) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const body = await response.text();
    safeLog('error', `${providerName} email delivery failed`, { status: response.status, detail: body.slice(0, 200) });
    throw new Error(errorMsg);
  }
  return { provider: providerName };
}

async function deliverEmail({ to, recipientName, subject, text, html, errorMsg = 'Failed to deliver email via configured provider.' }) {
  const cfg = getEmailProviderConfig();
  if (!cfg.configured) {
    const err = new Error('Email delivery is not configured on the backend server.');
    err.code = 'EMAIL_NOT_CONFIGURED';
    throw err;
  }

  if (cfg.provider === 'resend') {
    return postEmailApi(
      'https://api.resend.com/emails',
      { Authorization: `Bearer ${cfg.resendKey}` },
      { from: cfg.fromAddress, to: [to], subject, text, html },
      'resend',
      errorMsg
    );
  }

  if (cfg.provider === 'brevo') {
    const match = cfg.fromAddress.match(/^(.*)<([^>]+)>$/);
    const sender = match
      ? { name: match[1].trim() || 'LifeLink AI', email: match[2].trim() }
      : { name: 'LifeLink AI', email: cfg.fromAddress };
    return postEmailApi(
      'https://api.brevo.com/v3/smtp/email',
      { 'api-key': cfg.brevoKey },
      {
        sender,
        to: [{ email: to, name: (recipientName || 'LifeLink AI User').trim() }],
        subject,
        textContent: text,
        htmlContent: html
      },
      'brevo',
      errorMsg
    );
  }

  if (cfg.provider === 'sendgrid') {
    const match = cfg.fromAddress.match(/^(.*)<([^>]+)>$/);
    const from = match
      ? { name: match[1].trim() || 'LifeLink AI', email: match[2].trim() }
      : { name: 'LifeLink AI', email: cfg.fromAddress };
    return postEmailApi(
      'https://api.sendgrid.com/v3/mail/send',
      { Authorization: `Bearer ${cfg.sendgridKey}` },
      {
        personalizations: [{ to: [{ email: to }] }],
        from,
        subject,
        content: [
          { type: 'text/plain', value: text },
          { type: 'text/html', value: html }
        ]
      },
      'sendgrid',
      errorMsg
    );
  }

  const transporter = createSmtpTransporter(cfg);

  await transporter.sendMail({
    from: cfg.fromAddress,
    to,
    subject,
    text,
    html
  });

  return { provider: 'smtp' };
}

async function sendPasswordResetEmail({ to, name, resetUrl, expiresMinutes }) {
  const { subject, text, html } = buildResetEmailContent({ name, resetUrl, expiresMinutes });
  return deliverEmail({
    to,
    recipientName: name,
    subject,
    text,
    html,
    errorMsg: 'Failed to deliver password reset email via configured provider.'
  });
}

async function sendDonationConfirmationOtpEmail({ to, donorName, patientName, bloodGroup, hospitalName, otp, expiresMinutes = 5 }) {
  const { subject, text, html } = buildDonationOtpEmailContent({
    donorName,
    patientName,
    bloodGroup,
    hospitalName,
    otp,
    expiresMinutes
  });
  return deliverEmail({
    to,
    recipientName: donorName,
    subject,
    text,
    html,
    errorMsg: 'Failed to deliver confirmation OTP email via configured provider.'
  });
}

function createSmtpTransporter(cfg) {
  const isGmail = cfg.smtpHost.toLowerCase().includes('gmail');
  return nodemailer.createTransport({
    host: cfg.smtpHost,
    port: cfg.smtpPort,
    secure: cfg.smtpSecure,
    requireTLS: !cfg.smtpSecure && isGmail,
    auth: {
      user: cfg.smtpUser,
      pass: cfg.smtpPass
    },
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
    ...(process.env.SMTP_ALLOW_SELF_SIGNED === 'true' ? { tls: { rejectUnauthorized: false } } : {})
  });
}

async function verifyEmailProviderConnection() {
  const cfg = getEmailProviderConfig();
  if (!cfg.configured) {
    const missing = [
      'SMTP_USER + SMTP_PASS (Gmail App Password, with SMTP_HOST=smtp.gmail.com)',
      'OR BREVO_API_KEY + EMAIL_FROM',
      'OR SENDGRID_API_KEY + EMAIL_FROM',
      'OR RESEND_API_KEY + EMAIL_FROM'
    ];
    safeLog('warn', 'Password reset email delivery NOT configured in backend/.env', {
      requiredOptions: missing
    });
    return { configured: false, verified: false, provider: 'none', reason: 'MISSING_CREDENTIALS' };
  }

  if (cfg.provider === 'smtp') {
    try {
      const transporter = createSmtpTransporter(cfg);
      await transporter.verify();
      safeLog('info', 'Password reset SMTP transport verified and ready', {
        host: cfg.smtpHost,
        port: cfg.smtpPort
      });
      return { configured: true, verified: true, provider: 'smtp' };
    } catch (err) {
      safeLog('error', 'Password reset SMTP transport verification failed', {
        host: cfg.smtpHost,
        port: cfg.smtpPort,
        message: err.message
      });
      return { configured: true, verified: false, provider: 'smtp', error: err.message };
    }
  }

  safeLog('info', 'Password reset API email provider configured', { provider: cfg.provider });
  return { configured: true, verified: true, provider: cfg.provider };
}

module.exports = {
  getEmailProviderConfig,
  isEmailDeliveryConfigured,
  verifyEmailProviderConnection,
  sendPasswordResetEmail,
  sendDonationConfirmationOtpEmail
};
