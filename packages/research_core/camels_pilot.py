"""Fixed source and review documents for the Korean streamflow development pilot."""
import hashlib
import os
import re
import stat
import sys
from datetime import UTC, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

from workers import camels_kr

from .store import LabError

SOURCE = "https://doi.org/10.5281/zenodo.21930882"
MEMBER = "CAMELS-KR/Hydrological time series/CAMELS_KR_Hydrological_timeseries_1001620.csv"
RESERVED_MEMBER = "CAMELS-KR/Hydrological time series/CAMELS_KR_Hydrological_timeseries_2001655.csv"
RESERVED_GAUGE = "2001655"
RESERVED_WINDOW = "2021-01-01 to 2022-12-31"
RESERVED_PREFIX = "camels-kr-reserved-"
RESERVED_LIMITATIONS = ("One reserved gauge in another major basin and two calendar years. Regional weather is "
                        "shared with the development period. The frozen predictors were fit at one gauge; "
                        "missing reserved days are omitted without interpolation. The reserved file identity is "
                        "the operator-prepared SHA-256; the framework does not pin the source member digest.")
PROVIDER = "Songyun Lee, Guchang Jung and Kuk-Hyun Ahn (Zenodo)"
PARTITION = ("Fit Han gauge 1001620 in 2016–2019 and check development error there in 2020. "
             "Reserve Nakdong gauge 2001655 in 2021–2022 for a separate evaluation.")
LIMITATIONS = ("One development gauge and one scoring year. January has no observed training days "
               "and February has five. Daily observations are correlated. "
               "Missing observations, flow regulation and measurement uncertainty can affect errors. "
               "Independent basin performance and uncertainty have yet to be assessed.")


def literature() -> dict:
    return {
        "citation": "Lee, Jung and Ahn (2026), CAMELS-KR v1.1, " + SOURCE
                    + ". Data paper preprint: https://doi.org/10.5194/essd-2026-544",
        "location": "CAMELS_KR_Data_Description.pdf, sections 2–4.2, Table 1. Observed member: " + MEMBER,
        "source_version": "Zenodo record 21930882, version 1.1",
        "limitations": "Review the source, coverage and related benchmarks before accepting. " + LIMITATIONS,
    }


def hypothesis() -> dict:
    method = camels_kr.method_identity()
    return {
        "hypothesis": "Calendar-month medians improve daily specific-discharge MAE at the development gauge.",
        "falsifier": "Monthly-median MAE equals or exceeds the pooled-median MAE on the same 2020 days.",
        "alternative": "A short record, measurement gaps and year-to-year variability may erase any gain.",
        "method_id": method["id"], "method_version": f'{method["version"]}+sha256.{method["sha256"]}',
        "metric": "Paired mean absolute error", "units": "mm/day",
        "baseline": "One pooled median across all observed training days. "
                    "The monthly method also uses this value for any month with no training observations.",
        "exclusions": "Use observed discharge_spec. Keep zero. Exclude missing dates and blank values. "
                      "No interpolation or reconstructed discharge.",
        "evaluation": PARTITION, "stopping_rule": "Fit once, then score the common observed 2020 dates once.",
        "study_type": "exploratory",
    }


def manifest(accessed_on: str) -> dict:
    return {
        "kind": "public", "identifier": MEMBER, "version": "CAMELS-KR v1.1",
        "sha256": camels_kr.MEMBER_SHA256, "source": SOURCE, "provider": PROVIDER,
        "accessed_on": accessed_on, "license": "CC BY 4.0", "units": "mm/day",
        "observation_type": "observed", "window": "1981-01-01 through 2025-12-31 in the source member.",
        "transformations": "Unmodified gauge CSV. Use the provider's area-normalized discharge_spec column.",
        "partition": PARTITION, "quality_limits": LIMITATIONS,
    }


def snapshot_path(directory: Path) -> Path:
    return directory / f"camels-kr-{camels_kr.MEMBER_SHA256}.csv"


def read_member(path: Path) -> bytes:
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size != camels_kr.MEMBER_BYTES:
            raise LabError("expected the regular CSV file of the pinned CAMELS-KR development gauge")
        return stream.read(camels_kr.MEMBER_BYTES + 1)


def _install(directory: Path, dest: Path, raw: bytes, read) -> None:
    """Atomically link the exact bytes into the private lab; an existing copy must match byte for byte."""
    with NamedTemporaryFile(dir=directory) as temp:
        temp.write(raw)
        temp.flush()
        os.fsync(temp.fileno())
        try:
            os.link(temp.name, dest)
        except FileExistsError:
            if read(dest) != raw:
                raise LabError("existing pilot snapshot differs from the pinned source") from None
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def prepare(directory: Path, path: Path) -> dict:
    """Check coverage without scoring, then install the exact bytes without replacing an existing copy."""
    raw = read_member(path)
    coverage = camels_kr.inspect_development(raw)
    _install(directory, snapshot_path(directory), raw, read_member)
    return {"path": str(snapshot_path(directory)), "manifest": manifest(datetime.now(UTC).date().isoformat()),
            "inventory": coverage}


