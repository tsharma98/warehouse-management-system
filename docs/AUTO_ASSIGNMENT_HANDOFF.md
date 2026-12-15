# AUTO-01/02 handoff

Experimental extension from assessment baseline `f4fbd7dbb1d1a894cc460689d0a01ddf5e29d854`; implementation and verification in progress. Assessment remains frozen.

Local isolation: Docker project `wms-auto-assignment`, PostgreSQL port 55521, API 3251, Vite 5251 (if used), browser tests 3151. Separate container/volume and database URLs; never source another worktree's .env.

Migration `AutoAssignment1797811200001` adds warehouse assignment mode/version and membership auto-availability/version. Defaults MANUAL/false. No new tables, dependencies, task types, inventory or replenishment policies. Shared files: migration index, command runner optional hook, app composition, contract index and manager Tasks page. D-048 numbering and migration index need reconciliation with replenishment.

See REQUIREMENTS AUTO-01/02, ARCHITECTURE AUTO-01/02 and D-048. Full API, provider contract, demo and executed results will be recorded here before delivery.
