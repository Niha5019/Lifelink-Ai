const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');
const { protect, authorize } = require('../middleware/auth');
const { createRateLimiter, safeLog } = require('../middleware/security');
const NeuralNetwork = require('../ai/NeuralNetwork');
const { analyzeReportText } = require('../ai/reportAnalyzer');
const Inventory = require('../models/Inventory');
const Request = require('../models/Request');
const Donation = require('../models/Donation');
const User = require('../models/User');
const AiConversation = require('../models/AiConversation');
const {
  AiServiceError,
  getAiProviderStatus,
  generateAssistantReply,
  generateStructuredMedicalReportAnalysis,
  buildConversationTitle
} = require('../services/aiAssistantService');
const { DEFAULT_MATCHING_RADIUS_KM, findMatchedDonorsForRequest } = require('../utils/donorMatcher');
const { evaluateDonorEligibility, autoSyncDonorEligibility, calculateEmergencyPriorityScore } = require('../utils/donorEligibility');

// Initialize AI Shortage Predictor Neural Network
const shortageNN = new NeuralNetwork(5, 6, 1);

try {
  const shortageWeights = fs.readFileSync(
    path.join(__dirname, '../ai/shortage_weights.json'),
    'utf8'
  );
  shortageNN.load(shortageWeights);
  console.log('AI Shortage Predictor NN loaded successfully.');
} catch (error) {
  console.error('Failed to load Shortage Predictor NN weights:', error.message);
}

const aiChatLimiter = createRateLimiter({
  windowMs: Number(process.env.RATE_LIMIT_WINDOW_MS) || 15 * 60 * 1000,
  max: Number(process.env.AI_CHAT_RATE_LIMIT_MAX) || 60,
  message: 'Too many AI Assistant messages sent. Please wait a short while before trying again.',
  keyPrefix: 'ai-chat'
});

function serializeConversationSummary(conv) {
  const messages = Array.isArray(conv.messages) ? conv.messages : [];
  const lastMsg = messages.length > 0 ? messages[messages.length - 1] : null;
  const previewText = lastMsg?.content ? String(lastMsg.content).replace(/\s+/g, ' ').trim() : '';
  return {
    id: conv._id,
    _id: conv._id,
    title: conv.title || 'New Conversation',
    provider: conv.provider || '',
    model: conv.model || '',
    lastMessageAt: conv.lastMessageAt || conv.updatedAt || conv.createdAt,
    createdAt: conv.createdAt,
    messageCount: messages.length,
    preview: previewText.length > 80 ? `${previewText.slice(0, 77)}...` : previewText
  };
}

function serializeConversationDetail(conv) {
  const messages = Array.isArray(conv.messages) ? conv.messages : [];
  return {
    id: conv._id,
    _id: conv._id,
    title: conv.title || 'New Conversation',
    provider: conv.provider || '',
    model: conv.model || '',
    lastMessageAt: conv.lastMessageAt || conv.updatedAt || conv.createdAt,
    createdAt: conv.createdAt,
    messages: messages.map((m) => ({
      id: m._id,
      _id: m._id,
      role: m.role,
      content: m.content,
      safetyNotice: Boolean(m.safetyNotice),
      provider: m.provider || '',
      model: m.model || '',
      createdAt: m.createdAt
    }))
  };
}

// @route   GET /api/ai/assistant/status
// @desc    Return safe configuration status for AI Assistant provider (no secrets)
// @access  Private
router.get('/assistant/status', protect, (req, res) => {
  res.json({
    success: true,
    ...getAiProviderStatus()
  });
});

// @route   GET /api/ai/conversations
// @desc    List authenticated user's private AI chat conversations
// @access  Private
router.get('/conversations', protect, async (req, res) => {
  try {
    const conversations = await AiConversation.find({ user: req.user.id })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .limit(50)
      .lean();

    res.json({
      success: true,
      conversations: conversations.map(serializeConversationSummary)
    });
  } catch (error) {
    safeLog('error', 'Failed to list AI conversations', { userId: req.user.id, message: error.message });
    res.status(500).json({ success: false, message: 'Unable to load chat history.' });
  }
});

