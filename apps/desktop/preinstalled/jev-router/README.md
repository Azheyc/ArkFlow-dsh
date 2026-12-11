# ArkFlow automatic model selection

English | [中文](README.zh.md)

ArkFlow bundles a customization of [DSH JEV Harness 2.0.0](https://github.com/zrxparley/dsh-jev-harness) under the original package name and MIT license.

New accounts default to automatic model selection with high reasoning effort. A manual choice becomes the default for new sessions. Change modes with **Auto-select model** above the model selector. **Settings → Routing history** shows up to 100 execution attempts for the current account since the client started.

The client sends its five model descriptions to JEV once per turn. The signed-in account supplies the JEV route and credential. The client uses local classification if the request times out or the answer is invalid. Once execution begins, eligible failover uses another authorized group for the same model.

Sol handles straightforward execution, including calls to media generation tools. Astra handles complex implementations. Opus handles visual design, polished creative work, complex planning and evidence synthesis. Sonnet handles copy, structured writing and image or document understanding. Haiku handles short answers, summaries and translation. Media tools can use `requested_model` to select a specific authorized media model for one call.
