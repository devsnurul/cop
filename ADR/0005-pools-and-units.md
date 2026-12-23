# ADR-0005: One pool model for funds and individual investments

Status: proposed, 2026-12-23. The unit price rules depend on SRS Q1, Q8 and Q9.

**Decision:** Shareholders hold units in a pool. A pooled fund is a pool with many investments. An individual investment is a pool with one. Each investment belongs to exactly one pool, so its value never has to be split (SRS Q10). Organization shares are a separate model.

**Alternatives**
- *Separate models for funds and individual investments:* closer to the wording of the brief, but contributions, withdrawals, distributions and statements would each be written and tested twice.
- *Store ownership percentages:* easy to read, but percentages round, do not add up to 100, and lose the history.

**Consequences:** The API and screens still present funds and investments as different things. Percentages are always calculated from units.