// @route   POST /api/ai/conversations
// @desc    Create a new private AI chat conversation
// @access  Private
router.post('/conversations', protect, async (req, res) => {
  try {
    const rawTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const conversation = await AiConversation.create({
      user: req.user.id,
      title: rawTitle ? rawTitle.slice(0, 120) : 'New Conversation',
      messages: [],
      lastMessageAt: new Date()
    });

    res.status(201).json({
      success: true,
      conversation: serializeConversationDetail(conversation)
    });
  } catch (error) {
    safeLog('error', 'Failed to create AI conversation', { userId: req.user.id, message: error.message });
    res.status(500).json({ success: false, message: 'Unable to create new conversation.' });
  }
});

// @route   GET /api/ai/conversations/:id
// @desc    Load a single private AI conversation owned by the current user
// @access  Private
router.get('/conversations/:id', protect, async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid conversation ID.' });
  }

  try {
    const conversation = await AiConversation.findOne({ _id: id, user: req.user.id }).lean();
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    res.json({
      success: true,
      conversation: serializeConversationDetail(conversation)
    });
  } catch (error) {
    safeLog('error', 'Failed to load AI conversation', { userId: req.user.id, conversationId: id, message: error.message });
    res.status(500).json({ success: false, message: 'Unable to load conversation.' });
  }
});

// @route   DELETE /api/ai/conversations/:id
// @desc    Delete one private AI conversation owned by the current user
// @access  Private
router.delete('/conversations/:id', protect, async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid conversation ID.' });
  }

  try {
    const deleted = await AiConversation.findOneAndDelete({ _id: id, user: req.user.id });
    if (!deleted) {
      return res.status(404).json({ success: false, message: 'Conversation not found.' });
    }

    res.json({
      success: true,
      deletedId: id,
      message: 'Conversation deleted successfully.'
    });
  } catch (error) {
    safeLog('error', 'Failed to delete AI conversation', { userId: req.user.id, conversationId: id, message: error.message });
    res.status(500).json({ success: false, message: 'Unable to delete conversation.' });
  }
});

// @route   DELETE /api/ai/conversations
// @desc    Delete all AI chat history owned by the authenticated user
// @access  Private
router.delete('/conversations', protect, async (req, res) => {
  try {
    const result = await AiConversation.deleteMany({ user: req.user.id });
    res.json({
      success: true,
      deletedCount: result.deletedCount || 0,
      message: 'All AI chat history deleted.'
    });
  } catch (error) {
    safeLog('error', 'Failed to clear AI chat history', { userId: req.user.id, message: error.message });
    res.status(500).json({ success: false, message: 'Unable to clear chat history.' });
  }
});

