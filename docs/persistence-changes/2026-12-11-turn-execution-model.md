---
description: "Records a persistence type transition and its compatibility acknowledgement."
kind: persistence-change
---

# 2026-12-11-turn-execution-model

English | [中文](2026-12-11-turn-execution-model.zh.md)

## Summary

Record the execution model chosen by automatic routing for a conversation turn.

## Table of Contents

- [Declaration](#declaration)
- [Compatibility](#compatibility)
- [Verification](#verification)
- [Dev Note](#dev-note)

<a id="declaration"></a>
## Declaration

```yaml persistence-change
schemaVersion: 1
id: 2026-12-11-turn-execution-model
baseline: false
changes:
  - root: "event:request/context"
    previous: "2026-09-11-initial"
    after: "261c98e917ccd670d2633fc89585d0d73cdecaf63de0616640f2886b32ac00a9"
    decision: same-version
```

<a id="compatibility"></a>
## Compatibility

The optional routed field augments request/context without changing its registered provider, model, or message surface. Older records remain valid and readers can skip the field.

<a id="verification"></a>
## Verification

Desktop session E2E verified the selected model during execution, after completion, and after reloading four turns.

<a id="dev-note"></a>
## Dev Note

None.
