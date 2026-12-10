import Department from '../models/Department.js';

export const DEFAULT_DEPARTMENTS = Object.freeze([
  { name: 'Roads and Infrastructure', code: 'ROADS' },
  { name: 'Water Supply', code: 'WATER' },
  { name: 'Sanitation and Waste Management', code: 'SANITATION' },
  { name: 'Electricity', code: 'ELECTRICITY' },
  { name: 'Public Health', code: 'HEALTH' },
  { name: 'Street Lighting', code: 'LIGHTING' },
  { name: 'Parks and Public Spaces', code: 'PARKS' },
  { name: 'Traffic and Transportation', code: 'TRAFFIC' }
]);

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function ensureDefaultDepartments(DepartmentModel = Department) {
  let created = 0;
  let existing = 0;

  for (const department of DEFAULT_DEPARTMENTS) {
    const identity = {
      $or: [
        { name: { $regex: `^${escapeRegex(department.name)}$`, $options: 'i' } },
        { code: { $regex: `^${escapeRegex(department.code)}$`, $options: 'i' } }
      ]
    };

    if (await DepartmentModel.findOne(identity)) {
      existing += 1;
      continue;
    }

    try {
      await DepartmentModel.create(department);
      created += 1;
    } catch (error) {
      if (error.code !== 11000 || !(await DepartmentModel.findOne(identity))) {
        throw error;
      }
      existing += 1;
    }
  }

  return { created, existing };
}
