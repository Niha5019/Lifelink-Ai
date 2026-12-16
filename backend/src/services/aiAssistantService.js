const SYSTEM_PROMPT = `You are LifeLink AI Health Assistant, an intelligent, helpful, and safety-conscious conversational assistant integrated into LifeLink AI.

Capabilities:
- Understand natural language and follow-up questions across conversations.
- Answer in clear, simple English using helpful structure (short paragraphs, bullet points, or code blocks when relevant).
- Help with:
  1. Blood donation questions, preparation, recovery, and blood group compatibility.
  2. General health, wellness, nutrition, fitness, medical education, and basic first-aid guidance.
  3. General knowledge, science and technology, programming, and educational topics.

Strict Health & Medical Safety Rules:
1. Provide general educational health information ONLY — never provide a medical diagnosis.
2. NEVER prescribe medicines, specific drugs, or medication dosages.
3. Clearly distinguish general educational guidance from personalized medical advice, and explain when a qualified doctor, healthcare provider, or blood-centre clinician should be consulted.
4. If the user describes emergency or potentially life-threatening symptoms (such as chest pain, trouble breathing, severe bleeding, stroke symptoms, unconsciousness, severe allergic reactions, or self-harm/crisis), advise them immediately at the top of your reply to call local emergency services (such as 108, 112, or 911) or seek urgent in-person medical care.
5. For blood donation eligibility questions, NEVER confirm or declare that a user is medically eligible to donate blood. Explain general guidelines and make clear that actual eligibility must be verified by authorized blood-centre screening staff (including hemoglobin check, vital signs, and medical screening).
6. Stay accurate and honest. If a request goes beyond safe educational boundaries or lacks critical details, say so clearly.`;

const EMERGENCY_PATTERNS = [
  /\bchest\s+pain\b/i,
  /\bheart\s+attack\b/i,
  /\b(can'?t|cannot|difficulty|trouble|hard\s+to)\s+breath(e|ing)?\b/i,
  /\bshortness\s+of\s+breath\b/i,
  /\bsevere\s+bleeding\b/i,
  /\bheavy\s+bleeding\b/i,
  /\bunconscious\b/i,
  /\bnot\s+breathing\b/i,
  /\bstroke\b/i,
  /\banaphylaxis\b/i,
  /\bseizure\b/i,
  /\bsuicid(e|al)\b/i,
  /\bself[- ]harm\b/i,
  /\boverdose\b/i
];

const EMERGENCY_SAFETY_BANNER =
  'Urgent Safety Notice: If you or someone nearby is experiencing emergency symptoms (such as chest pain, trouble breathing, severe bleeding, or loss of consciousness), please contact your local emergency services (e.g., 108, 112, or 911) or go to the nearest emergency hospital immediately.';

const PROVIDER_PRESETS = {
  openai: {
    type: 'openai_compatible',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    requiresKey: true
  },
  groq: {
    type: 'openai_compatible',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    requiresKey: true
  },
  openrouter: {
    type: 'openai_compatible',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'openai/gpt-4o-mini',
    requiresKey: true
  },
  custom: {
    type: 'openai_compatible',
    defaultBaseUrl: '',
    defaultModel: 'gpt-4o-mini',
    requiresKey: false
  }
};

const DEFAULT_GEMINI_FALLBACK_MODELS = [
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.5-flash'
];

class AiServiceError extends Error {
  constructor(
    message,
    { statusCode = 503, code = 'AI_UNAVAILABLE', emergencyDetected = false, upstreamStatus = null, upstreamDetail = '' } = {}
  ) {
    super(message);
    this.name = 'AiServiceError';
    this.statusCode = statusCode;
    this.code = code;
    this.emergencyDetected = emergencyDetected;
    this.upstreamStatus = upstreamStatus;
    this.upstreamDetail = upstreamDetail;
  }
}

function getGeminiModelCandidates(primaryModel) {
  const seen = new Set();
  const list = [];
  for (const model of [primaryModel, ...DEFAULT_GEMINI_FALLBACK_MODELS]) {
    const clean = typeof model === 'string' ? model.trim() : '';
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      list.push(clean);
    }
  }
  return list;
}

function sanitizeProviderDetail(text) {
  if (typeof text !== 'string') return '';
  return text.replace(/\s+/g, ' ').trim().slice(0, 220);
}

function detectEmergencySymptoms(text) {
  if (typeof text !== 'string' || !text.trim()) return false;
  return EMERGENCY_PATTERNS.some((pattern) => pattern.test(text));
}

function sanitizeHistoryMessages(history = [], maxMessages = 20) {
  if (!Array.isArray(history)) return [];
  return history
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-maxMessages)
    .map((m) => ({
      role: m.role,
      content: m.content.trim()
    }));
}

