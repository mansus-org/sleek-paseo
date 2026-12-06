---
id: 0004
title: Admin-configured model proxy with per-user budgets
author: felipe.vieira@deus.ai
status: draft
stage: intent
created: 2026-12-05
---

# Intent: embedded model proxy with per-user budgets

> Draft for brainstorming. Touch points verified in
> [foundation/docs/multi-user-integration.md](../foundation/docs/multi-user-integration.md)
> §6. Depends on intent 0001 for the "per-user" part.

## Problem

In a multi-user Paseo, you cannot hand every Shaper/Designer/Builder raw model
credentials, and you cannot let spend run unbounded. Paseo deliberately does **not**
manage API keys today — each provider authenticates itself
(`docs/architecture.md`). That is fine for a solo dev with their own keys; it breaks
for a team that needs central control over _which_ models are reachable and _how
much_ each person may spend.

## Proposed outcome

An embedded, LiteLLM-style model proxy:

- **Admins** (holders of `daemon.manage`) configure which models Paseo may reach —
  one allow-list, central keys, central routing.
- The proxy exposes an **OpenAI-compatible endpoint**; Paseo's providers are
  pointed at it instead of at vendor APIs directly.
- **Every user has a budget.** A run is metered against the acting principal; when
  the budget is spent, further runs are refused.
- Users see their remaining budget in the existing Usage surfaces.

Admins get the model menu; users get a safe, bounded way to use those models
without ever holding a key.

## Affected users and systems

- **The proxy**: its own **k8s service/pod** exposing an OpenAI-compatible endpoint
  (the deployment is k8s — intent 0001 §deployment). Paseo daemons point providers at
  it; it is not in-process. A built-in plugin/daemon service is the fallback only for
  a single-box build. Admin-only.
- **Provider wiring**: point custom providers' `agents.providers.<id>.command`/
  `env` (base URL + key) at the proxy. This is exactly the custom-provider config
  shape (`docs/custom-providers.md`, `docs/data-model.md`); the daemon already
  injects per-provider `env` and resolves launch (`provider-registry.ts`,
  `connect({ launch })`).
- **Admin gating**: model config rides the config RPCs already requiring
  `daemon.manage` (`set_daemon_config_request`, `plugin.*`). Non-admins can't
  change the model menu.
- **Metering/budget**: a **usage source** (`registerUsageSource`,
  `UsageReport`, `packages/plugin/src/server/usage.ts`) keyed by principal; the
  Usage modal and agent usage cards (`packages/app/src/usage/`) already render
  per-account windows/balances.
- **Enforcement**: reject a run when the principal's budget is spent — a new check
  in the run path (`server/agent/create-agent/`, `agent-prompt.ts`) and/or at the
  proxy.
- **Model selection UI**: the composer's `agent-controls`/`provider-selection`
  already pick model from the catalog; the proxy constrains that catalog to the
  admin's allow-list.

## Constraints

- **Depends on intent 0001.** "Per-user budget" requires per-principal admission;
  with only the `owner` principal there is no user to budget. The proxy itself
  (allow-list + OpenAI endpoint) can ship first, budgets after 0001.
- **Keep provider-agnostic auth intact** for solo users — a single dev with their
  own keys must still work without a proxy.
- **Secrets never leak**: proxy keys live in daemon config/credential store, mode
  `0600`; plugin logs must not print tokens (`docs/plugins.md`).
- **Backward-compatible config**: `agents.providers` is additive; a daemon that
  predates proxy fields drops them on write (`PersistedConfigSchema` parses
  strictly) — gate the UI on a feature flag.

## Open questions

- Deployment confirmed as a standalone k8s service. Remaining: one proxy for all
  daemons, or one per daemon-pod under target B? (A shared proxy centralizes keys and
  budgets; a per-pod proxy keeps the blast radius small.)
- Reuse an existing proxy (LiteLLM) behind the endpoint, or build a minimal native
  router? (The opencode-go usage model and the builtin `opencode-go-usage-source`
  plugin are prior art for per-model/per-window allowances.)
- Budget granularity: per-request cost, per-window ($/day), per-model caps, or all
  three (mirroring the opencode-go cap model)?
- Enforce at the proxy (hard, provider-agnostic) or in the run path (richer Paseo
  context)? Probably both: proxy is the backstop.
- How do budgets interact with background/scheduled agents and Hub-triggered runs,
  which act under service principals?
  </content>
