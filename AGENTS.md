# Architecture rules

- Load active inbox threads with full history and spam immediately, fetch archive only when its tab is enabled, and merge loaded lists by email ID so thread views can access every loaded message.
- Keep inbox bucket filtering local to the displayed Needs My Reply list; derive bucket counts from the unfiltered thread list so queries, workload totals, and other tabs remain unaffected.