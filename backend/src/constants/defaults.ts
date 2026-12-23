/**
 * SAMPLE DATA ONLY. These schedules must be verified by a veterinarian before being presented as correct (see PRD section 14).
 */

export const DEFAULT_EXPENSE_CATEGORIES = [
  { name: 'Labour', isSystem: true },
  { name: 'Livestock purchase' },
  { name: 'Seed' },
  { name: 'Veterinary' },
  { name: 'Transport' },
  { name: 'Utilities' },
  { name: 'Repairs and maintenance' },
  { name: 'Other' },
] as const;

export const DEFAULT_VACCINATION_TEMPLATES = [
  {
    livestockType: 'BROILER',
    name: 'Broiler sample schedule',
    description: 'Sample schedule. Confirm with a vet before use.',
    isSample: true,
    items: [
      {
        vaccineName: "Marek's disease",
        ageInDays: 1,
        description: 'Usually given at the hatchery.',
      },
      { vaccineName: 'Newcastle disease, Lasota or B1', ageInDays: 7 },
      { vaccineName: 'Gumboro, IBD', ageInDays: 14 },
      { vaccineName: 'Newcastle booster, Lasota', ageInDays: 21 },
      { vaccineName: 'Gumboro booster', ageInDays: 28 },
    ],
  },
  {
    livestockType: 'LAYER',
    name: 'Layer sample schedule',
    description: 'Sample schedule. Confirm with a vet before use.',
    isSample: true,
    items: [
      { vaccineName: "Marek's disease", ageInDays: 1 },
      {
        vaccineName: 'Newcastle disease + infectious bronchitis',
        ageInDays: 7,
      },
      { vaccineName: 'Gumboro, IBD', ageInDays: 14 },
      { vaccineName: 'Newcastle booster, Lasota', ageInDays: 21 },
      { vaccineName: 'Gumboro booster', ageInDays: 28 },
      { vaccineName: 'Fowl pox', ageInDays: 42 },
      { vaccineName: 'Newcastle booster', ageInDays: 56 },
      {
        vaccineName: 'Newcastle + infectious bronchitis + egg drop syndrome inactivated',
        ageInDays: 112,
      },
    ],
  },
] as const;