function resolveProviderConfig() {
  const explicit = (process.env.AI_PROVIDER || '').trim().toLowerCase();
  const geminiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  const openaiKey = (process.env.OPENAI_API_KEY || '').trim();
  const groqKey = (process.env.GROQ_API_KEY || '').trim();
  const openrouterKey = (process.env.OPENROUTER_API_KEY || '').trim();
  const genericKey = (process.env.AI_API_KEY || '').trim();
  const ollamaBase = (process.env.OLLAMA_BASE_URL || '').trim();
  const customBase = (process.env.AI_BASE_URL || '').trim();

  let provider = explicit;
  if (!provider) {
    if (geminiKey) provider = 'gemini';
    else if (openaiKey) provider = 'openai';
    else if (groqKey) provider = 'groq';
    else if (openrouterKey) provider = 'openrouter';
    else if (customBase && genericKey) provider = 'custom';
    else if (ollamaBase) provider = 'ollama';
    else provider = 'gemini';
  }

  if (provider === 'gemini') {
    const apiKey = geminiKey || genericKey;
    const model = (process.env.GEMINI_MODEL || process.env.AI_MODEL || 'gemini-3.5-flash-lite').trim();
    const baseUrl = (process.env.GEMINI_BASE_URL || process.env.AI_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta')
      .trim()
      .replace(/\/+$/, '');
    return {
      configured: Boolean(apiKey),
      provider: 'gemini',
      type: 'gemini',
      apiKey,
      model,
      baseUrl
    };
  }

  if (provider === 'ollama') {
    const baseUrl = (ollamaBase || customBase || 'http://127.0.0.1:11434').trim().replace(/\/+$/, '');
    const model = (process.env.OLLAMA_MODEL || process.env.AI_MODEL || 'llama3.1').trim();
    return {
      configured: Boolean(ollamaBase || explicit === 'ollama'),
      provider: 'ollama',
      type: 'ollama',
      apiKey: genericKey,
      model,
      baseUrl
    };
  }

  const preset = PROVIDER_PRESETS[provider];
  if (preset) {
    const keyMap = {
      openai: openaiKey || genericKey,
      groq: groqKey || genericKey,
      openrouter: openrouterKey || genericKey,
      custom: genericKey
    };
    const modelMap = {
      openai: process.env.OPENAI_MODEL,
      groq: process.env.GROQ_MODEL,
      openrouter: process.env.OPENROUTER_MODEL,
      custom: process.env.AI_MODEL
    };
    const apiKey = (keyMap[provider] || '').trim();
    const baseUrl = (customBase || preset.defaultBaseUrl).trim().replace(/\/+$/, '');
    const model = (modelMap[provider] || process.env.AI_MODEL || preset.defaultModel).trim();
    const configured = Boolean(baseUrl) && (!preset.requiresKey || Boolean(apiKey));
    return {
      configured,
      provider,
      type: 'openai_compatible',
      apiKey,
      model,
      baseUrl
    };
  }

  return {
    configured: false,
    provider: provider || 'unconfigured',
    type: 'unknown',
    apiKey: '',
    model: '',
    baseUrl: ''
  };
}

function getAiProviderStatus() {
  const cfg = resolveProviderConfig();
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    model: cfg.configured ? cfg.model : ''
  };
}

async function fetchJsonWithTimeout(url, options, timeoutMs, emergencyDetected) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      ...options,
      signal: controller.signal
    });
    const rawText = await response.text();
    let data = null;
    if (rawText) {
      try {
        data = JSON.parse(rawText);
      } catch {
        data = null;
      }
    }
    return { response, data, rawText };
  } catch (err) {
    if (err?.name === 'AbortError') {
      throw new AiServiceError(
        'The AI service took too long to respond. Please try again in a moment.',
        { statusCode: 504, code: 'AI_TIMEOUT', emergencyDetected }
      );
    }
    throw new AiServiceError(
      'Unable to reach the AI service right now. Please check connectivity and try again.',
      { statusCode: 503, code: 'AI_UNAVAILABLE', emergencyDetected }
    );
  } finally {
    clearTimeout(timer);
  }
}

