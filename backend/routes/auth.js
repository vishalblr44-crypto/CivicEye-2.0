
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Department from '../models/Department.js';
import Officer from '../models/Officer.js';
import User from '../models/User.js';
import { requireAuth } from '../middleware/auth.js';
import { normalizeRole, USER_ROLES } from '../roleRules.js';
import { isValidSetupSecret, validateOfficerRegistration } from '../services/authRegistration.js';

const router = Router();
const INITIAL_ADMIN_SETUP_KEY = 'INITIAL_SUPER_ADMIN';

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    address: user.address || '',
    role: normalizeRole(user.role),
    department: user.department || null,
    officerId: user.officerId || null,
    isActive: user.isActive !== false,
    forcePasswordChange: Boolean(user.forcePasswordChange),
    lastLoginAt: user.lastLoginAt || null
  };
}

router.get('/departments', async (_req, res) => {
  try {
    const departments = await Department.find({ isActive: true })
      .sort({ name: 1 })
      .select('name code isActive');
    res.json({ departments });
  } catch (error) {
    console.error('Unable to load registration departments:', error);
    res.status(500).json({ message: 'Unable to load departments.' });
  }
});

router.get('/setup-status', async (_req, res) => {
  try {
    const setupConfigured = typeof process.env.ADMIN_SETUP_SECRET === 'string'
      && process.env.ADMIN_SETUP_SECRET.length >= 32;
    const adminExists = await User.exists({ role: { $in: ['SUPER_ADMIN', 'admin'] } });
    res.json({ available: setupConfigured && !adminExists });
  } catch (error) {
    console.error('Unable to check Super Admin setup status:', error);
    res.status(500).json({ message: 'Unable to check Super Admin setup.' });
  }
});

// REGISTER
router.post('/register', async (req, res) => {
  try {
    const { name, email, password } = req.body || {};

    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
      return res.status(400).json({
        message: 'Enter your full name (2 to 80 characters).'
      });
    }

    if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email.trim())) {
      return res.status(400).json({
        message: 'Enter a valid email address.'
      });
    }

    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({
        message: 'Password must contain 8 to 128 characters.'
      });
    }

    const normalizedEmail = email.toLowerCase().trim();

    if (await User.findOne({ email: normalizedEmail })) {
      return res.status(409).json({
        message: 'An account with this email already exists.'
      });
    }

    const hash = await bcrypt.hash(password, 12);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hash,
      role: 'CITIZEN',
      lastLoginAt: new Date()
    });

    const token = jwt.sign(
      {
        id: user._id.toString(),
        role: normalizeRole(user.role)
      },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.status(201).json({
      message: 'Account created successfully.',
      token,
      user: publicUser(user)
    });

  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({
        message: 'An account with this email already exists.'
      });
    }
    console.error('Unable to create citizen account.');

    res.status(500).json({
      message: 'Server error while creating account.'
    });
  }
});

router.post('/register/officer', async (req, res) => {
  const { name, officerId, departmentId, email, password } = req.body || {};
  const validationError = validateOfficerRegistration(req.body);
  if (validationError) return res.status(400).json({ message: validationError });
  if (!mongoose.isValidObjectId(departmentId)) {
    return res.status(400).json({ message: 'Choose a valid department.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  const normalizedOfficerId = officerId.trim().toUpperCase();
  let user;
  try {
    const department = await Department.findOne({ _id: departmentId, isActive: true }).select('_id');
    if (!department) return res.status(404).json({ message: 'Active department not found.' });
    user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: await bcrypt.hash(password, 12),
      role: 'COMPLAINT_OFFICER',
      officerId: normalizedOfficerId,
      department: department._id,
      isActive: true,
      lastLoginAt: new Date()
    });
    await Officer.create({
      user: user._id,
      department: department._id,
      title: 'Complaint Officer'
    });
    const token = jwt.sign(
      { id: user._id.toString(), role: normalizeRole(user.role) },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.status(201).json({
      message: 'Officer account created successfully.',
      token,
      user: publicUser(user)
    });
  } catch (error) {
    if (user) {
      await Officer.deleteOne({ user: user._id });
      await User.deleteOne({ _id: user._id });
    }
    if (error.code === 11000) {
      return res.status(409).json({ message: 'That email address or Officer ID is already registered.' });
    }
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: error.message });
    }
    console.error('Unable to create officer account.');
    res.status(500).json({ message: 'Unable to submit officer registration.' });
  }
});

router.post('/setup-admin', async (req, res) => {
  const { name, email, password, setupSecret } = req.body || {};
  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    return res.status(400).json({ message: 'Name must contain 2 to 80 characters.' });
  }
  if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email.trim())) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    return res.status(400).json({ message: 'Super Admin passwords must contain 12 to 128 characters.' });
  }
  if (!isValidSetupSecret(setupSecret, process.env.ADMIN_SETUP_SECRET)) {
    return res.status(403).json({ message: 'The Super Admin setup secret is invalid or unavailable.' });
  }

  const normalizedEmail = email.trim().toLowerCase();
  try {
    if (await User.exists({ role: { $in: ['SUPER_ADMIN', 'admin'] } })) {
      return res.status(409).json({ message: 'Initial Super Admin setup is already complete.' });
    }
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: await bcrypt.hash(password, 12),
      role: 'SUPER_ADMIN',
      isActive: true,
      setupKey: INITIAL_ADMIN_SETUP_KEY
    });
    const token = jwt.sign(
      { id: user._id.toString(), role: 'SUPER_ADMIN' },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );
    res.status(201).json({
      message: 'Super Admin account created successfully.',
      token,
      user: publicUser(user)
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'Initial Super Admin setup is already complete, or this email is in use.' });
    }
    if (error.name === 'ValidationError') {
      return res.status(400).json({ message: error.message });
    }
    console.error('Unable to complete initial Super Admin setup:', error);
    res.status(500).json({ message: 'Unable to complete Super Admin setup.' });
  }
});

