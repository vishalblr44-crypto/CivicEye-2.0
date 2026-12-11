import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import { createServer } from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { connectDB } from './config/db.js';
import { createRateLimit } from './middleware/rateLimit.js';
import { createAuthRateLimit } from './middleware/authRateLimit.js';
import { ensureDefaultDepartments } from './services/defaultDepartments.js';
import { captureFailedRequests } from './services/systemEvents.js';
import User from './models/User.js';
import { normalizeRole } from './roleRules.js';
import authRoutes from './routes/auth.js';
import complaintRoutes from './routes/complaints.js';
import notificationRoutes from './routes/notifications.js';
import officerRoutes from './routes/officer.js';
import adminRoutes from './routes/admin.js';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
const httpServer = createServer(app);
const allowedOrigins = (process.env.CLIENT_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map(origin => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);
const io = new Server(httpServer, {
  cors: {
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH']
  }
});

io.use(async (socket, next) => {
  const token = socket.handshake.auth?.token;
  if (typeof token !== 'string' || !token) {
    next(new Error('Authentication required.'));
    return;
  }
  try {
    const claims = jwt.verify(token, process.env.JWT_SECRET);
    if (typeof claims.id !== 'string' || !mongoose.isValidObjectId(claims.id)) {
      next(new Error('Session is invalid or expired.'));
      return;
    }
    const user = await User.findById(claims.id).select('role department isActive');
    const role = normalizeRole(user?.role);
    if (!user || user.isActive === false || !role) {
      next(new Error('Session is invalid or expired.'));
      return;
    }
    socket.data.user = {
      id: user._id.toString(),
      role,
      department: user.department?.toString() || null
    };
    next();
  } catch {
    next(new Error('Session is invalid or expired.'));
  }
});

io.on('connection', socket => {
  const { id, role, department } = socket.data.user;
  socket.join(`user:${id}`);
  socket.join(`role:${role}`);
  if (department) socket.join(`department:${department}`);
});

app.set('io', io);
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
  if (process.env.NODE_ENV === 'production' && req.secure) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  next();
});
app.use(cors({
  origin(origin, callback) {
    const normalized = origin ? origin.replace(/\/+$/, '') : '';
    if (!origin || allowedOrigins.includes(normalized)) {
      callback(null, true);
      return;
    }
    const corsError = new Error('Origin not allowed by CORS.');
    corsError.statusCode = 403;
    callback(corsError);
  },
  optionsSuccessStatus: 204
}));
app.use('/api', captureFailedRequests);
app.use('/api', createRateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 600
}));
app.use('/api/auth', createAuthRateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 12,
  message: 'Too many sign-in or registration attempts. Please try again later.'
}));
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => {
  const database = mongoose.connection.readyState === 1 ? 'connected' : 'disconnected';
  res.status(database === 'connected' ? 200 : 503).json({
    status: database === 'connected' ? 'ok' : 'degraded',
    service: 'CivicEye API',
    database
  });
});
app.use('/api/auth', authRoutes);
app.use('/api/complaints', complaintRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/officer', officerRoutes);
app.use('/api/admin', adminRoutes);
app.use((err, _req, res, next) => {
  if (err?.statusCode === 403) {
    if (res.headersSent) return next(err);
    return res.status(403).json({ message: err.message || 'Forbidden.' });
  }
  console.error('Unhandled API error:', err.name || 'Error');
  res.locals.technicalError = err.name || 'Error';
  if (res.headersSent) return next(err);
  res.status(500).json({ message: 'Unexpected server error.' });
});

const port = process.env.PORT || 4000;
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be configured with at least 32 characters.');
}
connectDB()
  .then(() => ensureDefaultDepartments())
  .then(({ created, existing }) => {
    if (created) console.log(`Initialized ${created} default department(s).`);
    if (existing) console.log(`Preserved ${existing} existing department(s).`);
    httpServer.listen(port, () => console.log(`CivicEye API running at http://localhost:${port}`));
  })
  .catch(err => { console.error('Startup failed:', err.message); process.exit(1); });