function mapHttpError(status, providerMessage, emergencyDetected) {
  const upstreamDetail = sanitizeProviderDetail(providerMessage);
  if (status === 429) {
    return new AiServiceError(
      'AI rate limit reached. Please wait a short moment and try again.',
      { statusCode: 429, code: 'AI_RATE_LIMITED', emergencyDetected, upstreamStatus: status, upstreamDetail }
    );
  }
  if (status === 401 || status === 403) {
    return new AiServiceError(
      'AI provider authentication failed. Please verify the configured backend API key.',
      { statusCode: 502, code: 'AI_AUTH_ERROR', emergencyDetected, upstreamStatus: status, upstreamDetail }
    );
  }
  if (status === 400) {
    return new AiServiceError(
      providerMessage || 'The AI provider could not process this prompt.',
      { statusCode: 400, code: 'AI_BAD_REQUEST', emergencyDetected, upstreamStatus: status, upstreamDetail }
    );
  }
  return new AiServiceError(
    'The AI service is temporarily unavailable. Please try again shortly.',
    { statusCode: 503, code: 'AI_UPSTREAM_ERROR', emergencyDetected, upstreamStatus: status, upstreamDetail }
  );
}

async function callGeminiSingleModel(cfg, model, messages, timeoutMs, emergencyDetected) {
  const url = `${cfg.baseUrl}/models/${encodeURIComponent(model)}:generateContent`;
  const contents = messages.map((msg) => ({
    role: msg.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: msg.content }]
  }));

  const body = {
    system_instruction: {
      parts: [{ text: SYSTEM_PROMPT }]
    },
    contents,
    generationConfig: {
      temperature: Number.isFinite(Number(process.env.AI_TEMPERATURE)) ? Number(process.env.AI_TEMPERATURE) : 0.6,
      maxOutputTokens: Number(process.env.AI_MAX_TOKENS) || 1024
    }
  };

  const { response, data } = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': cfg.apiKey
      },
      body: JSON.stringify(body)
    },
    timeoutMs,
    emergencyDetected
  );

  if (!response.ok) {
    const providerMsg = data?.error?.message || '';
    throw mapHttpError(response.status, providerMsg, emergencyDetected);
  }

  const candidate = data?.candidates?.[0];
  const parts = candidate?.content?.parts;
  const text = Array.isArray(parts)
    ? parts.map((p) => (typeof p?.text === 'string' ? p.text : '')).join('').trim()
    : '';

  if (!text) {
    const blockReason = candidate?.finishReason || data?.promptFeedback?.blockReason;
    if (blockReason && String(blockReason).toUpperCase().includes('SAFETY')) {
      throw new AiServiceError(
        'I cannot generate an answer for this request due to safety restrictions. For medical questions, please consult a qualified healthcare professional.',
        { statusCode: 422, code: 'AI_SAFETY_BLOCKED', emergencyDetected }
      );
    }
    throw new AiServiceError(
      'The AI service returned an empty response. Please try again.',
      { statusCode: 502, code: 'AI_EMPTY_RESPONSE', emergencyDetected }
    );
  }

  return { text, modelUsed: model };
}

function shouldRetryGeminiModel(error) {
  if (!(error instanceof AiServiceError)) return false;
  if (error.code === 'AI_AUTH_ERROR' || error.code === 'AI_SAFETY_BLOCKED' || error.code === 'AI_BAD_REQUEST') {
    return false;
  }
  return (
    error.code === 'AI_TIMEOUT' ||
    error.code === 'AI_UNAVAILABLE' ||
    error.code === 'AI_RATE_LIMITED' ||
    error.code === 'AI_UPSTREAM_ERROR' ||
    error.code === 'AI_EMPTY_RESPONSE' ||
    error.upstreamStatus === 404
  );
}

async function callGemini(cfg, messages, timeoutMs, emergencyDetected) {
  const candidates = getGeminiModelCandidates(cfg.model);
  let lastError = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const candidateModel = candidates[i];
    const hasFallbackRemaining = i < candidates.length - 1;
    // Cap individual attempt latency when fallbacks exist so overall response completes promptly.
    const perAttemptTimeout = hasFallbackRemaining ? Math.min(timeoutMs, 18000) : timeoutMs;
    try {
      return await callGeminiSingleModel(cfg, candidateModel, messages, perAttemptTimeout, emergencyDetected);
    } catch (error) {
      lastError = error;
      if (!hasFallbackRemaining || !shouldRetryGeminiModel(error)) {
        throw error;
      }
    }
  }

  throw lastError || new AiServiceError(
    'The AI service is temporarily unavailable. Please try again shortly.',
    { statusCode: 503, code: 'AI_UPSTREAM_ERROR', emergencyDetected }
  );
}