// LOGIN
router.post('/login', async (req, res) => {
  try {
    const { email, password, role: requestedRole } = req.body || {};

    if (typeof email !== 'string' || typeof password !== 'string' || !password) {
      return res.status(400).json({
        message: 'Email and password are required.'
      });
    }
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      return res.status(400).json({
        message: 'Enter a valid email address.'
      });
    }
    if (!USER_ROLES.includes(requestedRole)) {
      return res.status(400).json({
        message: 'Choose a valid login type.'
      });
    }

    const user = await User.findOne({
      email: email.trim().toLowerCase()
    }).select('+password');

    if (!user || typeof user.password !== 'string' || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({
        message: 'Incorrect email or password.'
      });
    }
    if (user.isActive === false) {
      return res.status(403).json({
        message: 'This account has been deactivated.'
      });
    }
    const accountRole = normalizeRole(user.role);
    if (!accountRole) {
      return res.status(403).json({
        message: 'This account has no valid application role. Contact the system owner.'
      });
    }
    if (requestedRole !== accountRole) {
      return res.status(403).json({
        message: `This account is not registered as a ${requestedRole === 'SUPER_ADMIN' ? 'Super Admin' : requestedRole === 'COMPLAINT_OFFICER' ? 'Complaint Officer' : 'Citizen'} account.`
      });
    }

    const loginTimestamp = new Date();
    await User.updateOne({ _id: user._id }, { $set: { lastLoginAt: loginTimestamp } });
    user.lastLoginAt = loginTimestamp;
    const token = jwt.sign(
      {
        id: user._id.toString(),
        role: accountRole
      },
      process.env.JWT_SECRET,
      { expiresIn: '8h' }
    );

    res.json({
      token,
      user: publicUser(user)
    });

  } catch (err) {
    console.error('Unable to sign in.');

    res.status(500).json({
      message: 'Server error while signing in.'
    });
  }
});

// GET CURRENT USER PROFILE
router.get('/me', requireAuth, async (req, res) => {
  try {
    const user = await User.findById(req.user.id)
      .select('name email phone address role department officerId isActive forcePasswordChange lastLoginAt');

    if (!user) {
      return res.status(404).json({
        message: 'User not found.'
      });
    }

    res.json({
      user: publicUser(user)
    });

  } catch (err) {
    console.error(err);

    res.status(500).json({
      message: 'Unable to load profile.'
    });
  }
});

// UPDATE CURRENT USER PROFILE
router.patch('/me', requireAuth, async (req, res) => {
  try {
    const { name, email, phone, address } = req.body;

    // Only allow these four profile fields to be updated.
    if (
      name === undefined &&
      email === undefined &&
      phone === undefined &&
      address === undefined
    ) {
      return res.status(400).json({
        message: 'No profile changes were provided.'
      });
    }

    const updates = {};

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length < 2) {
        return res.status(400).json({
          message: 'Name must contain at least 2 characters.'
        });
      }

      if (name.trim().length > 80) {
        return res.status(400).json({
          message: 'Name cannot exceed 80 characters.'
        });
      }

      updates.name = name.trim();
    }

    if (email !== undefined) {
      if (
        typeof email !== 'string' ||
        !/^\S+@\S+\.\S+$/.test(email.trim())
      ) {
        return res.status(400).json({
          message: 'Enter a valid email address.'
        });
      }

      const normalizedEmail = email.toLowerCase().trim();

      const existingUser = await User.findOne({
        email: normalizedEmail,
        _id: { $ne: req.user.id }
      });

      if (existingUser) {
        return res.status(409).json({
          message: 'This email address is already registered.'
        });
      }

      updates.email = normalizedEmail;
    }

    if (phone !== undefined) {
      if (typeof phone !== 'string' || phone.length > 20) {
        return res.status(400).json({
          message: 'Enter a valid phone number.'
        });
      }

      const digits = phone.replace(/\D/g, '');

      if (phone.trim() && (digits.length < 7 || digits.length > 15)) {
        return res.status(400).json({
          message: 'Phone number must contain 7 to 15 digits.'
        });
      }

      updates.phone = phone.trim();
    }

    if (address !== undefined) {
      if (typeof address !== 'string' || address.trim().length > 240) {
        return res.status(400).json({
          message: 'Address cannot exceed 240 characters.'
        });
      }

      updates.address = address.trim();
    }

    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({
        message: 'User not found.'
      });
    }

    Object.assign(user, updates);

    await user.save();

    res.json({
      message: 'Profile updated successfully.',
      user: publicUser(user)
    });

  } catch (err) {
    console.error(err);

    if (err.code === 11000) {
      return res.status(409).json({
        message: 'This email address is already registered.'
      });
    }

    if (err.name === 'ValidationError') {
      return res.status(400).json({
        message: err.message
      });
    }

    res.status(500).json({
      message: 'Unable to update profile.'
    });
  }
});

export default router;
