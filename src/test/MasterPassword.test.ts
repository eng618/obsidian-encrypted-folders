import {
  describePasswordKind,
  isMasterPasswordRecord,
  sanitizePasswordLabel,
  validateCustomPasswordLabel,
} from '../models/PasswordManagement';
import { sanitizeSettings } from '../models/Settings';

describe('PasswordManagement helpers', () => {
  test('sanitizePasswordLabel trims and caps length', () => {
    expect(sanitizePasswordLabel(undefined)).toBeUndefined();
    expect(sanitizePasswordLabel('   ')).toBeUndefined();
    expect(sanitizePasswordLabel('  Banking   docs ')).toBe('Banking docs');
    expect(sanitizePasswordLabel('x'.repeat(200))).toHaveLength(80);
  });

  test('validateCustomPasswordLabel requires a title', () => {
    expect(() => validateCustomPasswordLabel(undefined)).toThrow(/title/i);
    expect(() => validateCustomPasswordLabel('  ')).toThrow(/title/i);
    expect(validateCustomPasswordLabel('Banking')).toBe('Banking');
  });

  test('describePasswordKind is explicit', () => {
    expect(describePasswordKind('master', undefined)).toBe('Master password');
    expect(describePasswordKind('custom', 'Banking')).toBe('Custom password — "Banking"');
    expect(describePasswordKind(undefined, undefined)).toBe('Custom password');
  });

  test('sanitizeSettings drops corrupt master records', () => {
    expect(sanitizeSettings({ masterPassword: { bogus: true } as any }).masterPassword).toBeNull();
    expect(sanitizeSettings(null).masterPassword).toBeUndefined();
  });

  test('isMasterPasswordRecord accepts records with mac', () => {
    expect(
      isMasterPasswordRecord({
        salt: 'c2FsdA==',
        verifier: 'dmVyaWZpcmVy',
        verifierIV: 'aXY=',
        iterations: 600000,
        recoverySalt: 'cmVjb3ZlcnlTYWx0',
        recoveryVerifier: 'cmVjb3ZlcnlWZXJpZmllcg==',
        recoveryVerifierIV: 'aXY=',
        recoveryKeyEnvelope: 'cmVjb3ZlcktleUVudmVsb3Bl',
        recoveryKeyEnvelopeIV: 'aXY=',
        mac: 'bWFj',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    ).toBe(true);
  });

  test('isMasterPasswordRecord rejects records with empty mac', () => {
    expect(
      isMasterPasswordRecord({
        salt: 'c2FsdA==',
        verifier: 'dmVyaWZpcmVy',
        verifierIV: 'aXY=',
        iterations: 600000,
        recoverySalt: 'cmVjb3ZlcnlTYWx0',
        recoveryVerifier: 'cmVjb3ZlcnlWZXJpZmllcg==',
        recoveryVerifierIV: 'aXY=',
        recoveryKeyEnvelope: 'cmVjb3ZlcktleUVudmVsb3Bl',
        recoveryKeyEnvelopeIV: 'aXY=',
        mac: '',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    ).toBe(false);
  });

  test('isMasterPasswordRecord accepts legacy records without mac', () => {
    expect(
      isMasterPasswordRecord({
        salt: 'c2FsdA==',
        verifier: 'dmVyaWZpcmVy',
        verifierIV: 'aXY=',
        iterations: 600000,
        recoverySalt: 'cmVjb3ZlcnlTYWx0',
        recoveryVerifier: 'cmVjb3ZlcnlWZXJpZmllcg==',
        recoveryVerifierIV: 'aXY=',
        recoveryKeyEnvelope: 'cmVjb3ZlcktleUVudmVsb3Bl',
        recoveryKeyEnvelopeIV: 'aXY=',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }),
    ).toBe(true);
  });
});