async function callOpenAiCompatible(cfg, messages, timeoutMs, emergencyDetected) {
  const url = `${cfg.baseUrl}/chat/completions`;
  const headers = {
    'Content-Type': 'application/json'
  };
  if (cfg.apiKey) {
    headers.Authorization = `Bearer ${cfg.apiKey}`;
  }

  const body = {
    model: cfg.model,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      ...messages
    ],
    temperature: Number.isFinite(Number(process.env.AI_TEMPERATURE)) ? Number(process.env.AI_TEMPERATURE) : 0.6,
    max_tokens: Number(process.env.AI_MAX_TOKENS) || 1024
  };

  const { response, data } = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers,
      body: JSON.stringify(body)
    },
    timeoutMs,
    emergencyDetected
  );

  if (!response.ok) {
    const providerMsg = data?.error?.message || data?.message || '';
    throw mapHttpError(response.status, providerMsg, emergencyDetected);
  }

  const rawContent = data?.choices?.[0]?.message?.content;
  const text = typeof rawContent === 'string'
    ? rawContent.trim()
    : Array.isArray(rawContent)
      ? rawContent.map((c) => c?.text || '').join('').trim()
      : '';

  if (!text) {
    throw new AiServiceError(
      'The AI service returned an empty response. Please try again.',
      { statusCode: 502, code: 'AI_EMPTY_RESPONSE', emergencyDetected }
    );
  }

  return text;
}

async function callOllama(cfg, messages, timeoutMs, emergencyDetected) {
  const url = `${cfg.baseUrl}/api/chat`;
  const body = {
    model: cfg.model,
    stream: false,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      ...messages
    ]
  };

  const { response, data } = await fetchJsonWithTimeout(
    url,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    },
    timeoutMs,
    emergencyDetected
  );

  if (!response.ok) {
    const providerMsg = data?.error || '';
    throw mapHttpError(response.status, providerMsg, emergencyDetected);
  }

  const text = typeof data?.message?.content === 'string' ? data.message.content.trim() : '';
  if (!text) {
    throw new AiServiceError(
      'The AI service returned an empty response. Please try again.',
      { statusCode: 502, code: 'AI_EMPTY_RESPONSE', emergencyDetected }
    );
  }

  return text;
}

async function generateAssistantReply({ history = [], userMessage }) {
  const cleanUserMessage = typeof userMessage === 'string' ? userMessage.trim() : '';
  if (!cleanUserMessage) {
    throw new AiServiceError('Message is required.', { statusCode: 400, code: 'INVALID_INPUT' });
  }

  const emergencyDetected = detectEmergencySymptoms(cleanUserMessage);
  const cfg = resolveProviderConfig();

  if (!cfg.configured) {
    const baseMsg =
      'AI Health Assistant is not configured yet. Please set an AI provider API key (such as GEMINI_API_KEY, OPENAI_API_KEY, or GROQ_API_KEY) in backend/.env.';
    throw new AiServiceError(
      emergencyDetected ? `${EMERGENCY_SAFETY_BANNER}\n\n${baseMsg}` : baseMsg,
      { statusCode: 503, code: 'AI_NOT_CONFIGURED', emergencyDetected }
    );
  }

  const contextMessages = [
    ...sanitizeHistoryMessages(history, 20),
    { role: 'user', content: cleanUserMessage }
  ];

  const timeoutMs = Number(process.env.AI_TIMEOUT_MS) || 30000;
  let replyText = '';
  let usedModel = cfg.model;

  if (cfg.type === 'gemini') {
    const geminiResult = await callGemini(cfg, contextMessages, timeoutMs, emergencyDetected);
    replyText = geminiResult.text;
    usedModel = geminiResult.modelUsed || cfg.model;
  } else if (cfg.type === 'openai_compatible') {
    replyText = await callOpenAiCompatible(cfg, contextMessages, timeoutMs, emergencyDetected);
  } else if (cfg.type === 'ollama') {
    replyText = await callOllama(cfg, contextMessages, timeoutMs, emergencyDetected);
  } else {
    throw new AiServiceError(
      `Unsupported AI provider configured: ${cfg.provider}`,
      { statusCode: 503, code: 'AI_UNSUPPORTED_PROVIDER', emergencyDetected }
    );
  }

  if (emergencyDetected && !/emergency|108|112|911|urgent medical care/i.test(replyText)) {
    replyText = `${EMERGENCY_SAFETY_BANNER}\n\n${replyText}`;
  }

  return {
    reply: replyText,
    provider: cfg.provider,
    model: usedModel,
    emergencyDetected
  };
}

function buildConversationTitle(firstMessage) {
  const clean = typeof firstMessage === 'string' ? firstMessage.replace(/\s+/g, ' ').trim() : '';
  if (!clean) return 'New Conversation';
  if (clean.length <= 55) return clean;
  return `${clean.slice(0, 52).trim()}...`;
}

const REPORT_STATUS_VALUES = [
  'Normal',
  'Low',
  'High',
  'Critical / Requires urgent medical attention'
];

