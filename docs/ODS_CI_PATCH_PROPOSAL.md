# ODS v1.0 CI patch proposal (HumanGate)

**Status:** Applied (`main`, after explicit human approval). Both `.github/workflows/verify.yml` and local `harness.yaml` now enforce these ODS checks.
**Why a proposal:** `harness.yaml` and `.github/workflows/**` are protected paths. Coding agents must not edit
them directly (see `AGENTS.md`), so this document holds the exact change for a human to review and apply.

## What it adds

| Check | Command | Why it matters |
| --- | --- | --- |
| Token drift + WCAG contrast contracts | `python3 scripts/build_tokens.py --check` | Fails when a generated `tokens.css` drifts from `design/tokens.json`, or when a Light/Dark `contrast_contracts` pair drops below its WCAG 2.2 minimum. |
| ODS governance lint | `python3 scripts/check_design_tokens.py` | Fails on raw Tailwind palette classes, raw hex colours, sub-12px type, external CDN URLs, governed modules over 400 lines, or a portal stylesheet that does not import `./tokens.css`. |
| Dashboard type-check | `npm --prefix apps/dashboard/web run typecheck` | `tsc -b --noEmit` over the React control room. |
| ODS Vitest suite | `npm --prefix apps/dashboard/web test` | Primitive contracts: focus trap, `ConfirmDialog` single-flight, roving tabs, charts. |

The Chromium job already runs `python -m tests.browser_smoke`. That job now also covers the WCAG 2.2 AA and
offline-sovereignty audit (skip link, focus trap and restoration, ≥12px type, 36/44px targets, and zero
non-loopback requests), so it needs no workflow change.

`harness.yaml` is a local, untracked operator file, so the diff below is written against the operator's
current copy (`gates.verify_cmd`, line 28). The local `verify_cmd` only runs the npm steps when
`apps/dashboard/web/node_modules` exists, which keeps it offline-safe on machines that never ran `npm ci`.

## How to apply

Save the block below as `ods-ci.patch` at the repository root (the directory that holds `harness.yaml`) and run:

```sh
git apply --check -v ods-ci.patch   # dry run: both files must report clean
git apply ods-ci.patch
python3 scripts/build_tokens.py --check && python3 scripts/check_design_tokens.py
```

Because `harness.yaml` is untracked, `git apply` patches it as a plain file. The diff was produced with
`diff -u` against the current files and verified with `git apply --check` in a scratch copy.

## Unified diff

```diff
--- a/harness.yaml
+++ b/harness.yaml
@@ -27,3 +27,3 @@
 gates:
-  verify_cmd: "make check && make lint && ([ ! -d apps/dashboard/web/node_modules ] || npm --prefix apps/dashboard/web run typecheck)" # Offline 205-test suite + compileall + diff + ruff + dashboard TS check (~16s)
+  verify_cmd: "make check && make lint && python3 scripts/build_tokens.py --check && python3 scripts/check_design_tokens.py && ([ ! -d apps/dashboard/web/node_modules ] || (npm --prefix apps/dashboard/web run typecheck && npm --prefix apps/dashboard/web test))" # Offline suite + compileall + diff + ruff + ODS token drift/contrast + ODS governance lint + dashboard TS check + Vitest
   verify_timeout_sec: 120
--- a/.github/workflows/verify.yml
+++ b/.github/workflows/verify.yml
@@ -15,6 +15,10 @@
           python-version: ${{ matrix.python-version }}
       - name: Test the checkout
         run: make check
+      - name: Verify ODS design tokens (drift + WCAG contrast contracts)
+        run: python scripts/build_tokens.py --check
+      - name: Lint ODS design-token governance
+        run: python scripts/check_design_tokens.py
       - name: Verify distribution
         run: |
           python -m pip wheel . --no-deps --wheel-dir "$RUNNER_TEMP/dist"
@@ -25,6 +29,21 @@
           consumer/bin/oal candidates --domain hydrology
           consumer/bin/python -m apps.portal "$RUNNER_TEMP/public-catalogue"
           consumer/bin/python -c 'from workers.fixture import run_fixture; assert run_fixture()["metrics"]["baseline_mae"] == 1.7'
+  dashboard:
+    runs-on: ubuntu-24.04
+    steps:
+      - uses: actions/checkout@v4
+      - uses: actions/setup-node@v4
+        with:
+          node-version: "22"
+          cache: npm
+          cache-dependency-path: apps/dashboard/web/package-lock.json
+      - name: Install dashboard dependencies
+        run: npm --prefix apps/dashboard/web ci
+      - name: Type-check the dashboard
+        run: npm --prefix apps/dashboard/web run typecheck
+      - name: Run the ODS Vitest suite
+        run: npm --prefix apps/dashboard/web test
   browser:
     runs-on: ubuntu-24.04
     steps:
```

## Rollback

Run `git apply -R ods-ci.patch`. Neither check writes files, so reverting needs no data migration.
