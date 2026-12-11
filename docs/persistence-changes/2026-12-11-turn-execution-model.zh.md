---
description: "记录持久化类型更改及其兼容性确认。"
kind: persistence-change
---

# 2026-12-11-turn-execution-model

[English](2026-12-11-turn-execution-model.md) | 中文

## 概述

在会话的请求上下文记录本轮自动选择的执行模型。

## 目录

- [声明](#declaration)
- [兼容性](#compatibility)
- [验证](#verification)
- [开发备注](#dev-note)

<a id="declaration"></a>
## 声明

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
## 兼容性

可选字段 routed 补充轮次和实际型号。已有记录继续有效，旧读端可以忽略该字段；注册的提供方、型号和模型可见消息保持原语义。

<a id="verification"></a>
## 验证

开发版会话端到端用例验证四轮的运行中、完成后及重新加载后的实际型号。

<a id="dev-note"></a>
## 开发备注

无。