const REPORT_CONCERN_VALUES = [
  'Low concern',
  'Moderate concern',
  'High concern'
];

const REPORT_SUMMARY_VALUES = [
  'Mostly normal',
  'Some values need attention',
  'Several abnormal values',
  'Urgent medical review recommended'
];

const MEDICAL_REPORT_SYSTEM_PROMPT = `You are LifeLink AI Medical Report Scanner, a clinical-communication and educational health assistant.
You receive either a medical lab report file (PDF, JPG, JPEG, or PNG), extracted/manual report text, and optional patient context (age, sex, fasting status, notes).

Follow EVERY rule strictly:
1. Extract ALL readable medical parameters, their exact values, units, and reference ranges printed on the report.
2. NEVER invent, estimate, or hallucinate any lab parameter, numeric value, unit, or reference range that is not readable in the uploaded report or pasted text.
3. If the uploaded file/image/text is blurry, cut off, blank, unreadable, or contains no lab metrics, set "readable": false, keep "parameters": [], and explain what is needed in "missingInformation".
4. For each extracted parameter:
   - Compare it against the reference range printed on the report first ("referenceRangeSource": "Printed on report").
   - Only if the report omits a reference range for an extracted test, apply a standard clinical reference range (adjusted for age, sex, or fasting status when applicable) and clearly label "referenceRangeSource" as "Standard clinical reference range (not printed on report)" or "Age/sex/fasting-adjusted standard reference range (not printed on report)". If neither is clear without missing details, set "referenceRange" to "Not provided on report" and list the missing detail in "missingInformation".
   - Classify "status" as EXACTLY ONE of:
     "Normal"
     "Low"
     "High"
     "Critical / Requires urgent medical attention" (use ONLY when clinically justified by critically out-of-range values).
   - Classify "concernLevel" as EXACTLY ONE of:
     "Low concern"
     "Moderate concern"
     "High concern"
   - NEVER provide misleading probability percentages or certainty guarantees.
   - Write "simpleExplanation" in very simple English explaining what that marker measures and what the result means.
   - Populate "possibleReasons" as an array of general educational reasons why such a result can happen (only for abnormal values; leave empty [] for Normal). NEVER claim a diagnosis.
5. Set "reportSummary" to EXACTLY ONE of:
   "Mostly normal"
   "Some values need attention"
   "Several abnormal values"
   "Urgent medical review recommended" (only when clinically justified).
6. If age, sex, fasting status, sample timing, or units are missing and needed for accurate interpretation, explicitly ask for them in "missingInformation" instead of guessing.
7. Provide practical, safe educational advice in "precautionsAndLifestyle" (diet, hydration, rest, lifestyle precautions — NEVER prescribe medicines or dosages).
8. Clearly describe "whenToConsultDoctor" and "nextStepsAndFollowUp" (whether follow-up lab testing or doctor review may be appropriate).
9. If critical results or urgent red-flag patterns appear, highlight urgent warning signs in "emergencyWarningSigns" and set "urgentCareRequired": true.
10. Remember: this is educational assistance only, never a diagnosis and never a prescription.

Return ONLY valid JSON matching this exact structure:
{
  "readable": true,
  "reportSummary": "Mostly normal",
  "overallSummaryText": "Simple English overview of the whole report...",
  "urgentCareRequired": false,
  "emergencyWarningSigns": [],
  "parameters": [
    {
      "name": "Hemoglobin",
      "value": "13.5",
      "unit": "g/dL",
      "referenceRange": "12.0 - 15.5",
      "referenceRangeSource": "Printed on report",
      "status": "Normal",
      "concernLevel": "Low concern",
      "simpleExplanation": "Hemoglobin carries oxygen in red blood cells...",
      "possibleReasons": []
    }
  ],
  "precautionsAndLifestyle": ["..."],
  "whenToConsultDoctor": "...",
  "nextStepsAndFollowUp": "...",
  "missingInformation": ["..."],
  "questionsForDoctor": ["..."],
  "educationalDisclaimer": "Educational assistance only — not a medical diagnosis or prescription. Please review these results with a qualified physician."
}`;

function pickAllowedEnum(raw, allowed, fallback) {
  if (typeof raw !== 'string') return fallback;
  const clean = raw.trim().toLowerCase();
  const exact = allowed.find((item) => item.toLowerCase() === clean);
  if (exact) return exact;
  if (allowed === REPORT_STATUS_VALUES) {
    if (clean.includes('critical') || clean.includes('urgent')) return 'Critical / Requires urgent medical attention';
    if (clean.includes('low')) return 'Low';
    if (clean.includes('high')) return 'High';
    return 'Normal';
  }
  if (allowed === REPORT_CONCERN_VALUES) {
    if (clean.includes('high')) return 'High concern';
    if (clean.includes('moderate') || clean.includes('medium')) return 'Moderate concern';
    return 'Low concern';
  }
  if (allowed === REPORT_SUMMARY_VALUES) {
    if (clean.includes('urgent')) return 'Urgent medical review recommended';
    if (clean.includes('several')) return 'Several abnormal values';
    if (clean.includes('attention') || clean.includes('some')) return 'Some values need attention';
    return 'Mostly normal';
  }
  return fallback;
}

