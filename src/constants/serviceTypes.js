export const serviceTypes = [
  'Tuning',
  'Regulation',
  'Voicing',
  'Repair',
  'Newly Unboxed',
  'Newly Received',
  'Sold Piano',
  'C&A Rental',
  'Event Prep',
  'Selection Prep',
  'Case Repair',
  'Case Cleaning',
  'Initial Tuning',
  'Initial Prep',
  'Initial Case Prep',
  'Sold Tuning',
  'Sold Prep',
  'Sold Case Prep',
  'Other',
];

export const defaultServiceTypeSettings = [
  { name: 'Tuning', category: 'Tech', isTuning: true, triggerMultiple: false, triggers: [] },
  { name: 'Regulation', category: 'Tech', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Voicing', category: 'Tech', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Repair', category: 'Tech', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Newly Unboxed', category: 'Other', isTuning: false, triggerMultiple: true, triggers: ['Initial Tuning', 'Initial Prep'] },
  { name: 'Newly Received', category: 'Other', isTuning: false, triggerMultiple: true, triggers: ['Initial Tuning', 'Initial Prep', 'Initial Case Prep'] },
  { name: 'Sold Piano', category: 'Other', isTuning: false, triggerMultiple: true, triggers: ['Sold Tuning', 'Sold Prep', 'Sold Case Prep'] },
  { name: 'C&A Rental', category: 'Other', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Event Prep', category: 'Tech', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Selection Prep', category: 'Tech', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Case Repair', category: 'Case', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Case Cleaning', category: 'Case', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Initial Tuning', category: 'Tech', isTuning: true, triggerMultiple: false, triggers: [] },
  { name: 'Initial Prep', category: 'Tech', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Initial Case Prep', category: 'Case', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Sold Tuning', category: 'Tech', isTuning: true, triggerMultiple: false, triggers: [] },
  { name: 'Sold Prep', category: 'Tech', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Sold Case Prep', category: 'Case', isTuning: false, triggerMultiple: false, triggers: [] },
  { name: 'Other', category: 'Other', isTuning: false, triggerMultiple: false, triggers: [] },
];

/**
 * Resolve tuning behavior consistently for request actions.
 * An explicit tuning flag or configured tuning type wins; the legacy
 * "Tuning" label is only a fallback when no settings have been configured.
 */
export function isTuningService(ticket, serviceTypeSettings = []) {
  if (ticket?.isTuning === true) return true;

  const serviceType = String(ticket?.serviceType || '');
  const setting = serviceTypeSettings.find((item) => item.name === serviceType);
  if (setting) return setting.isTuning === true;

  return serviceType === 'Tuning' && serviceTypeSettings.length === 0;
}
