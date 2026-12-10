import { Router } from 'express';
import mongoose from 'mongoose';
import Notification from '../models/Notification.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res) => {
  try {
    const limit = Math.min(Math.max(Number.parseInt(req.query.limit, 10) || 30, 1), 100);
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ recipient: req.user.id })
        .sort({ createdAt: -1 })
        .limit(limit)
        .select('type title body complaint readAt createdAt'),
      Notification.countDocuments({ recipient: req.user.id, readAt: null })
    ]);
    res.json({
      notifications: notifications.map(notification => ({
        id: notification._id,
        type: notification.type,
        title: notification.title,
        body: notification.body,
        complaint: notification.complaint,
        readAt: notification.readAt,
        createdAt: notification.createdAt
      })),
      unreadCount
    });
  } catch (error) {
    console.error('Unable to load notifications:', error);
    res.status(500).json({ message: 'Unable to load notifications.' });
  }
});

router.patch('/read-all', async (req, res) => {
  try {
    await Notification.updateMany(
      { recipient: req.user.id, readAt: null },
      { $set: { readAt: new Date() } }
    );
    res.json({ message: 'Notifications marked as read.' });
  } catch (error) {
    console.error('Unable to mark notifications as read:', error);
    res.status(500).json({ message: 'Unable to mark notifications as read.' });
  }
});

router.patch('/:notificationId/read', async (req, res) => {
  if (!mongoose.isValidObjectId(req.params.notificationId)) {
    return res.status(400).json({ message: 'Notification ID is invalid.' });
  }
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.notificationId, recipient: req.user.id },
      { $set: { readAt: new Date() } },
      { new: true }
    ).select('type title body complaint readAt createdAt');
    if (!notification) return res.status(404).json({ message: 'Notification not found.' });
    res.json({ notification });
  } catch (error) {
    console.error('Unable to update notification:', error);
    res.status(500).json({ message: 'Unable to update notification.' });
  }
});

export default router;
