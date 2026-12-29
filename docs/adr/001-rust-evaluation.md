# ADR 001 · Retain a TypeScript policy gateway

Decision: keep policy evaluation in a separate TypeScript module. Next.js and Prisma can share schemas, error handling and deployment tooling. This is an application boundary inside one process. Neither a TS type nor a Rust type provides operating system isolation.

Rust offers memory safety without a tracing garbage collector, predictable resource limits and good performance for parsing or a sandbox supervisor. A service adds authenticated RPC, serialization, an independent release pipeline, incident response and maintenance costs. No benchmark identifies policy CPU as a bottleneck. Database and model latency should be measured first.

Revisit an isolated Rust worker if untrusted executable tools are introduced or measured policy latency exceeds the service budget. Require an independent identity, restricted egress, explicit resource limits and a fail-closed protocol before moving execution.
