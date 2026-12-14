# INV-CORE publication and policy dispositions (owner, 2026-12-14)

Preserved verbatim from the owner's message to Claude Code.

INV-CORE candidate publication authorized.

Provisionally accept D-034 pending independent validation.

Business-policy dispositions:

1. Blocked locations prohibit new putaway and new allocation. Existing physical stock and commitments remain accountable. Affected commitments require controlled operational resolution.

2. Unidentified goods must follow BP-14 and accepted clarification A. A placeholder representation is permissible only for restricted unidentified custody, with occupancy accounted for, no normal allocation, unknown-weight handling under BP-01, manager identification and atomic conversion preserving original arrival age.

3. Positive adjustments with unknown receipt age must use distinct adjustment-origin provenance. Record actual discovery time without inventing original receipt age. Expiry-controlled goods without verified mandatory metadata remain restricted. Eligible non-expiry-controlled unknown-age layers sort after known-age layers, with deterministic tie-breaking.

Record these policies explicitly. Implement any minimal INV-CORE changes required for compliance. Leave workflow-specific enforcement to the consuming slices where appropriate.

Do not expand scope.

Confirm migration ownership and frozen shared contracts in INV_CORE_CONTRACTS.md.

Run affected tests after any changes.

Commit with:
`feat(inventory): implement inventory core and warehouse master data`

Push `claude/inv-core` and create a PR targeting main.

Do not merge.

Return the candidate SHA, PR URL, affected test results and concise contract changes.
