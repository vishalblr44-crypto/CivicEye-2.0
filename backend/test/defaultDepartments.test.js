import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_DEPARTMENTS, ensureDefaultDepartments } from '../services/defaultDepartments.js';

function createDepartmentModel(records = []) {
  return {
    records,
    async findOne({ $or }) {
      return this.records.find(record => $or.some(condition => {
        const [field, matcher] = Object.entries(condition)[0];
        return new RegExp(matcher.$regex, matcher.$options).test(record[field]);
      })) || null;
    },
    async create(department) {
      const record = { ...department, isActive: true, _id: String(this.records.length + 1) };
      this.records.push(record);
      return record;
    }
  };
}

test('default departments are created once without overwriting existing departments', async () => {
  const preserved = {
    name: 'Roads and Infrastructure',
    code: 'CUSTOM-ROADS',
    isActive: false,
    description: 'Configured by an administrator'
  };
  const DepartmentModel = createDepartmentModel([preserved]);

  const firstRun = await ensureDefaultDepartments(DepartmentModel);
  const secondRun = await ensureDefaultDepartments(DepartmentModel);

  assert.equal(firstRun.created, DEFAULT_DEPARTMENTS.length - 1);
  assert.equal(firstRun.existing, 1);
  assert.equal(secondRun.created, 0);
  assert.equal(secondRun.existing, DEFAULT_DEPARTMENTS.length);
  assert.equal(DepartmentModel.records.length, DEFAULT_DEPARTMENTS.length);
  assert.equal(DepartmentModel.records[0].isActive, false);
  assert.equal(DepartmentModel.records[0].description, 'Configured by an administrator');
});
