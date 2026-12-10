import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import User from '../models/User.js';
import { normalizeRole } from '../roleRules.js';

export async function requireAuth(req, res, next) {
  const token = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'Authentication required.' });

  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    if (typeof claims.id !== 'string' || !mongoose.isValidObjectId(claims.id)) {
      return res.status(401).json({ message: 'Session is invalid or expired.' });
    }

    const user = await User.findById(claims.id)
      .select('role department isActive')
      .populate('department', 'code');
    if (!user) {
      return res.status(401).json({ message: 'Session is invalid or expired.' });
    }
    if (user.isActive === false) {
      return res.status(403).json({ message: 'This account has been deactivated.' });
    }

    const role = normalizeRole(user.role);
    if (!role) {
      return res.status(403).json({ message: 'This account has no valid application role.' });
    }

    req.user = {
      id: user._id.toString(),
      role,
      department: user.department?._id?.toString() || null,
      departmentCode: user.department?.code || null
    };
    return next();
  } catch (error) {
    if (error instanceof jwt.JsonWebTokenError) {
      return res.status(401).json({ message: 'Session is invalid or expired.' });
    }
    return next(error);
  }
}

export function requireRoles(...roles) {
  if (roles.length === 0) {
    throw new Error('requireRoles must receive at least one role.');
  }

  const allowedRoles = roles.map(normalizeRole);
  if (allowedRoles.some(role => !role)) {
    throw new Error('requireRoles received an unknown role.');
  }

  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ message: 'Authentication required.' });
    }
    if (!allowedRoles.includes(normalizeRole(req.user.role))) {
      return res.status(403).json({ message: 'You do not have permission to access this resource.' });
    }
    return next();
  };
}
