# Project Brief

## Assessment objectives (fixed — given)
Build an end-to-end Warehouse Management System (WMS). The assessment evaluates:
1. The working product.
2. How efficiently AI is used to **learn an unfamiliar domain, discover requirements, design, implement and validate** the solution.

## Timeline
- Deadline: **2026-12-16**
- Target completion: **2026-12-15**

## Context
The project owner is a backend engineer with commerce and logistics experience but **no direct warehouse management experience**. Domain learning is therefore part of the work and must be evidenced in [AI_JOURNAL.md](AI_JOURNAL.md).

## Exploration areas (to investigate — NOT finalized requirements)
- Warehouse types, infrastructure and configuration
- Ambient, cold and hazardous storage
- Lightweight and heavyweight goods
- Inbound, inventory and outbound operations
- Manual and automated warehouses
- Safety and operational constraints
- Demand forecasting and seasonal spikes
- Workforce planning and task allocation
- Desktop interfaces for managers
- Mobile interfaces for warehouse workers
- Barcode and QR scanner inputs

Which of these become product features, and at what priority, is decided in [REQUIREMENTS.md](REQUIREMENTS.md) after domain research. *(Written before requirements. The approved features are in REQUIREMENTS.md and are implemented; see the [README](../README.md).)*

## Owner interview keywords and scope interpretation (added 2026-12-13)

Owner's handwritten interview keywords, reproduced verbatim (incomplete notes, not a transcript or proof of mandatory requirements):

```text
cold, bomb, automated, manual
setup -> implementation
pick -> pack
scan
financial
safety
heavy weight
hazardous
forecasting
basics -> a few
intelligent system on top of it
garthners
fully working system
multiple interfaces
3D
```

Interpretation: financial may refer to several different cost functions; Gartner is the likely referent of “garthners”; “bomb” is an ambiguous example of specialized storage, not authorization to model explosives handling or claim compliance. The approved response is a correct core WMS with operational intelligence, estimated financial visibility, configurable weight constraints and spatial metadata; 3D, simulated automation and natural-language assistance are optional extensions. Benchmarking is parallel research, not proof of Gartner alignment. No full Gartner report review is evidenced in this artifact.

Approved scope: [REQUIREMENTS.md](REQUIREMENTS.md), [DECISIONS.md](DECISIONS.md) D-003–D-012.

## AI collaboration strategy
| Tool | Role |
|---|---|
| ChatGPT | Domain learning, research, product discovery, requirements, architecture, planning |
| Claude Code | Primary implementation agent |
| Codex | Independent review, testing, parallel implementation |
| Git/GitHub | Authoritative shared project knowledge |
| Owner | Decides and approves; deploys and operates the hosted application; tests on a real phone |
| Central Command | The coordinating role that issued directives and task assignments (for example INV-CORE directive 003, the UX and FINAL-DELIVERY assignments), relayed to the agents by the owner |

Tools do not share conversation history; the repository docs must let any agent continue the work (see [DECISIONS.md](DECISIONS.md) D-001, D-002).

## Expected deliverables
- Working WMS meeting the approved requirements
- Repository documentation (this `docs/` set) kept current
- Test plan with real validation results
- AI journal showing genuine AI-assisted learning, decisions and validation

## Constraints
- Repository is public: no confidential assessment details, personal information, credentials or proprietary data.
