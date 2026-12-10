import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import User from '../models/User.js';

async function bootstrapAdmin() {
  const { MONGODB_URI, BOOTSTRAP_ADMIN_NAME, BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD } = process.env;
  if (!MONGODB_URI) throw new Error('MONGODB_URI must be configured.');
  if (!BOOTSTRAP_ADMIN_NAME?.trim()) throw new Error('BOOTSTRAP_ADMIN_NAME must be configured.');
  if (!BOOTSTRAP_ADMIN_EMAIL?.trim()) throw new Error('BOOTSTRAP_ADMIN_EMAIL must be configured.');
  if (!BOOTSTRAP_ADMIN_PASSWORD || BOOTSTRAP_ADMIN_PASSWORD.length < 16) {
    throw new Error('BOOTSTRAP_ADMIN_PASSWORD must contain at least 16 characters.');
  }

  const email = BOOTSTRAP_ADMIN_EMAIL.toLowerCase().trim();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error('BOOTSTRAP_ADMIN_EMAIL must be valid.');

  await mongoose.connect(MONGODB_URI);
  try {
    if (await User.exists({ role: 'SUPER_ADMIN' })) {
      throw new Error('An admin already exists; bootstrap is only for the initial admin.');
    }
    const password = await bcrypt.hash(BOOTSTRAP_ADMIN_PASSWORD, 12);
    const legacyAdmins = await User.find({ role: 'admin' }).select('_id email');
    const existingAccount = await User.findOne({ email });
    if (existingAccount) {
      if (existingAccount.role !== 'admin' || legacyAdmins.length !== 1 || !legacyAdmins[0]._id.equals(existingAccount._id)) {
        throw new Error('That email already belongs to an account, or legacy admin accounts are ambiguous. No account was changed.');
      }
      existingAccount.name = BOOTSTRAP_ADMIN_NAME.trim();
      existingAccount.password = password;
      existingAccount.role = 'SUPER_ADMIN';
      existingAccount.isActive = true;
      existingAccount.setupKey = 'INITIAL_SUPER_ADMIN';
      await existingAccount.save();
    } else {
      if (legacyAdmins.length) {
        throw new Error('Legacy admin accounts exist. Bootstrap using the designated admin email to promote exactly one account.');
      }
      await User.create({
        name: BOOTSTRAP_ADMIN_NAME.trim(),
        email,
        password,
        role: 'SUPER_ADMIN',
        setupKey: 'INITIAL_SUPER_ADMIN'
      });
    }

    console.log('Designated super-admin account is ready. Remove the bootstrap credentials from the environment.');
  } finally {
    await mongoose.disconnect();
  }
}

bootstrapAdmin().catch(error => {
  console.error(`Admin bootstrap failed: ${error.message}`);
  process.exitCode = 1;
});