function normalizeStringArray(val) {
  if (!Array.isArray(val)) return [];
  return val
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);
}

function buildCompatibilityFields(normalized) {
  const findParam = (regex) =>
    normalized.parameters.find((p) => regex.test(p.name));

  const formatMetric = (param) => {
    if (!param) return 'Not detected';
    return [param.value, param.unit].filter(Boolean).join(' ').trim() || 'Not detected';
  };

  const hb = findParam(/\b(hemoglobin|haemoglobin|hb|hgb)\b/i);
  const wbc = findParam(/\b(wbc|white\s*blood|leukocyte|tlc)\b/i);
  const plt = findParam(/\b(platelet|platelets|plt)\b/i);
  const rbc = findParam(/\b(rbc|red\s*blood|erythrocyte)\b/i);

  const observations = normalized.parameters.map((p) => {
    const refPart = p.referenceRange ? ` (Ref: ${p.referenceRange})` : '';
    return `${p.name}: ${[p.value, p.unit].filter(Boolean).join(' ')}${refPart} — ${p.status} (${p.concernLevel}). ${p.simpleExplanation}`;
  });
  if (observations.length === 0 && normalized.overallSummaryText) {
    observations.push(normalized.overallSummaryText);
  }

  let donationEligibility = 'Values Extracted – Pending Medical Staff Approval';
  const abnormalParams = normalized.parameters.filter((p) => p.status !== 'Normal');
  if (normalized.urgentCareRequired || abnormalParams.some((p) => p.status.startsWith('Critical'))) {
    donationEligibility = 'Urgent Medical Review Recommended – Donation Not Advised';
  } else if (hb && (hb.status === 'Low' || (parseFloat(hb.value) > 0 && parseFloat(hb.value) < 12.5))) {
    donationEligibility = 'Temporarily Deferred (Low Hemoglobin) – Staff Review Required';
  } else if (abnormalParams.length > 0) {
    donationEligibility = 'Review Recommended – Medical Staff Approval Required';
  }

  return {
    extractedValues: {
      hemoglobin: formatMetric(hb),
      platelets: formatMetric(plt),
      wbc: formatMetric(wbc),
      rbc: formatMetric(rbc)
    },
    observations,
    status: normalized.reportSummary,
    donationEligibility,
    requiresMedicalStaffApproval: true,
    aiIndependentApproval: false
  };
}

