import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultServiceTypeSettings, isTuningService } from '../src/constants/serviceTypes.js';

test('configured tuning types are recognized', () => {
  assert.equal(isTuningService({ serviceType: 'Initial Tuning' }, defaultServiceTypeSettings), true);
  assert.equal(isTuningService({ serviceType: 'Sold Tuning' }, defaultServiceTypeSettings), true);
});

test('configured non-tuning types do not update tuning dates', () => {
  assert.equal(isTuningService({ serviceType: 'Regulation' }, defaultServiceTypeSettings), false);
  assert.equal(isTuningService({ serviceType: 'Newly Unboxed' }, defaultServiceTypeSettings), false);
});

test('custom service types honor their configured tuning flag', () => {
  const settings = [{ name: 'Custom Service', isTuning: true }];
  assert.equal(isTuningService({ serviceType: 'Custom Service' }, settings), true);
  assert.equal(isTuningService({ serviceType: 'Custom Service' }, [{ name: 'Custom Service', isTuning: false }]), false);
});

test('explicit tuning flag takes precedence and legacy Tuning label remains a fallback', () => {
  assert.equal(isTuningService({ serviceType: 'Regulation', isTuning: true }, defaultServiceTypeSettings), true);
  assert.equal(isTuningService({ serviceType: 'Tuning' }, []), true);
  assert.equal(isTuningService({ serviceType: 'Unknown' }, []), false);
  assert.equal(isTuningService({ serviceType: 'Tuning' }, [{ name: 'Regulation', isTuning: false }]), false);
});

test('default multiple-trigger service types only create their configured children', () => {
  const newlyUnboxed = defaultServiceTypeSettings.find((item) => item.name === 'Newly Unboxed');
  const soldPiano = defaultServiceTypeSettings.find((item) => item.name === 'Sold Piano');
  assert.deepEqual(newlyUnboxed.triggers, ['Initial Tuning', 'Initial Prep']);
  assert.deepEqual(soldPiano.triggers, ['Sold Tuning', 'Sold Prep', 'Sold Case Prep']);
});
