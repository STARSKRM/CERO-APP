// Security Rule Verification Spec for Cero Firestore Rules
// Verifies the Dirty Dozen invariants documented in security_spec.md

export const DIRTY_DOZEN_PAYLOADS = [
  { name: 'unauthenticated_read', expect: 'PERMISSION_DENIED', path: '/companions/c1', auth: null },
  { name: 'cross_user_get', expect: 'PERMISSION_DENIED', path: '/companions/c_bob', auth: { uid: 'alice', email_verified: true } },
  { name: 'blanket_list_scrape', expect: 'PERMISSION_DENIED', path: '/companions', auth: { uid: 'alice', email_verified: true } },
  { name: 'spoofed_owner_create', expect: 'PERMISSION_DENIED', path: '/companions/c1', data: { ownerId: 'bob' } },
  { name: 'shadow_ghost_field', expect: 'PERMISSION_DENIED', path: '/companions/c1', data: { isVerified: true } },
  { name: 'immutable_seed_mutation', expect: 'PERMISSION_DENIED', path: '/companions/c1', data: { seed: 'hacked' } },
  { name: 'forged_timestamp', expect: 'PERMISSION_DENIED', path: '/companions/c1', data: { updatedAt: '2020-01-01T00:00:00Z' } },
  { name: 'id_poisoning_2kb', expect: 'PERMISSION_DENIED', path: `/companions/${'a'.repeat(200)}` },
  { name: 'unbounded_traits_array', expect: 'PERMISSION_DENIED', path: '/companions/c1', data: { traits: new Array(25).fill('x') } },
  { name: 'cross_owner_subcollection_write', expect: 'PERMISSION_DENIED', path: '/companions/c_bob/lexicon/w1' },
  { name: 'unverified_email_write', expect: 'PERMISSION_DENIED', path: '/companions/c1', auth: { uid: 'alice', email_verified: false } },
  { name: 'user_uid_mismatch', expect: 'PERMISSION_DENIED', path: '/users/alice', data: { uid: 'bob' } },
];