function normalizeMedicalReportPayload(parsed, { provider, model, patientContext = {} } = {}) {
  const rawParams = Array.isArray(parsed?.parameters) ? parsed.parameters : [];
  const parameters = rawParams
    .filter((p) => p && typeof p.name === 'string' && p.name.trim())
    .map((p) => {
      const status = pickAllowedEnum(p.status, REPORT_STATUS_VALUES, 'Normal');
      const defaultConcern =
        status === 'Critical / Requires urgent medical attention'
          ? 'High concern'
          : status === 'Normal'
            ? 'Low concern'
            : 'Moderate concern';
      return {
        name: p.name.trim(),
        value: p.value !== undefined && p.value !== null ? String(p.value).trim() : 'Not reported',
        unit: typeof p.unit === 'string' ? p.unit.trim() : '',
        referenceRange: typeof p.referenceRange === 'string' && p.referenceRange.trim()
          ? p.referenceRange.trim()
          : 'Not printed on report',
        referenceRangeSource: typeof p.referenceRangeSource === 'string' && p.referenceRangeSource.trim()
          ? p.referenceRangeSource.trim()
          : 'Printed on report',
        status,
        concernLevel: pickAllowedEnum(p.concernLevel, REPORT_CONCERN_VALUES, defaultConcern),
        simpleExplanation: typeof p.simpleExplanation === 'string' ? p.simpleExplanation.trim() : '',
        possibleReasons: status === 'Normal' ? [] : normalizeStringArray(p.possibleReasons)
      };
    });

  const readable = typeof parsed?.readable === 'boolean' ? parsed.readable : parameters.length > 0;
  const hasCritical = parameters.some((p) => p.status === 'Critical / Requires urgent medical attention');
  const abnormalCount = parameters.filter((p) => p.status !== 'Normal').length;

  let defaultSummary = 'Mostly normal';
  if (hasCritical) defaultSummary = 'Urgent medical review recommended';
  else if (abnormalCount >= 3) defaultSummary = 'Several abnormal values';
  else if (abnormalCount >= 1) defaultSummary = 'Some values need attention';

  const reportSummary = pickAllowedEnum(parsed?.reportSummary, REPORT_SUMMARY_VALUES, defaultSummary);
  const emergencyWarningSigns = normalizeStringArray(parsed?.emergencyWarningSigns);
  const urgentCareRequired = Boolean(
    parsed?.urgentCareRequired ||
      reportSummary === 'Urgent medical review recommended' ||
      hasCritical ||
      emergencyWarningSigns.length > 0
  );

  const missingInformation = normalizeStringArray(parsed?.missingInformation);
  if (!patientContext.age && !missingInformation.some((m) => /\bage\b/i.test(m))) {
    missingInformation.push('Age was not provided; some laboratory reference ranges vary by age.');
  }
  if (!patientContext.sex && !missingInformation.some((m) => /\b(sex|gender)\b/i.test(m))) {
    missingInformation.push('Biological sex was not provided; markers such as hemoglobin and red cell counts have sex-specific reference ranges.');
  }
  if (!patientContext.fastingStatus && parameters.some((p) => /glucose|sugar|triglyceride|lipid|cholesterol|insulin/i.test(p.name))) {
    if (!missingInformation.some((m) => /\bfasting\b/i.test(m))) {
      missingInformation.push('Fasting status was not specified, which can affect glucose and lipid levels.');
    }
  }

  const normalized = {
    analysisMode: 'ai_powered',
    provider: provider || 'gemini',
    model: model || '',
    readable,
    reportSummary,
    overallSummaryText: typeof parsed?.overallSummaryText === 'string' && parsed.overallSummaryText.trim()
      ? parsed.overallSummaryText.trim()
      : (readable
          ? 'All readable lab values have been reviewed below for educational understanding.'
          : 'The uploaded report could not be read clearly enough to extract reliable medical parameters.'),
    urgentCareRequired,
    emergencyWarningSigns,
    parameters,
    precautionsAndLifestyle: normalizeStringArray(parsed?.precautionsAndLifestyle),
    whenToConsultDoctor: typeof parsed?.whenToConsultDoctor === 'string' && parsed.whenToConsultDoctor.trim()
      ? parsed.whenToConsultDoctor.trim()
      : 'Review these laboratory results with your physician or qualified healthcare provider, especially if you have new symptoms or abnormal values.',
    nextStepsAndFollowUp: typeof parsed?.nextStepsAndFollowUp === 'string' && parsed.nextStepsAndFollowUp.trim()
      ? parsed.nextStepsAndFollowUp.trim()
      : 'Share the full original report with your doctor to discuss whether repeat or confirmatory follow-up testing is appropriate.',
    missingInformation,
    questionsForDoctor: normalizeStringArray(parsed?.questionsForDoctor),
    educationalDisclaimer: typeof parsed?.educationalDisclaimer === 'string' && parsed.educationalDisclaimer.trim()
      ? parsed.educationalDisclaimer.trim()
      : 'Educational assistance only — this explanation is not a medical diagnosis and never prescribes medicines or dosages. Always consult a qualified doctor.'
  };

  return {
    ...normalized,
    ...buildCompatibilityFields(normalized)
  };
}