// @route   POST /api/ai/chat
// @desc    Generate dynamic conversational AI answer via configured LLM provider & save to MongoDB
// @access  Private
router.post('/chat', protect, aiChatLimiter, async (req, res) => {
  const rawMessage = req.body?.message;
  const conversationId = req.body?.conversationId;

  if (typeof rawMessage !== 'string' || !rawMessage.trim()) {
    return res.status(400).json({ success: false, message: 'Please enter a message before sending.' });
  }

  const trimmedMessage = rawMessage.trim();
  if (trimmedMessage.length > 4000) {
    return res.status(400).json({
      success: false,
      message: 'Message is too long. Please keep questions under 4000 characters.'
    });
  }

  if (conversationId !== undefined && conversationId !== null && conversationId !== '') {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) {
      return res.status(400).json({ success: false, message: 'Invalid conversation ID.' });
    }
  }

  try {
    let conversation = null;
    if (conversationId) {
      conversation = await AiConversation.findOne({ _id: conversationId, user: req.user.id });
      if (!conversation) {
        return res.status(404).json({ success: false, message: 'Conversation not found.' });
      }
    }

    const aiResult = await generateAssistantReply({
      history: conversation ? conversation.messages : [],
      userMessage: trimmedMessage
    });

    if (!conversation) {
      conversation = new AiConversation({
        user: req.user.id,
        title: buildConversationTitle(trimmedMessage),
        messages: []
      });
    } else if (!conversation.title || conversation.title === 'New Conversation') {
      conversation.title = buildConversationTitle(trimmedMessage);
    }

    const now = new Date();
    conversation.messages.push(
      {
        role: 'user',
        content: trimmedMessage,
        createdAt: now
      },
      {
        role: 'assistant',
        content: aiResult.reply,
        safetyNotice: Boolean(aiResult.emergencyDetected),
        provider: aiResult.provider,
        model: aiResult.model,
        createdAt: new Date()
      }
    );
    conversation.provider = aiResult.provider;
    conversation.model = aiResult.model;
    conversation.lastMessageAt = new Date();

    await conversation.save();

    res.json({
      success: true,
      response: aiResult.reply,
      reply: aiResult.reply,
      conversationId: conversation._id,
      title: conversation.title,
      provider: aiResult.provider,
      model: aiResult.model,
      emergencyDetected: aiResult.emergencyDetected,
      conversation: serializeConversationDetail(conversation)
    });
  } catch (error) {
    if (error instanceof AiServiceError) {
      safeLog('warn', 'AI chat provider error', {
        userId: req.user.id,
        code: error.code,
        statusCode: error.statusCode,
        upstreamStatus: error.upstreamStatus || null,
        detail: error.upstreamDetail || ''
      });
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        emergencyDetected: Boolean(error.emergencyDetected),
        message: error.message
      });
    }

    safeLog('error', 'Unexpected AI chat route failure', { userId: req.user.id, message: error.message });
    res.status(500).json({
      success: false,
      message: 'Unable to process AI request right now. Please try again.'
    });
  }
});

