import { describe, expect, it } from 'vitest';
import {
  FEATURE_FLAGS,
  FEATURE_FLAG_KEYS,
  featureFlagDefaults,
  flagForEntitlement,
  isFeatureFlagKey,
} from './feature-flags.js';

describe('feature flag registry', () => {
  it('keys every entry by its own key field', () => {
    for (const key of FEATURE_FLAG_KEYS) {
      expect(FEATURE_FLAGS[key].key).toBe(key);
    }
  });

  // Every other case iterates FEATURE_FLAG_KEYS, so a flag added to the record
  // and forgotten here would be silently untested and never rendered.
  it('lists exactly the keys the record holds', () => {
    expect([...FEATURE_FLAG_KEYS].sort()).toEqual(
      Object.keys(FEATURE_FLAGS).sort(),
    );
  });

  it('never maps two flags onto the same entitlement', () => {
    const seen = new Set<string>();
    for (const key of FEATURE_FLAG_KEYS) {
      const entitlement = FEATURE_FLAGS[key].entitlement;
      if (entitlement === null) continue;
      expect(seen.has(entitlement)).toBe(false);
      seen.add(entitlement);
    }
  });

  it('gives every entry a non-empty label and description', () => {
    for (const key of FEATURE_FLAG_KEYS) {
      expect(FEATURE_FLAGS[key].label.length).toBeGreaterThan(0);
      expect(FEATURE_FLAGS[key].description.length).toBeGreaterThan(0);
    }
  });

  it('defaults crews and weekly-digest off, release-notes on', () => {
    expect(featureFlagDefaults()).toEqual({
      crews: false,
      'release-notes': true,
      'weekly-digest': false,
    });
  });

  // The case above pins the values, not the shape. A flag added to the registry
  // but omitted from the defaults would leave the loader holding `undefined`.
  it('gives every registry key a default', () => {
    expect(Object.keys(featureFlagDefaults()).sort()).toEqual(
      [...FEATURE_FLAG_KEYS].sort(),
    );
  });

  // The launch animation had a flag until 2026-11-12; a leftover DB row with
  // that key must read as "not a flag", not as one.
  it('does not recognise the retired launch-animation key', () => {
    expect(isFeatureFlagKey('launch-animation')).toBe(false);
    expect(FEATURE_FLAG_KEYS).not.toContain('launch-animation');
  });

  // spotify-sync left the registry in the contract step (0125).
  it('does not recognise the retired spotify-sync key', () => {
    expect(isFeatureFlagKey('spotify-sync')).toBe(false);
    expect(FEATURE_FLAG_KEYS).not.toContain('spotify-sync');
  });

  it('reverse-looks-up a flag by the entitlement it restricts', () => {
    expect(flagForEntitlement('crews')).toBe('crews');
    expect(flagForEntitlement('watching')).toBeNull();
  });
});
