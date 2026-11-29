# Variable-star cross-survey confirmation pilot

**Status: implemented library and isolated worker; workflow, API and CLI wiring pending.** The worker,
pilot module and tests are in this release. Commands that record a run in the journal are added in a
separate integration step (see [Integration](#integration-pending)). No real survey data has been
analysed with this method in the repository, and the tests use invented light curves only.

The pilot follows the `variable-stars` candidate brief: does a periodic light-curve shape seen in one
public photometric survey recur in an independent survey? It is independent of the
[CAMELS-KR pilot](CAMELS_KR_PILOT.md). It shares only the Linux isolation code in
`workers/_fixture_worker.py`.

## Scope and scientific limits

This is a photometric recurrence check on a small, operator-selected object sample. It does not
classify stars, establish novelty or confirm the physical nature of an object. Phase alignment
between surveys depends on the catalogued period. A small period error accumulates over the time
between surveys and can hide a real match. Passbands, cadence, blending and quality flags differ
between surveys. Noise-only light curves can pass the confirmation rule by chance. The source
preprint motivates the question; it is not evidence about any object in a sample. Physical
interpretation requires a qualified human reviewer.

## Input contract

One UTF-8 CSV of at most 4 MiB and at most 200 objects, with exactly this header:

```text
object_id,survey,hjd,mag,mag_err,period_days,quality_flag
```

| Column | Rule |
| --- | --- |
| `object_id` | 1–64 characters: letters, digits, space, `._+:-`; no leading or trailing space |
| `survey` | `primary` (discovery survey, e.g. ASAS-SN) or `confirmation` (independent survey, e.g. ZTF or Gaia). The real survey names belong in the dataset manifest |
| `hjd` | Full heliocentric Julian date, 2,400,000–2,600,000. Reduced dates are refused so that two surveys cannot be mixed by accident |
| `mag` | Finite decimal, −30 to 40 |
| `mag_err` | Finite, 0–10. Negative values are refused |
| `period_days` | Finite, > 0, ≤ 100,000, and identical on every row of an object |
| `quality_flag` | Lowercase token. Only `good` is fitted and scored |

Every row is validated, including rows that will be excluded by their quality flag. A malformed
row, non-finite or out-of-range number, extra or missing column, duplicate (object, survey, time),
unknown survey label or byte-order mark rejects the whole file. Numbers must be plain decimals;
Python spellings such as `nan`, `inf` or `1_0` are refused. Each survey must contain at least one
`good` observation. Excluded rows are never silently dropped: the report counts them by survey and by
flag.

## Method `oal.variable_stars.phase_template`, version 1

All parameters are fixed constants of version 1 and are echoed in every report as `rule`:

| Parameter | Value |
| --- | --- |
| Phase bins `K` | 10 equal bins over [0, 1) |
| Reference epoch `t0` | HJD 2,450,000.0, a fixed constant never derived from the data |
| Phase | `((hjd − t0) mod period_days) / period_days` |
| Confirmation threshold | Pearson correlation ≥ 0.5 |
| Minimum shared bins | 3 |
| Quality flag | `good` |

For each object:

1. Centre each survey on its own median magnitude. This absorbs a photometric zero-point offset. The
   confirmation-survey median is estimated from the scored observations, and uneven phase coverage
   can leave a residual offset that the template error includes.
2. **Template:** the median centred primary-survey magnitude in each phase bin. An empty bin uses
   the pooled median of all centred primary magnitudes for that object. The report lists every
   fallback bin and the number of confirmation observations scored with it.
3. **Null baseline:** a flat light curve, i.e. zero after centring.
4. Score both predictors on the same `good` confirmation observations: `template_mae` and
   `null_baseline_mae` in mag, and `mae_improvement_mag = null − template`.
5. `phase_correlation`: Pearson correlation between template bin medians and confirmation bin medians
   over bins populated in both surveys. It is `null`, never NaN, when fewer than 3 bins are shared or
   either side has zero variance.
6. Decision, in this order: `correlation_undefined`, `template_not_better_than_null`,
   `correlation_below_threshold`, otherwise `confirmed`.

An object without `good` observations in one or both surveys is reported `unscored` with its reason
(`no_good_observations`, `no_good_survey_a_observations`, or `no_good_survey_b_observations`). The
aggregate MAEs are weighted by confirmation observations. The aggregate metrics are
`template_mae`, `null_baseline_mae`, `mae_improvement_mag`, `median_phase_correlation` (null when
none is defined), `confirmed_count`, `non_confirmed_count`, `unscored_count` and
`excluded_observations`. The host re-checks every count, the decision for every object and the
weighted aggregates before accepting a report.

## Isolated worker modes

`workers/_variable_stars_worker.py` installs the shared seccomp allowlist and CPU (2 s), memory
(192 MiB), file-size, core and descriptor limits before reading stdin. It imports every module first,
because the allowlist does not permit opening files. The report goes to a pipe and is capped at
512 KiB; the launcher allows 10 s of wall time. A CSV at the 4 MiB limit with 200 objects took about
0.2 s on the development machine.

| Mode | Arguments | Output |
| --- | --- | --- |
| `inventory` | input SHA-256 | Header and byte identity, object IDs, rows, good and excluded counts per survey, exclusions by flag. No template, error or correlation |
| `development` | input SHA-256 | Inventory plus `rule`, `per_object`, `coverage` and `metrics` |
| `reserved_eval` | input SHA-256, development SHA-256, frozen rule JSON | Same as development, plus `development_dataset_sha256`. Refuses identical bytes and any rule other than version 1 |

Exit codes: 64 usage, 65 identity or size mismatch, 66 input contract violation, 70 output failure,
77 isolation unavailable. Execution requires Linux, CPython and `libseccomp.so.2`.

In the reserved evaluation, templates are fit on the reserved objects' own primary survey. "Frozen"
means the decision rule: phase bins, epoch, threshold, minimum shared bins, quality flag and survey
labels. Nothing is tuned on reserved scores.

## Library interface (`packages/research_core/variable_stars_pilot.py`)

| Function | Behaviour |
| --- | --- |
| `method_identity()` | `id`, `version`, and the SHA-256 over the hashes of `workers/variable_stars.py`, `workers/_variable_stars_worker.py` and `workers/_fixture_worker.py` |
| `literature()`, `hypothesis()` | Editable G1/G2 proposals. `method_version` is `1+sha256.<digest>` |
| `manifest(accessed_on, sha256, identifier, source_url, license_name, window, *, provider=...)` | G3 manifest. Only these arguments vary; units, transformations, partition and limits are fixed |
| `prepare(directory, path, *, expected_sha256=None)` | Reads a regular file with `O_NOFOLLOW`, runs `inventory` in the worker, then links the exact bytes atomically as `variable-stars-<sha256>.csv` (mode 0600). An existing copy must match byte for byte. Refuses bytes already prepared as a reserved sample |
| `prepare_reserved(directory, path, *, expected_sha256=None)` | Size and header check only. Stores the bytes as `variable-stars-reserved-<sha256>.csv`. Refuses bytes already prepared as a development sample |
| `prepared_development(directory)`, `prepared_reserved(directory)` | Digests listed by file name; no file is opened |
| `validate_inputs(project, inputs)` | Requires `observational_astronomy`, the installed method fields in the accepted protocol, and a manifest that equals `manifest(...)` rebuilt from its variable fields |
| `run(directory, dataset)` | Development run on `variable-stars-<dataset.sha256>.csv`. `evidence_class: development_estimate` |
| `frozen_development_params(result)` | The `rule` recorded by an accepted development run; must equal version 1 |
| `run_reserved(directory, dataset, *, reserved_sha256, frozen_params)` | Inventories both samples and refuses overlapping object IDs before any reserved score exists, then runs `reserved_eval`. `evidence_class: independent_evaluation` |

Reports carry `schema_version: 1`, `evidence_class`, `method`, `metrics`, `per_object`, `coverage`,
`rule`, `inventory`, `environment` and `limitations`. The framework cannot detect the same star under
two different identifiers. The operator must cross-match reserved targets.

## Preparing data

The framework pins no survey file, because the object sample is the operator's choice. Use the public
light-curve services named in the candidate brief, for example ASAS-SN Sky Patrol for the primary
survey, and ZTF or Gaia releases for the confirmation survey. Check each service's current terms and
citation requirements before use, and record them in the manifest `license` field. Keep the original
downloads. Then build the seven-column CSV, relabel the surveys `primary` and `confirmation`, convert
times to full HJD, and map each survey's own quality cuts to `good` or another flag.

Select the development and reserved objects before computing any score. Write the reserved sample to
a separate file and do not open it during development.

## Integration (implemented)

The pilot is wired into the local workflow, CLI, workbench and API:

- workflow methods `workflow.variable_stars_development` and `workflow.variable_stars_evaluate_reserved`,
  following the same G4, method-digest, single-use and `lab_prior_uses` guards as CAMELS-KR;
- CLI commands `stars-plan {literature,hypothesis}`, `stars-prepare`, `stars-prepare-reserved`, `stars-run`,
  and `stars-eval-reserved --confirm-reserved-once [--reserved-sha256]`;
- API `POST /api/v1/projects/{id}/analyze` methods `variable-stars-run` and `variable-stars-eval-reserved`,
  plus workbench template and reserved-evaluation action projections for `observational_astronomy`;
- method-neutral evidence-level wording (`Reserved-sample evaluation recorded` / `예비 표본 평가 기록됨`) in
  `packages/research_core/evidence.py`, and frozen method-digest enforcement in
  `packages/research_core/reproduction.py`.

## Verification

```bash
python3 -m unittest -v tests.test_variable_stars
```

The tests run `inventory`, `development` and `reserved_eval` under the real seccomp filter. They use
invented periodic and flat light curves, quality-flag exclusions, unscored objects, malformed inputs,
a CSV at the 4 MiB limit, the method digest, report tampering and the development/reserved byte and
object-overlap refusals.
