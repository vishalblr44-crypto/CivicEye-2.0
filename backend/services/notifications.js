import User from '../models/User.js';
import Notification from '../models/Notification.js';
import { normalizeRole } from '../roleRules.js';
import { recordSystemEvent } from './systemEvents.js';

const roleAliases = {
  CITIZEN: ['CITIZEN', 'citizen'],
  COMPLAINT_OFFICER: ['COMPLAINT_OFFICER', 'officer'],
  SUPER_ADMIN: ['SUPER_ADMIN']
};

function notificationDto(notification) {
  return {
    id: notification._id.toString(),
    type: notification.type,
    title: notification.title,
    body: notification.body,
    complaint: notification.complaint?.toString() || null,
    readAt: notification.readAt,
    createdAt: notification.createdAt
  };
}

export async function notifyUsers({
  req,
  recipients,
  type,
  title,
  body,
  complaint = null,
  eventKey
}) {
  const io = req.app.get('io');
  try {
    const notifications = await Promise.all(recipients.map(async recipient => {
      const key = `${eventKey}:${recipient._id.toString()}`;
      const notification = await Notification.findOneAndUpdate(
        { eventKey: key },
        {
          $setOnInsert: {
            eventKey: key,
            recipient: recipient._id,
            type,
            title,
            body,
            complaint,
            readAt: null
          }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
      const dto = notificationDto(notification);
      io?.to(`user:${recipient._id.toString()}`).emit('notification', dto);
      return notification;
    }));
    return notifications;
  } catch (error) {
    await recordSystemEvent({
      category: 'notification',
      event: 'notification.delivery.error',
      method: 'INTERNAL',
      path: '/api/notifications',
      statusCode: 500,
      errorType: error.name || 'Error',
      severity: 'error'
    });
    throw error;
  }
}

export async function notifyRoles(options) {
  const normalizedRoles = [...new Set(options.roles.map(normalizeRole))];
  if (normalizedRoles.includes(null)) throw new Error('Notification target role is invalid.');
  const dbRoles = normalizedRoles.flatMap(role => roleAliases[role]);
  const recipients = await User.find({
    role: { $in: dbRoles },
    isActive: { $ne: false }
  }).select('_id role');
  return notifyUsers({ ...options, recipients });
}

export async function notifyUser(options) {
  const recipients = await User.find({
    _id: options.userId,
    isActive: { $ne: false }
  }).select('_id role');
  return notifyUsers({ ...options, recipients });
}

export { notificationDto };
