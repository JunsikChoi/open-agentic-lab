"""Fixed source and review documents for the Korean streamflow development pilot."""
import os
import stat
import sys
from datetime import UTC, datetime
from pathlib import Path
from tempfile import NamedTemporaryFile

from workers import camels_kr

from .store import LabError

SOURCE = "https://doi.org/10.5281/zenodo.21930882"
MEMBER = "CAMELS-KR/Hydrological time series/CAMELS_KR_Hydrological_timeseries_1001620.csv"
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


def prepare(directory: Path, path: Path) -> dict:
    """Check coverage without scoring, then install the exact bytes without replacing an existing copy."""
    raw = read_member(path)
    coverage = camels_kr.inspect_development(raw)
    dest = snapshot_path(directory)
    with NamedTemporaryFile(dir=directory) as temp:
        temp.write(raw)
        temp.flush()
        os.fsync(temp.fileno())
        try:
            os.link(temp.name, dest)
        except FileExistsError:
            if read_member(dest) != raw:
                raise LabError("existing pilot snapshot differs from the pinned source") from None
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)
    return {"path": str(dest), "manifest": manifest(datetime.now(UTC).date().isoformat()), "inventory": coverage}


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
