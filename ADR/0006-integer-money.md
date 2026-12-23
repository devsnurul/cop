# ADR-0006: Money as integer poisha

Status: proposed, 2026-12-23

**Decision:** Store money as integers in minor units, calculate with `BigInt`, and send it through the API as strings. Split amounts by the largest-remainder method with a fixed tie-break.

**Alternatives**
- *Decimal library:* flexible, but adds a dependency, and D1 would have to store decimals as text that cannot be summed.

**Consequences:** D1 returns integers as JavaScript numbers, which are exact up to 9,007,199,254,740,991 poisha (about 90 trillion BDT). Repositories reject anything larger instead of rounding it.
