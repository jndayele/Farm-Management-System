import { describe, expect, it } from 'vitest';
import {
  API_PREFIX,
  APP_NAME,
  DEFAULT_CURRENCY,
  DEFAULT_TIMEZONE,
} from '../../../src/constants/app.js';

describe('app constants', () => {
  it('exports the expected application constants', () => {
    expect(APP_NAME).toBe('farm-management-api');
    expect(API_PREFIX).toBe('/api/v1');
    expect(DEFAULT_CURRENCY).toBe('GHS');
    expect(DEFAULT_TIMEZONE).toBe('Africa/Accra');
  });

  it('ensures API_PREFIX starts with "/" and has no trailing slash', () => {
    expect(API_PREFIX.startsWith('/')).toBe(true);
    expect(API_PREFIX.endsWith('/')).toBe(false);
  });
});
