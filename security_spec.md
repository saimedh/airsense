# AirSense Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document in `/users/{userId}` and `/users/{userId}/members/{memberId}` is strictly private to the authenticated user whose `request.auth.uid == userId` and `request.auth.token.email_verified == true`.
2. **Master Gate Relational Sync**: A `HouseholdMember` document under `/users/{userId}/members/{memberId}` can only be created or updated if the parent `/users/{userId}` document exists and its `ownerId == request.auth.uid`.
3. **Immutable Identity & Timestamps**: `ownerId` and `createdAt` can never change after creation; `createdAt` on create and `updatedAt` on create/update must equal server `request.time`.
4. **Strict Schema & Bounds**: Unknown shadow fields are rejected (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update). All string fields enforce `.size()` bounds; `alertThreshold` is bounded to `50..350`; `healthProfile` and `activity` are restricted to strict enums; all document IDs satisfy `isValidId()`.
5. **Query-Enforced Listing**: `allow list` on `/users/{userId}/members` explicitly checks `resource.data.ownerId == request.auth.uid` and `userId == request.auth.uid` without delegating filtering to the client.

## 2. The Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Read**: `GET /users/uid_a/members/mem_1` with `auth = null`.
2. **Unverified Email Write**: `CREATE /users/uid_a` with `auth.uid = 'uid_a'`, `email_verified = false`.
3. **Cross-Tenant Read (PII/Profile Leak)**: `GET /users/uid_a/members/mem_1` with `auth.uid = 'uid_b'`.
4. **Cross-Tenant List**: `LIST /users/uid_a/members` with `auth.uid = 'uid_b'`.
5. **Identity Spoofing on Create**: `CREATE /users/uid_a/members/mem_1` with `ownerId: 'uid_b'`.
6. **Orphaned Subcollection Create (Master Gate Bypass)**: `CREATE /users/uid_a/members/mem_1` when `/users/uid_a` does not exist.
7. **Shadow Field Injection**: `CREATE /users/uid_a/members/mem_1` adding ghost field `isAdmin: true`.
8. **Immutable Field Tampering**: `UPDATE /users/uid_a/members/mem_1` modifying `ownerId` or `createdAt`.
9. **Client Timestamp Forgery**: `CREATE /users/uid_a/members/mem_1` with backdated `createdAt != request.time`.
10. **Value Poisoning on Update**: `UPDATE /users/uid_a/members/mem_1` setting `alertThreshold: 9999` or `healthProfile: 'invalid_role'`.
11. **ID Poisoning / Denial of Wallet**: `CREATE /users/uid_a/members/<200-char-invalid-id>` or `name` > 60 chars.
12. **Blanket Root Write**: `WRITE /arbitrary_collection/doc_1` (caught by default-deny `/{document=**}`).