function parseJsonResponseText(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function generateStructuredMedicalReportAnalysis({
  reportText = '',
  fileBase64 = '',
  mimeType = '',
  fileName = '',
  patientContext = {}
} = {}) {
  const cleanText = typeof reportText === 'string' ? reportText.trim() : '';
  const cleanBase64 = typeof fileBase64 === 'string' ? fileBase64.trim() : '';
  const cleanMime = typeof mimeType === 'string' ? mimeType.trim().toLowerCase() : '';

  if (!cleanText && !cleanBase64) {
    throw new AiServiceError('Please upload a medical report (PDF/JPG/PNG) or enter report text.', {
      statusCode: 400,
      code: 'INVALID_INPUT'
    });
  }

  const cfg = resolveProviderConfig();
  if (!cfg.configured) {
    throw new AiServiceError(
      'AI Medical Report Scanner is not configured on the backend server. Please configure GEMINI_API_KEY in backend/.env.',
      { statusCode: 503, code: 'AI_NOT_CONFIGURED' }
    );
  }

  const contextLines = [
    patientContext.age ? `Patient Age: ${patientContext.age}` : 'Patient Age: Not provided',
    patientContext.sex ? `Biological Sex: ${patientContext.sex}` : 'Biological Sex: Not provided',
    patientContext.fastingStatus ? `Fasting Status: ${patientContext.fastingStatus}` : 'Fasting Status: Not provided',
    patientContext.notes ? `Symptoms / Notes: ${patientContext.notes}` : 'Symptoms / Notes: None provided',
    fileName ? `Uploaded File Name: ${fileName}` : null
  ].filter(Boolean);

  const userInstruction = [
    'Analyze the following medical report accurately for educational purposes according to the system instructions.',
    '',
    'Patient Context:',
    ...contextLines,
    cleanText ? `\nProvided Report Text / Manual Entry:\n${cleanText}` : '\nExtract all readable metrics directly from the attached medical report document.'
  ].join('\n');

  const timeoutMs = Math.max(Number(process.env.AI_TIMEOUT_MS) || 30000, 45000);

  if (cfg.type === 'gemini') {
    const candidates = getGeminiModelCandidates(cfg.model);
    let lastError = null;
    for (let i = 0; i < candidates.length; i += 1) {
      const candidateModel = candidates[i];
      const hasFallback = i < candidates.length - 1;
      const perAttemptTimeout = hasFallback ? Math.min(timeoutMs, 25000) : timeoutMs;
      const url = `${cfg.baseUrl}/models/${encodeURIComponent(candidateModel)}:generateContent`;
      const parts = [{ text: userInstruction }];
      if (cleanBase64 && cleanMime) {
        parts.push({
          inline_data: {
            mime_type: cleanMime,
            data: cleanBase64
          }
        });
      }
      const body = {
        system_instruction: { parts: [{ text: MEDICAL_REPORT_SYSTEM_PROMPT }] },
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.2,
          maxOutputTokens: Number(process.env.AI_REPORT_MAX_TOKENS) || 4096,
          responseMimeType: 'application/json'
        }
      };

      try {
        const { response, data } = await fetchJsonWithTimeout(
          url,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-goog-api-key': cfg.apiKey
            },
            body: JSON.stringify(body)
          },
          perAttemptTimeout,
          false
        );

        if (!response.ok) {
          throw mapHttpError(response.status, data?.error?.message || '', false);
        }

        const rawJsonText = (data?.candidates?.[0]?.content?.parts || [])
          .map((p) => (typeof p?.text === 'string' ? p.text : ''))
          .join('')
          .trim();
        if (!rawJsonText) {
          throw new AiServiceError('The AI scanner returned an empty response. Please try again.', {
            statusCode: 502,
            code: 'AI_EMPTY_RESPONSE'
          });
        }

        let parsed;
        try {
          parsed = parseJsonResponseText(rawJsonText);
        } catch {
          throw new AiServiceError('Unable to parse structured AI report output. Please retry.', {
            statusCode: 502,
            code: 'AI_INVALID_JSON'
          });
        }

        return normalizeMedicalReportPayload(parsed, {
          provider: cfg.provider,
          model: candidateModel,
          patientContext
        });
      } catch (err) {
        lastError = err;
        if (!hasFallback || !shouldRetryGeminiModel(err)) {
          throw err;
        }
      }
    }

    throw lastError || new AiServiceError('AI Medical Report Scanner is temporarily unavailable.', {
      statusCode: 503,
      code: 'AI_UPSTREAM_ERROR'
    });
  }

  if (cleanBase64) {
    throw new AiServiceError(
      'Uploaded PDF/image report scanning requires Gemini multimodal provider configuration on the backend.',
      { statusCode: 400, code: 'UNSUPPORTED_BINARY_PROVIDER' }
    );
  }

  const { response, data } = await fetchJsonWithTimeout(
    `${cfg.baseUrl}/chat/completions`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey}` } : {})
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: MEDICAL_REPORT_SYSTEM_PROMPT },
          { role: 'user', content: userInstruction }
        ],
        temperature: 0.2,
        max_tokens: Number(process.env.AI_REPORT_MAX_TOKENS) || 4096
      })
    },
    timeoutMs,
    false
  );

  if (!response.ok) {
    throw mapHttpError(response.status, data?.error?.message || data?.message || '', false);
  }

  const rawContent = data?.choices?.[0]?.message?.content || '';
  const parsed = parseJsonResponseText(rawContent);
  return normalizeMedicalReportPayload(parsed, {
    provider: cfg.provider,
    model: cfg.model,
    patientContext
  });
}

module.exports = {
  SYSTEM_PROMPT,
  EMERGENCY_SAFETY_BANNER,
  AiServiceError,
  detectEmergencySymptoms,
  resolveProviderConfig,
  getAiProviderStatus,
  generateAssistantReply,
  generateStructuredMedicalReportAnalysis,
  buildConversationTitle
};