// @route   POST /api/ai/analyze-report
// @desc    AI-powered medical report extraction (PDF/JPG/JPEG/PNG/text) and educational explanation
// @access  Private (in-memory only; uploaded medical files are never saved to disk or DB)
router.post('/analyze-report', protect, aiChatLimiter, async (req, res) => {
  const rawText = typeof req.body?.reportText === 'string' ? req.body.reportText.trim() : '';
  const rawBase64 = typeof req.body?.fileBase64 === 'string' ? req.body.fileBase64.trim() : '';
  const rawMime = typeof req.body?.mimeType === 'string' ? req.body.mimeType.trim().toLowerCase() : '';
  const rawFileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim().slice(0, 120) : '';

  const ageRaw = req.body?.age;
  const parsedAge = ageRaw !== undefined && ageRaw !== null && String(ageRaw).trim() !== ''
    ? Number(ageRaw)
    : null;
  const patientContext = {
    age: Number.isFinite(parsedAge) && parsedAge > 0 && parsedAge <= 125 ? parsedAge : null,
    sex: typeof req.body?.sex === 'string' && req.body.sex.trim() ? req.body.sex.trim().slice(0, 32) : '',
    fastingStatus: typeof req.body?.fastingStatus === 'string' && req.body.fastingStatus.trim()
      ? req.body.fastingStatus.trim().slice(0, 40)
      : '',
    notes: typeof req.body?.notes === 'string' && req.body.notes.trim() ? req.body.notes.trim().slice(0, 1000) : ''
  };

  if (!rawText && !rawBase64) {
    return res.status(400).json({
      success: false,
      message: 'Please upload a medical report (PDF, JPG, JPEG, PNG) or enter report text.'
    });
  }

  let normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  if (!normalizedMime && rawFileName) {
    if (rawFileName.toLowerCase().endsWith('.pdf')) normalizedMime = 'application/pdf';
    else if (rawFileName.toLowerCase().endsWith('.png')) normalizedMime = 'image/png';
    else if (/\.(jpe?g)$/i.test(rawFileName)) normalizedMime = 'image/jpeg';
  }

  const cleanBase64 = rawBase64.replace(/^data:[^;]+;base64,/i, '').replace(/\s+/g, '');
  if (cleanBase64) {
    const allowedMimes = ['application/pdf', 'image/jpeg', 'image/png'];
    if (!allowedMimes.includes(normalizedMime)) {
      return res.status(400).json({
        success: false,
        message: 'Unsupported file format. Please upload a PDF, JPG, JPEG, or PNG medical report.'
      });
    }
    const approxBytes = Math.floor((cleanBase64.length * 3) / 4);
    if (approxBytes > 10 * 1024 * 1024) {
      return res.status(413).json({
        success: false,
        message: 'Uploaded report exceeds the 10 MB limit. Please upload a smaller file.'
      });
    }
  }

  if (rawText.length > 30000) {
    return res.status(400).json({
      success: false,
      message: 'Report text is too long (maximum 30,000 characters).'
    });
  }

  try {
    const analysis = await generateStructuredMedicalReportAnalysis({
      reportText: rawText,
      fileBase64: cleanBase64,
      mimeType: normalizedMime,
      fileName: rawFileName,
      patientContext
    });
    safeLog('info', 'Medical report analyzed in-memory', {
      userId: req.user.id,
      hasFile: Boolean(cleanBase64),
      mimeType: normalizedMime || 'text',
      parameterCount: Array.isArray(analysis.parameters) ? analysis.parameters.length : 0
    });
    return res.json({ success: true, analysis });
  } catch (error) {
    safeLog('warn', 'AI medical report analysis error', {
      userId: req.user.id,
      hasFile: Boolean(cleanBase64),
      code: error.code || 'UNKNOWN',
      upstreamStatus: error.upstreamStatus || null
    });

    // If text-only manual entry failed due to AI provider outage/unconfigured state, use structured rule fallback
    if (!cleanBase64 && rawText) {
      const fallbackAnalysis = analyzeReportText(rawText, patientContext);
      if (fallbackAnalysis && !fallbackAnalysis.error) {
        return res.json({ success: true, analysis: fallbackAnalysis, fallback: true });
      }
    }

    if (error instanceof AiServiceError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message
      });
    }
    return res.status(500).json({
      success: false,
      message: 'Unable to analyze this medical report right now. Please try again.'
    });
  }
});