def reserved_path(directory: Path, sha256: str) -> Path:
    if not re.fullmatch("[0-9a-f]{64}", sha256):
        raise LabError("reserved gauge digest must be a lowercase SHA-256")
    return directory / f"{RESERVED_PREFIX}{sha256}.csv"


def read_reserved(path: Path) -> bytes:
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW), "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > camels_kr.RESERVED_MAX_BYTES:
            raise LabError("expected a regular reserved gauge CSV of at most 4 MiB")
        raw = stream.read(camels_kr.RESERVED_MAX_BYTES + 1)
    if len(raw) > camels_kr.RESERVED_MAX_BYTES:
        raise LabError("expected a regular reserved gauge CSV of at most 4 MiB")
    return raw


def prepare_reserved(directory: Path, path: Path, *, expected_sha256: str | None = None) -> dict:
    """Store the reserved gauge under its SHA-256, separately from the development snapshot.

    Only the header line is checked. No observation is parsed, counted or scored until an explicitly
    confirmed reserved evaluation runs in the isolated worker.
    """
    if expected_sha256 is not None and not re.fullmatch("[0-9a-f]{64}", expected_sha256):
        raise LabError("expected reserved gauge digest must be a lowercase SHA-256")
    raw = read_reserved(path)
    digest = hashlib.sha256(raw).hexdigest()
    if digest == camels_kr.MEMBER_SHA256:
        raise LabError("this is the development gauge; prepare the reserved Nakdong gauge 2001655 instead")
    if expected_sha256 is not None and digest != expected_sha256:
        raise LabError("reserved gauge digest differs from the expected SHA-256")
    header = ",".join(camels_kr.COLUMNS).encode()
    if not (raw.startswith(header + b"\n") or raw.startswith(header + b"\r\n")):
        raise LabError("expected the CAMELS-KR hydrological time-series header")
    dest = reserved_path(directory, digest)
    _install(directory, dest, raw, read_reserved)
    return {
        "path": str(dest), "sha256": digest, "bytes": len(raw), "member": RESERVED_MEMBER,
        "gauge": RESERVED_GAUGE, "window": RESERVED_WINDOW, "source": SOURCE,
        "identity_check": "expected_sha256_matched" if expected_sha256 else "content_address_only",
        "inspection": "header_only",
    }


def prepared_reserved(directory: Path) -> list[str]:
    """List prepared reserved digests by file name only; no reserved file is opened."""
    pattern = re.compile(re.escape(RESERVED_PREFIX) + "([0-9a-f]{64})\\.csv")
    return sorted(m.group(1) for name in os.listdir(directory) if (m := pattern.fullmatch(name)))


def evaluate_reserved(directory: Path, development: dict, sha256: str) -> dict:
    """Apply the frozen development medians to the reserved gauge in the isolated worker."""
    raw = read_reserved(reserved_path(directory, sha256))
    if hashlib.sha256(raw).hexdigest() != sha256:
        raise LabError("the prepared reserved gauge file no longer matches its SHA-256 name")
    frozen = camels_kr.frozen_development_predictors(development)
    report = camels_kr.evaluate_reserved(raw, frozen)
    return {
        "schema_version": 1, "evidence_class": "independent_evaluation", "method": camels_kr.method_identity(),
        "reserved_dataset": {"member": RESERVED_MEMBER, "gauge": RESERVED_GAUGE, "window": RESERVED_WINDOW,
                             "source": SOURCE, "sha256": sha256, "bytes": len(raw)},
        "development_dataset_sha256": development["dataset_sha256"], **report,
        "environment": {"implementation": sys.implementation.name, "python": sys.version.split()[0],
                        "platform": sys.platform, "isolation": "Linux seccomp allowlist and per-process limits"},
        "evaluation_scope": "reserved_gauge_other_basin", "retraining": "none",
        "limitations": [RESERVED_LIMITATIONS],
    }


def validate_inputs(project: dict, inputs: dict) -> None:
    if project["domain"] != "hydrology":
        raise LabError("this development pilot requires a hydrology project")
    protocol = inputs["hypothesis"]["payload"]["content"]
    expected = hypothesis()
    for key in ("method_id", "method_version", "metric", "units", "baseline", "exclusions",
                "evaluation", "stopping_rule", "study_type"):
        if protocol[key] != expected[key]:
            raise LabError(f"approved protocol differs from the installed CAMELS-KR method in {key}")
    data = inputs["data"]["payload"]["content"]
    if data != manifest(data["accessed_on"]):
        raise LabError("approved dataset must match the CAMELS-KR development gauge, source and partition")


def run(directory: Path, dataset: dict) -> dict:
    raw = read_member(snapshot_path(directory))
    report = camels_kr.run_development(raw)
    return {
        "schema_version": 1, "evidence_class": "development_estimate",
        "manifest": dataset, "method": camels_kr.method_identity(), **report,
        "environment": {"implementation": sys.implementation.name, "python": sys.version.split()[0],
                        "platform": sys.platform, "isolation": "Linux seccomp allowlist and per-process limits"},
        "evaluation_scope": "same_gauge_development", "independent_evaluation": "not_performed",
        "limitations": [LIMITATIONS],
    }
