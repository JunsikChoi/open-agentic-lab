# CAMELS-KR daily streamflow pilot

The `korean-streamflow` candidate asks how well a model transfers to another river basin and later years. This first slice tests whether a seasonal predictor improves on a constant baseline at one development gauge. A second basin is reserved for investigator evaluation.

## Source and units

Songyun Lee, Guchang Jung and Kuk-Hyun Ahn (2026), *CAMELS-KR: Catchment attributes, meteorology, and reconstructed streamflow for large-sample hydrology in South Korea*, version 1.1, Zenodo. The record lists CC BY 4.0. Retain the citation and license, and identify changes when sharing a transformed subset. The retrieval below preserves the authors’ original CSV bytes. Source and license checked 2026-11-28. [Versioned dataset](https://doi.org/10.5281/zenodo.21930882) · [Zenodo file manifest](https://zenodo.org/api/records/21930882) · [License](https://creativecommons.org/licenses/by/4.0/)

Use `discharge_spec`, the observed daily discharge from WAMIS and the Han River Flood Control Office converted to water depth over the catchment, in mm/day. The same CSV contains `discharge_vol` in m³/s and `water_level` in m. A blank `discharge_spec` is missing. Keep measured zeroes. The separate HBV and LSTM simulations are outside the input contract. [Authors’ data guide, sections 3–4 and Table 1](https://zenodo.org/records/21930882/files/CAMELS_KR_Data_Description.pdf)

## Frozen comparison and evaluation windows

| Use | Gauge and basin | Inclusive window | Available daily observations |
| --- | --- | --- | --- |
| Fit both predictors | 1001620, Songgyegyo in Jeongseon, Han basin, CAMELS-KR basin ID 100103 | 2016-01-01 to 2019-12-31 | 1,185 of 1,461 |
| Development check | Same gauge | 2020-01-01 to 2020-12-31 | 337 of 366, including 63 zeroes |
| Reserved independent evaluation | 2001655, Docheongyo in Bonghwa, Nakdong basin, CAMELS-KR basin ID 200107 | 2021-01-01 to 2022-12-31 | Uninspected |

Gauge IDs and locations come from `CAMELS-KR/CAMELS_KR_location_attributes.csv` in the same archive. The two gauges drain distinct major river basins. [Han station inventory](https://www.kwater.or.kr/download/water/info_stat01.pdf) · [Nakdong station inventory, Table 4-1-13](https://www.codil.or.kr/filebank/original/EC/OTKCEC220920/OTKCEC220920.pdf)

Fit one constant baseline from the median of every observed training day. The seasonal predictor uses the training median for each calendar month. When a month has no training observations, use the pooled training median and identify that month in the output. We specified the fallback after checking coverage and before computing scores. January needs it and February has only five observations across the four training years. Score both predictors on the same observed days, taking the mean absolute error (MAE) in mm/day. Omit missing measurements without interpolation. A higher seasonal MAE favors the constant baseline, and equal MAEs show no improvement.

The 2020 development check measures performance at the training gauge in a later year. After G4, an investigator can apply both frozen predictors to the reserved gauge and dates once, without retraining or choosing the target by its error. See [Reserved-gauge evaluation](#reserved-gauge-evaluation). Missing days may differ systematically from observed days. One training gauge, one reserved gauge, and shared regional weather limit what the comparison can establish about other rivers or extreme flows. Human approval of an actual development run, the reserved evaluation itself and an independently conducted reproduction are still pending.

## Retrieve the development gauge

Version 1.1 contains a 359,530,860-byte ZIP. The pinned member is `CAMELS-KR/Hydrological time series/CAMELS_KR_Hydrological_timeseries_1001620.csv`, 381,533 bytes, SHA-256 `646e7b1ef6c8d61b39679187925f8c83ca0392aa4fbc0476b2d29391ec80acde`. The following shell commands fetch only the 73,822 compressed bytes for this member. Each invocation creates a new private directory and prints the verified path for the CLI.

```bash
camels_dir=$(mktemp -d)
camels_csv="$camels_dir/CAMELS_KR_Hydrological_timeseries_1001620.csv"
camels_url='https://zenodo.org/api/records/21930882/files/CAMELS-KR.zip/content'
(
  set -eu
  cd "$camels_dir"
  curl --fail --silent --show-error --location --range 17886528-17960349 \
    --max-filesize 73822 --output gauge.deflate "$camels_url"
  printf '%s  %s\n' fd2d9007b5d57276039b90492502c036c328a70ae56f7060315fd9230d205d8d gauge.deflate | sha256sum -c -
  python3 - "$camels_csv" <<'PY'
import hashlib
from pathlib import Path
import sys
import zlib

raw = zlib.decompress(Path("gauge.deflate").read_bytes(), -15)
if hashlib.sha256(raw).hexdigest() != "646e7b1ef6c8d61b39679187925f8c83ca0392aa4fbc0476b2d29391ec80acde":
    raise SystemExit("Development member SHA-256 mismatch")
with Path(sys.argv[1]).open("xb") as output:
    output.write(raw)
print(sys.argv[1])
PY
)
```

If the host cannot serve byte ranges, use the full ZIP from the same record. This transfers all compressed members. Extract only the development CSV and keep the reserved member closed. The first check uses the archive MD5 published by Zenodo. The second checks the exact extracted member against its SHA-256.

```bash
camels_dir=$(mktemp -d)
camels_csv="$camels_dir/CAMELS_KR_Hydrological_timeseries_1001620.csv"
(
  set -eu
  cd "$camels_dir"
  curl --fail --silent --show-error --location --output CAMELS-KR.zip \
    'https://zenodo.org/api/records/21930882/files/CAMELS-KR.zip/content'
  printf '%s  %s\n' 5ffce545fc0b3b79d57382a33dc597ca CAMELS-KR.zip | md5sum -c -
  unzip -p CAMELS-KR.zip 'CAMELS-KR/Hydrological time series/CAMELS_KR_Hydrological_timeseries_1001620.csv' > development.part
  printf '%s  %s\n' 646e7b1ef6c8d61b39679187925f8c83ca0392aa4fbc0476b2d29391ec80acde development.part | sha256sum -c -
  ln development.part "$camels_csv"
  printf '%s\n' "$camels_csv"
)
```

## Prepare and run in a private lab

From the checkout, use the same private data directory as the dashboard. The first command below can be repeated using the saved CSV path. Preparation checks the exact bytes in an isolated worker, reports calendar coverage and atomically saves the original file under its SHA-256. An existing copy is checked byte for byte. The returned manifest dates this local source check in UTC. When reviewing G3, record the actual source access date if the file was retrieved earlier. Inspection computes no medians or errors and creates no project or gate decision.

```bash
python3 -m apps.cli camels-prepare --input "$camels_csv"
python3 -m apps.cli camels-plan literature
python3 -m apps.cli camels-plan hypothesis
```

The last two commands print editable proposals. A researcher can inspect the `korean-streamflow` candidate, record personal triage checks, then use the ordinary `submit` and `decide` commands for G1 through G3. Submit the source ledger, the reviewed exploratory protocol, then the `manifest` object from preparation. The protocol version includes the SHA-256 of the installed worker sources. Review a code or partition change before running again. [Local operating instructions](LOCAL_WORKFLOW.md)

At the analysis stage, set `project`, `revision` and `actor` to the inspected project ID, current revision and investigator name. Set `request_id` to a unique ID for a new execution. For a lost reply, reuse the original command and request ID to retrieve the recorded attempt. To repeat the computation, inspect the latest revision and issue a new request ID. Both results stay in history.

```bash
python3 -m apps.cli camels-run "$project" --revision "$revision" --actor "$actor" --request-id "$request_id"
python3 -m apps.cli show "$project"
```

Inspect the run in the dashboard or CLI. A successful run records training counts, per-month medians (null for an empty month), pooled median, fallback months and affected scoring days, both MAEs, the dataset and method hashes, Python version and links to G2/G3 inputs. A failed computation records its reason. G4 is a separate human decision. Development commands never read the reserved gauge.

## Reserved-gauge evaluation

The reserved gauge is a separate, explicitly confirmed route. `camels-prepare`, `camels-run`, the workspace overview and the workbench never open a reserved file. The workbench only lists prepared reserved digests by file name.

1. **Prepare.** `python3 -m apps.cli camels-prepare-reserved --input "$reserved_csv" [--sha256 DIGEST]` stores the bytes as `camels-kr-reserved-<sha256>.csv` in the private lab. Only the size and the CSV header are checked; no observation is parsed, counted or scored. The reserved member's digest is not pinned by this framework, because recording it would have meant opening the holdout. Supply `--sha256` when you have obtained the digest independently, and the result records `identity_check: "expected_sha256_matched"`. Otherwise it records `content_address_only`. Bytes equal to the development member are refused.
2. **Evaluate once.** `python3 -m apps.cli camels-eval-reserved "$project" --revision N --actor NAME --request-id ID --confirm-reserved-once [--reserved-sha256 DIGEST]`. The API equivalent is `POST /api/v1/projects/{id}/analyze` with `method: "camels-eval-reserved"` and `confirm_reserved_once: true`. Evaluation requires all of the following:
   - an accepted G4 decision on an `oal.camels_kr.monthly_median` development run;
   - the same installed method digest as that run;
   - the current CAMELS-KR protocol and manifest;
   - exactly one prepared reserved file, or the chosen digest.
3. **Isolated scoring.** The isolated Linux seccomp worker runs in `reserved_eval` mode with the run's recorded monthly medians, pooled median and fallback months. It scores both predictors on observed 2021–2022 days with paired MAE and fits nothing; the worker report echoes the frozen values, and a mismatch is refused.
4. **Recording.** The result is an immutable `reserved_evaluation` record with `evidence_class: "independent_evaluation"`. The development run is unchanged.

**Single use.** Once a reserved evaluation succeeds in a project, every later attempt in that project is refused, including after the protocol is revised and rerun. The spent record remains in history and in any empirical export. A failed attempt, such as a malformed file or a worker failure, is recorded with its reason and may be retried with a fresh confirmation. A succeeded evaluation of the same reserved bytes in another project of the same lab is not refused, but each new record lists it under `lab_prior_uses`. The evaluation is disclosed in the L2 label. It does not raise the evidence level; L3 requires an independent reproduction ([research protocol](RESEARCH_PROTOCOL.md#reproduction-records)).

**Method digest change.** This release adds the reserved mode to `workers/camels_kr.py` and `workers/_camels_worker.py`, which changes the method SHA-256 embedded in `camels-plan hypothesis`. A protocol accepted at G2 under the earlier digest no longer matches the installed method. Review the new proposal at G2 (and G3/G4 after it) before running again.

Run the software checks offline with `python3 -m unittest -v tests.test_camels_worker tests.test_camels_pilot`. Numerical expectations in these tests use invented measurements, including an invented reserved CSV. One test runs the production `reserved_eval` mode under seccomp on that invented file. The framework's ten-row demo uses a separate dataset and method.
