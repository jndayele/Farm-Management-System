import { describe, expect, it } from 'vitest';
import {
  DEFAULT_EXPENSE_CATEGORIES,
  DEFAULT_VACCINATION_TEMPLATES,
} from '../../../src/constants/defaults.js';

describe('default data constants', () => {
  it('includes eight expense categories with Labour as the only system category', () => {
    expect(DEFAULT_EXPENSE_CATEGORIES).toHaveLength(8);
    expect(DEFAULT_EXPENSE_CATEGORIES.map((category) => category.name)).toEqual([
      'Labour',
      'Livestock purchase',
      'Seed',
      'Veterinary',
      'Transport',
      'Utilities',
      'Repairs and maintenance',
      'Other',
    ]);

    const systemCategories = DEFAULT_EXPENSE_CATEGORIES.filter(
      (category) => 'isSystem' in category && category.isSystem,
    );
    expect(systemCategories.map((category) => category.name)).toEqual(['Labour']);
  });

  it('has unique expense category names case-insensitively', () => {
    const names = DEFAULT_EXPENSE_CATEGORIES.map((category) => category.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
  });

  it('defines two clearly labelled sample vaccination templates', () => {
    expect(DEFAULT_VACCINATION_TEMPLATES).toHaveLength(2);

    for (const template of DEFAULT_VACCINATION_TEMPLATES) {
      expect(template.isSample).toBe(true);
      expect(template.description.toLowerCase()).toContain('sample');
      expect(template.description.toLowerCase()).toContain('vet');
      expect(template.items.length).toBeGreaterThan(0);
    }

    expect(DEFAULT_VACCINATION_TEMPLATES.map((template) => template.name)).toEqual([
      'Broiler sample schedule',
      'Layer sample schedule',
    ]);
    expect(DEFAULT_VACCINATION_TEMPLATES.map((template) => template.livestockType)).toEqual([
      'BROILER',
      'LAYER',
    ]);
  });

  it('has valid, unique and age-sorted items in each vaccination template', () => {
    for (const template of DEFAULT_VACCINATION_TEMPLATES) {
      const seen = new Set<string>();
      let previousAge = -1;

      for (const item of template.items) {
        expect(Number.isInteger(item.ageInDays)).toBe(true);
        expect(item.ageInDays).toBeGreaterThanOrEqual(0);
        expect(item.ageInDays).toBeGreaterThanOrEqual(previousAge);
        previousAge = item.ageInDays;

        const key = `${item.ageInDays}:${item.vaccineName.toLowerCase()}`;
        expect(seen.has(key), `duplicate item ${key} in ${template.name}`).toBe(false);
        seen.add(key);
      }
    }
  });

  it('has the expected number of items per template', () => {
    const broiler = DEFAULT_VACCINATION_TEMPLATES.find(
      (template) => template.livestockType === 'BROILER',
    );
    const layer = DEFAULT_VACCINATION_TEMPLATES.find(
      (template) => template.livestockType === 'LAYER',
    );

    expect(broiler?.items).toHaveLength(5);
    expect(layer?.items).toHaveLength(8);
  });
});
