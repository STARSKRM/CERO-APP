# Security Specification & Invariants — Cero

## 1. Data Invariants
1. Every `/users/{userId}` document may only be read, created, updated, or deleted by the authenticated owner whose `request.auth.uid == userId` and `email_verified == true`.
2. Every `/companions/{companionId}` document MUST store `ownerId == request.auth.uid`. `ownerId`, `seed`, and `createdAt` are immutable after creation.
3. Every subcollection document under `/companions/{companionId}/(lexicon|memories|messages|tasks)/{docId}` MUST validate parent ownership via `get(/databases/$(database)/documents/companions/$(companionId)).data.ownerId == request.auth.uid` AND enforce `incoming().ownerId == request.auth.uid`.
4. All timestamps (`createdAt`, `updatedAt`) MUST equal `request.time`.
5. All string fields enforce bounded `.size()` limits; bounded arrays (`traits <= 12`, `unlockedTasks <= 20`) validate size and element types.
6. All document path IDs (`userId`, `companionId`, `wordId`, `memoryId`, `messageId`, `taskId`) enforce `isValidId(id)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars).

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read on `/companions/comp_1` -> PERMISSION_DENIED.
2. Cross-user read on `/companions/other_user_comp` -> PERMISSION_DENIED.
3. Cross-user list query without `ownerId == uid` filter -> PERMISSION_DENIED.
4. Companion create with spoofed `ownerId: "victim_uid"` -> PERMISSION_DENIED.
5. Companion create with shadow ghost field `isVerified: true` -> PERMISSION_DENIED.
6. Companion update trying to mutate immutable `ownerId` or `seed` -> PERMISSION_DENIED.
7. Companion update with spoofed client `updatedAt` != `request.time` -> PERMISSION_DENIED.
8. Companion create with oversized 2KB `companionId` path poisoning -> PERMISSION_DENIED.
9. Companion update with `traits` array > 12 items -> PERMISSION_DENIED.
10. Subcollection create under another user's `companionId` (orphaned/hijacked write) -> PERMISSION_DENIED.
11. Unverified email account (`email_verified: false`) attempting write -> PERMISSION_DENIED.
12. `users/{userId}` create with `uid` mismatching `userId` -> PERMISSION_DENIED.
