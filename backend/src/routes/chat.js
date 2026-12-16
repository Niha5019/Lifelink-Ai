const express = require('express');
const router = express.Router();
const Message = require('../models/Message');
const User = require('../models/User');
const Request = require('../models/Request');
const Notification = require('../models/Notification');
const { protect } = require('../middleware/auth');

/**
 * Enforce that private chat is ONLY enabled after a donor has been assigned to a request
 * between the two participants (Prevent unrelated users/donors from accessing private chats).
 */
async function verifyAssignedChatPair(userAId, userBId) {
  if (!userAId || !userBId) return null;
  return Request.findOne({
    status: { $in: ['Accepted', 'Collected', 'Completed'] },
    $or: [
      {
        requester: userAId,
        $or: [{ acceptedDonor: userBId }, { 'acceptedDonors.donor': userBId }]
      },
      {
        requester: userBId,
        $or: [{ acceptedDonor: userAId }, { 'acceptedDonors.donor': userAId }]
      }
    ]
  }).select('_id status bloodGroup hospitalName');
}

// @route   GET /api/chat/:recipientId
// @desc    Get message history between assigned donor and requester
// @access  Private
router.get('/:recipientId', protect, async (req, res) => {
  try {
    const { recipientId } = req.params;

    const assignedRequest = await verifyAssignedChatPair(req.user.id, recipientId);
    if (!assignedRequest) {
      return res.status(403).json({
        success: false,
        message: 'Private chat is only available between the requester and the assigned donor after request acceptance.'
      });
    }

    const messages = await Message.find({
      $or: [
        { sender: req.user.id, recipient: recipientId },
        { sender: recipientId, recipient: req.user.id }
      ]
    })
      .sort({ createdAt: 1 })
      .populate('sender', 'name role bloodGroup')
      .populate('recipient', 'name role bloodGroup');

    res.json({
      success: true,
      count: messages.length,
      requestId: assignedRequest._id,
      messages
    });
  } catch (error) {
    console.error('Fetch chat messages error:', error);
    res.status(500).json({ success: false, message: 'Server error loading messages' });
  }
});

// @route   POST /api/chat/:recipientId
// @desc    Send a persistent direct message between assigned donor and requester
// @access  Private
router.post('/:recipientId', protect, async (req, res) => {
  const { recipientId } = req.params;
  const { text } = req.body;

  if (!text || !text.trim()) {
    return res.status(400).json({ success: false, message: 'Message text is required' });
  }

  if (recipientId.toString() === req.user.id.toString()) {
    return res.status(400).json({ success: false, message: 'Cannot send message to yourself' });
  }

  try {
    const recipientUser = await User.findById(recipientId);
    if (!recipientUser) {
      return res.status(404).json({ success: false, message: 'Recipient not found' });
    }

    const assignedRequest = await verifyAssignedChatPair(req.user.id, recipientId);
    if (!assignedRequest) {
      return res.status(403).json({
        success: false,
        message: 'Private chat is only enabled after a donor has been assigned to your blood request.'
      });
    }

    const cleanMsgText = text.trim();
    const message = new Message({
      sender: req.user.id,
      recipient: recipientId,
      text: cleanMsgText
    });

    await message.save();
    const populated = await Message.findById(message._id)
      .populate('sender', 'name role bloodGroup')
      .populate('recipient', 'name role bloodGroup');

    const chatNotification = await Notification.create({
      recipient: recipientId,
      sender: req.user.id,
      request: assignedRequest._id,
      type: 'CHAT_MESSAGE',
      title: `New Chat Message from ${req.user.name}`,
      message: cleanMsgText.length > 100 ? `${cleanMsgText.slice(0, 97)}...` : cleanMsgText
    });

    const io = req.app.get('socketio');
    if (io) {
      const chatPayload = {
        message: populated,
        requestId: assignedRequest._id,
        senderId: req.user.id,
        recipientId: recipientId
      };
      // Deliver privately only to sender and assigned recipient rooms
      io.to(`user:${recipientId}`).emit('direct_message_received', chatPayload);
      io.to(`user:${req.user.id}`).emit('direct_message_received', chatPayload);
      io.to(`user:${recipientId}`).emit('new_notification', {
        recipientId,
        notification: chatNotification,
        requestId: assignedRequest._id
      });
    }

    res.status(201).json({
      success: true,
      message: populated,
      notification: chatNotification
    });
  } catch (error) {
    console.error('Send chat message error:', error);
    res.status(500).json({ success: false, message: 'Server error sending message' });
  }
});

module.exports = router;