// @route   GET /api/ai/predict-shortage
// @desc    Forecast blood shortages using database metrics
// @access  Private
router.get('/predict-shortage', protect, async (req, res) => {
  const hospitalId = req.query.hospitalId || req.user.id;

  try {
    // 1. Get hospital inventory or fallback to system inventory
    let inventory = await Inventory.findOne({ hospital: hospitalId });
    if (!inventory) {
      inventory = await Inventory.findOne();
    }
    if (!inventory) {
      return res.status(404).json({ success: false, message: 'No inventory data found' });
    }

    // 2. Query demand logs (Requests in past 30 days)
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
    const demandCount = await Request.countDocuments({
      hospitalName: req.user.name, // Matches current hospital identity
      createdAt: { $gte: thirtyDaysAgo }
    });

    // 3. Query donations logs (Donations in past 30 days)
    const donationsCount = await Donation.countDocuments({
      hospital: hospitalId,
      donationDate: { $gte: thirtyDaysAgo },
      status: 'Completed'
    });

    // 4. Query critical emergencies counts
    const criticalSOSCount = await Request.countDocuments({
      hospitalName: req.user.name,
      urgency: 'Critical',
      createdAt: { $gte: thirtyDaysAgo }
    });

    const bloodTypes = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
    const predictions = {};

    // 5. Generate shortage prediction for each blood type
    for (const type of bloodTypes) {
      const units = inventory[type] || 0;

      // Normalize values between 0.0 and 1.0 for the Neural Network inputs
      const stockRatio = Math.max(0, Math.min(1.0, units / 50.0)); // 50 units is full cap
      const demandRatio = Math.max(0, Math.min(1.0, demandCount / 80.0)); // max 80 requests
      const donationsRatio = Math.max(0, Math.min(1.0, donationsCount / 60.0)); // max 60 donations
      const emergencyRatio = Math.max(0, Math.min(1.0, criticalSOSCount / 10.0)); // max 10 SOS
      const seasonalFactor = 0.5; // Average baseline

      const inputs = [stockRatio, demandRatio, donationsRatio, emergencyRatio, seasonalFactor];
      const result = shortageNN.feedForward(inputs).output;

      const riskScore = Math.round(result[0] * 100);
      let alertLevel = 'Low';
      if (riskScore > 75) alertLevel = 'Critical';
      else if (riskScore > 40) alertLevel = 'Medium';

      predictions[type] = {
        currentStock: units,
        riskScore,
        alertLevel
      };
    }

    res.json({
      success: true,
      hospital: hospitalId,
      recentMetrics: {
        demandCount,
        donationsCount,
        criticalSOSCount
      },
      predictions
    });
  } catch (error) {
    console.error('Shortage prediction error:', error);
    res.status(500).json({ success: false, message: 'Server error generating shortage predictions' });
  }
});

// @route   POST /api/ai/priority-match
// @desc    AI Emergency Priority Matching - ranks ONLY eligible and available donors
// @access  Private
router.post('/priority-match', protect, async (req, res) => {
  const { bloodGroup = 'O+', urgency = 'Critical', coordinates, maxDistanceKm = DEFAULT_MATCHING_RADIUS_KM } = req.body;

  try {
    const io = req.app.get('socketio');
    const matchResult = await findMatchedDonorsForRequest({
      bloodGroup,
      urgency,
      coordinates,
      maxDistanceKm,
      excludeUserId: req.user.id,
      io
    });

    const priorityRequests = await Request.find({ status: { $in: ['Pending', 'Accepted'] } })
      .select('-requesterLocation -contactPhone')
      .sort({ aiPriorityScore: -1, createdAt: -1 })
      .limit(10)
      .lean();

    res.json({
      success: true,
      radiusKm: matchResult.radiusKm,
      hasValidCoordinates: matchResult.hasValidRequestCoordinates,
      aiModelReady: matchResult.aiModelReady,
      matchedDonors: matchResult.matchedDonors,
      emptyMessage: matchResult.matchedDonors.length === 0 ? `No compatible donors found within ${matchResult.radiusKm} KM.` : null,
      priorityRequests: priorityRequests.map((r) => ({
        ...r,
        contactPhone: 'Shared upon acceptance',
        aiPriorityScore: r.aiPriorityScore || calculateEmergencyPriorityScore(r)
      }))
    });
  } catch (error) {
    console.error('Priority match error:', error);
    res.status(500).json({ success: false, message: 'Server error running priority matching' });
  }
});

// @route   GET /api/ai/supply-demand
// @desc    Real MongoDB 6-month supply (completed donations) vs demand (requests) metrics
// @access  Private
router.get('/supply-demand', protect, async (req, res) => {
  try {
    const months = [];
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1);
      const label = start.toLocaleString('en-US', { month: 'short' });
      const [demand, supply] = await Promise.all([
        Request.countDocuments({ createdAt: { $gte: start, $lt: end } }),
        Donation.countDocuments({ status: 'Completed', donationDate: { $gte: start, $lt: end } })
      ]);
      months.push({ label, demand, supply });
    }
    res.json({ success: true, months });
  } catch (error) {
    console.error('Supply demand error:', error);
    res.status(500).json({ success: false, message: 'Server error computing supply-demand analytics' });
  }
});

module.exports = router;
