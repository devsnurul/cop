# Phase 4 Organizations and Membership Implementation Plan

**Goal:** People can create or join an organization, and every sensitive change goes through independent approval.

**Architecture:** One approval engine. An operation registers its permission and the statements to run on approval. The final decision and those statements commit in one batch. The request keeps the exact content, which cannot change.

**Spec:** [SRS.md](../../../SRS.md), [ARCHITECTURE.md](../../../ARCHITECTURE.md) section 5, [SECURITY.md](../../../SECURITY.md) section 2

**Execution:** in one session, by the author of the plan. Each part is tested before the next starts.

## Tasks

- [x] **4A. Approval engine:** policies by amount, steps, several approvers per step, delegation, cancel, policy changes as requests
- [x] **4B. Organizations and members:** create, list, switch, settings, applications, suspend and end
- [x] **4C. Shareholders and documents:** registration, agreements, private versioned files, field visibility
- [x] **4D. Screens and the isolation test** that calls every organization endpoint as an outsider

## Rules that cannot be switched off

- The creator of a request never decides it, directly or through a delegate. A one-person organization needs a second person.
- One person counts once per request, across all steps.
- A policy change needs approval under the policy in force now.
