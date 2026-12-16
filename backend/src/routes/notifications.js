const express = require('express');
const router = express.Router();
const Notification = require('../models/Notification');
const { protect } = require('../middleware/auth');

// @route   GET /api/notifications
// @desc    Get all notifications for logged-in user
// @access  Private
router.get('/', protect, async (req, res) => {
  try {
    const notifications = await Notification.find({ recipient: req.user.id })
      .populate('sender', 'name phone bloodGroup email role address')
      .populate({
        path: 'request',
        populate: {
          path: 'requester',
          select: 'name phone email address'
        }
      })
      .sort({ createdAt: -1 });

    const unreadCount = await Notification.countDocuments({
      recipient: req.user.id,
      isRead: false
    });

    const sanitized = notifications.map((n) => {
      const obj = n.toObject();
      const reqObj = obj.request;
      const reqRequesterId = (reqObj?.requester?._id || reqObj?.requester)?.toString();
      const isMyOwnReq = reqRequesterId && reqRequesterId === req.user.id.toString();
      if (reqObj && obj.type === 'BLOOD_REQUEST' && reqObj.status === 'Pending' && !isMyOwnReq) {
        if (obj.sender) {
          obj.sender = {
            _id: obj.sender._id,
            name: obj.sender.name,
            bloodGroup: obj.sender.bloodGroup,
            role: obj.sender.role
          };
        }
        if (reqObj.requester) {
          reqObj.requester = { _id: reqObj.requester._id, name: reqObj.requester.name };
        }
        reqObj.contactPhone = 'Shared upon acceptance';
        delete reqObj.requesterLocation;
      }
      return obj;
    });

    res.json({
      success: true,
      unreadCount,
      notifications: sanitized
    });
  } catch (error) {
    console.error('Fetch notifications error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching notifications' });
  }
});

// @route   GET /api/notifications/unread-count
// @desc    Get count of unread notifications
// @access  Private
router.get('/unread-count', protect, async (req, res) => {
  try {
    const unreadCount = await Notification.countDocuments({
      recipient: req.user.id,
      isRead: false
    });
    res.json({ success: true, unreadCount });
  } catch (error) {
    console.error('Fetch unread count error:', error);
    res.status(500).json({ success: false, message: 'Server error fetching unread count' });
  }
});

// @route   PUT /api/notifications/mark-read
// @desc    Mark all user notifications as read
// @access  Private
router.put('/mark-read', protect, async (req, res) => {
  try {
    await Notification.updateMany(
      { recipient: req.user.id, isRead: false },
      { $set: { isRead: true } }
    );
    res.json({ success: true, message: 'All notifications marked as read' });
  } catch (error) {
    console.error('Mark notifications read error:', error);
    res.status(500).json({ success: false, message: 'Server error marking notifications as read' });
  }
});

// @route   PUT /api/notifications/:id/read
// @desc    Mark single notification as read
// @access  Private
router.put('/:id/read', protect, async (req, res) => {
  try {
    const notification = await Notification.findOne({
      _id: req.params.id,
      recipient: req.user.id
    });
    if (!notification) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }
    notification.isRead = true;
    await notification.save();
    res.json({ success: true, notification });
  } catch (error) {
    console.error('Mark single notification read error:', error);
    res.status(500).json({ success: false, message: 'Server error updating notification' });
  }
});

// @route   DELETE /api/notifications/:id
// @desc    Delete a notification
// @access  Private
router.delete('/:id', protect, async (req, res) => {
  try {
    await Notification.findOneAndDelete({
      _id: req.params.id,
      recipient: req.user.id
    });
    res.json({ success: true, message: 'Notification deleted' });
  } catch (error) {
    console.error('Delete notification error:', error);
    res.status(500).json({ success: false, message: 'Server error deleting notification' });
  }
});

module.exports = router;
