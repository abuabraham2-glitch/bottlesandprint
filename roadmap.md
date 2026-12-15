# Tasks

- [x] Add thread reminder controls, reminder lists, and matching inbox/sidebar dormancy.
- [x] Verify reminder helpers, send/archive safety, and desktop/mobile preview (71 tests passed; simulated writes only; live no-reminder counts both remain 87).

- [x] Apply the uploaded email hooks and inbox tab sources without changing other email logic.
- [x] Verify query behavior and the signed-in inbox tab flow (three tests passed; Archive and Spam loaded on demand).
- [x] Add the display-only Needs My Reply bucket rail without changing other inbox behavior.
- [x] Verify bucket normalization, filtering, selection reset, and desktop/mobile layout (5 tests passed; signed-in flow verified with 85 threads).

- [x] Return due reminder threads to Needs My Reply as "Follow up today" follow-ups, using the latest open message, opening with an empty reply, listed first and once.
- [x] Verify follow-up return behavior (82 tests passed in local and UTC time zones; tsc clean; user confirmed in the live inbox).
- [x] Add Move back to inbox for resolved threads and the three requested inbox header tooltips.
- [x] Verify the un-archive updates and tooltip presentation without changing other inbox behavior (TypeScript/build clean; intercepted thread updates; desktop/mobile tooltips; no real writes).