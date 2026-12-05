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

# Retrieval provenance for the pinned development member (N19). These are literals on purpose: they are
# cross-checked against workers._camels_worker in tests and kept out of the worker modules, whose source
# SHA-256 is the accepted method identity. Printed by `camels-plan retrieval`; nothing here downloads.
RECORD_ID = "21930882"
ARCHIVE_URL = "https://zenodo.org/api/records/21930882/files/CAMELS-KR.zip/content"
ARCHIVE_BYTES = 359_530_860
ARCHIVE_MD5 = "5ffce545fc0b3b79d57382a33dc597ca"
MEMBER_RANGE = (17_886_528, 17_960_349)  # inclusive HTTP byte range of the member's raw DEFLATE stream
MEMBER_COMPRESSED_BYTES = 73_822
MEMBER_COMPRESSED_SHA256 = "fd2d9007b5d57276039b90492502c036c328a70ae56f7060315fd9230d205d8d"
MEMBER_COMPRESSION = "raw DEFLATE (zlib.decompress(data, -15))"
PINNED_MEMBER_SHA256 = "646e7b1ef6c8d61b39679187925f8c83ca0392aa4fbc0476b2d29391ec80acde"
PINNED_MEMBER_BYTES = 381_533
LICENSE = "CC BY 4.0"
LICENSE_URL = "https://creativecommons.org/licenses/by/4.0/"
LICENSE_CHECKED_ON = "2026-11-28"
FILE_MANIFEST_URL = "https://zenodo.org/api/records/21930882"
DATA_GUIDE_URL = "https://zenodo.org/records/21930882/files/CAMELS_KR_Data_Description.pdf"
LOCATION_ATTRIBUTES = "CAMELS-KR/CAMELS_KR_location_attributes.csv"
GAUGE_INVENTORY = (
    {"gauge": "1001620", "name": "Songgyegyo in Jeongseon", "basin": "Han", "basin_id": "100103",
     "use": "development", "inventory": "https://www.kwater.or.kr/download/water/info_stat01.pdf"},
    {"gauge": RESERVED_GAUGE, "name": "Docheongyo in Bonghwa", "basin": "Nakdong", "basin_id": "200107",
     "use": "reserved", "inventory": "https://www.codil.or.kr/filebank/original/EC/OTKCEC220920/OTKCEC220920.pdf",
     "inventory_table": "4-1-13"},
)


def retrieval() -> dict:
    """The reproducible retrieval recipe for the development member (read-only; performs no download)."""
    start, end = MEMBER_RANGE
    return {
        "source": SOURCE, "record_id": RECORD_ID, "version": "CAMELS-KR v1.1", "provider": PROVIDER,
        "license": LICENSE, "license_url": LICENSE_URL, "license_checked_on": LICENSE_CHECKED_ON,
        "file_manifest": FILE_MANIFEST_URL, "data_guide": DATA_GUIDE_URL,
        "archive": {"url": ARCHIVE_URL, "bytes": ARCHIVE_BYTES, "md5": ARCHIVE_MD5},
        "member": {"path": MEMBER, "bytes": PINNED_MEMBER_BYTES, "sha256": PINNED_MEMBER_SHA256},
        "range_request": {"range": f"bytes={start}-{end}", "bytes": MEMBER_COMPRESSED_BYTES,
                          "sha256": MEMBER_COMPRESSED_SHA256, "compression": MEMBER_COMPRESSION},
        "fallback": "Download the full archive, verify its MD5, extract only the development member and "
                    "verify its SHA-256. Keep the reserved member closed.",
        "gauges": [dict(item) for item in GAUGE_INVENTORY],
        "gauge_locations": LOCATION_ATTRIBUTES,
        "network": "not_performed",
    }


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
