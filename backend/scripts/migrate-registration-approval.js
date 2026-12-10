import 'dotenv/config';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { connectDB } from '../config/db.js';
import Department from '../models/Department.js';
import Officer from '../models/Officer.js';
import User from '../models/User.js';

const apply = process.argv.includes('--apply');
const backendDirectory = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

async function migrateRegistrationStatus() {
  await connectDB();

  const legacyQuery = {
    role: { $in: ['COMPLAINT_OFFICER', 'officer'] },
    approvalStatus: { $in: ['PENDING', 'REJECTED'] },
    isActive: false
  };
  const allLegacyQuery = { approvalStatus: { $exists: true } };
  const officers = await User.find({
    role: { $in: ['COMPLAINT_OFFICER', 'officer'] },
    department: { $ne: null }
  }).select('_id department').lean();
  const existingOfficerIds = new Set(
    (await Officer.distinct('user', { user: { $in: officers.map(officer => officer._id) } }))
      .map(id => id.toString())
  );
  const missingOfficerProfiles = officers.filter(officer => !existingOfficerIds.has(officer._id.toString()));
  const departmentIds = [...new Set(missingOfficerProfiles.map(officer => officer.department.toString()))];
  const validDepartments = await Department.distinct('_id', { _id: { $in: departmentIds } });
  const validDepartmentIds = new Set(validDepartments.map(id => id.toString()));
  const profilesToCreate = missingOfficerProfiles.filter(officer => validDepartmentIds.has(officer.department.toString()));
  const reactivationCount = await User.collection.countDocuments(legacyQuery);
  const legacyStatusCount = await User.collection.countDocuments(allLegacyQuery);

  console.log(JSON.stringify({
    mode: apply ? 'apply' : 'dry-run',
    accountsToReactivate: reactivationCount,
    legacyStatusesToRemove: legacyStatusCount,
    officerProfilesToCreate: profilesToCreate.length
  }, null, 2));

  if (!apply) return;

  const backup = await User.collection.find(allLegacyQuery, {
    projection: { _id: 1, role: 1, isActive: 1, approvalStatus: 1 }
  }).toArray();
  const backupPath = path.join(
    backendDirectory,
    `registration-approval-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
  );
  await writeFile(backupPath, `${JSON.stringify(backup, null, 2)}\n`, { flag: 'wx' });

  const reactivated = await User.collection.updateMany(legacyQuery, {
    $set: { isActive: true },
    $unset: { approvalStatus: '' }
  });
  const cleared = await User.collection.updateMany(allLegacyQuery, {
    $unset: { approvalStatus: '' }
  });
  let createdOfficerProfiles = 0;
  for (const officer of profilesToCreate) {
    const result = await Officer.updateOne(
      { user: officer._id },
      { $setOnInsert: { user: officer._id, department: officer.department, title: 'Complaint Officer' } },
      { upsert: true }
    );
    if (result.upsertedCount) createdOfficerProfiles += 1;
  }

  console.log(JSON.stringify({
    reactivated: reactivated.modifiedCount,
    legacyStatusesRemoved: reactivated.modifiedCount + cleared.modifiedCount,
    officerProfilesCreated: createdOfficerProfiles,
    backupPath
  }, null, 2));
}

migrateRegistrationStatus()
  .catch(error => {
    console.error(`Registration migration failed: ${error.name || 'Error'}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    const mongoose = await import('mongoose');
    await mongoose.default.disconnect();
  });
