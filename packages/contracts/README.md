# Commerce contracts

Both UIs import browser-safe TypeScript projections from `@silver-medical/contracts`. [Commerce types](commerce.d.ts) cover products, addresses, quotes, shipments, customer orders and staff-only allocations. The staff product projection includes review metadata. Public projections expose approved fields.

Fastify registers the [checkout request schemas](checkout.mjs) for quotes and order creation. Server-side catalogue, stock and identity checks enforce business rules after the structural checks. Each feature's source and tests cover its remaining route-specific inputs.
