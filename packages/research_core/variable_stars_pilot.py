"""Second empirical pilot: cross-survey confirmation of periodic variable-star light curves.

This module is independent of the CAMELS-KR pilot. It prepares operator-supplied light-curve CSVs
under content-addressed names in the private lab, proposes editable review documents, checks that an
approved protocol and manifest match the installed method, and runs the isolated worker.

Wiring into the workflow, API and CLI is a separate integration step; see docs/VARIABLE_STARS_PILOT.md.
"""
from __future__ import annotations

import hashlib
import os
import re
import stat
import sys
from pathlib import Path
from tempfile import NamedTemporaryFile
from urllib.parse import urlsplit

from workers import variable_stars

from .store import LabError

DOMAIN = "observational_astronomy"
CANDIDATE_ID = "variable-stars"
PREFIX = "variable-stars-"
RESERVED_PREFIX = "variable-stars-reserved-"
SHA256 = re.compile("[0-9a-f]{64}")
CANDIDATE_SOURCE = ("Agentic Active Learning Meets Visual Embeddings: Finding Anomalies among 370 000 Variable "
                    "Stars from ASAS-SN, arXiv:2608.23688 (2026-08-24), https://arxiv.org/abs/2608.23688")
DEFAULT_PROVIDER = "Operator-declared public photometric surveys (see identifier and source)"
DATA_VERSION = "Operator-prepared two-survey light-curve extract, identified by SHA-256"
UNITS = "mag"
TRANSFORMATIONS = ("Rows copied from the cited survey light curves into the seven-column contract "
                   "object_id,survey,hjd,mag,mag_err,period_days,quality_flag. The discovery survey is labelled "
                   "'primary' and the independent survey 'confirmation'. Times are full heliocentric Julian "
                   "dates. quality_flag is 'good' for observations that pass the survey's own quality cuts; "
                   "every other row is kept with its flag and excluded from fitting and scoring.")
PARTITION = ("Development sample: fit a 10-bin phase template on each object's primary-survey light curve and "
             "score it on that object's confirmation-survey light curve. A separately prepared reserved "
             "sample of different objects is evaluated once with the frozen version 1 rule.")
LIMITATIONS = ("Small operator-selected object sample. Phase alignment between surveys depends on the catalogued "
               "period: a period error accumulates over the time between surveys and can erase a real match. "
               "Each survey is zero-centred by its own median magnitude, so the confirmation-survey median is "
               "estimated from the scored observations, and uneven phase coverage can leave a residual offset that "
               "the template error includes. Survey passbands, cadence, blending and quality flags "
               "differ. Noise-only light curves can pass the confirmation rule by chance. Photometric "
               "recurrence does not establish a physical classification or novelty.")
RESERVED_LIMITATIONS = ("One reserved sample prepared by the operator. Templates are fit on the reserved objects' "
                        "primary survey with the frozen rule; nothing is tuned on the reserved scores. The "
                        "framework checks that reserved and development object identifiers do not overlap but "
                        "cannot detect the same star under a different identifier.")
ENVIRONMENT_ISOLATION = "Linux seccomp allowlist and per-process limits"


def method_identity() -> dict:
    """`oal.variable_stars.phase_template` v1, bound to the SHA-256 of its three worker sources."""
    return variable_stars.method_identity()


def literature() -> dict:
    """Editable G1 source-ledger proposal."""
    return {
        "citation": CANDIDATE_SOURCE + ". Light curves: the operator's cited public survey releases.",
        "location": "Candidate brief 'variable-stars' revision 1; survey documentation for quality flags and "
                    "time systems.",
        "source_version": "arXiv:2608.23688v1; survey data release versions recorded in the dataset manifest",
        "limitations": "Review the source, survey terms and overlapping prior work before accepting. " + LIMITATIONS,
    }


def hypothesis() -> dict:
    """Editable G2 protocol proposal. The method version embeds the installed worker digest."""
    method = method_identity()
    return {
        "hypothesis": "For the selected periodic variables, a phase-folded template from the primary survey "
                      "predicts confirmation-survey magnitudes better than a flat light curve.",
        "falsifier": "The aggregate template MAE equals or exceeds the flat-null MAE on the same "
                     "confirmation-survey observations, or no object meets the confirmation rule.",
        "alternative": "Period error, blending, cadence and passband differences may hide real variability; "
                       "chance structure in noise may imitate it.",
        "method_id": method["id"], "method_version": f'{method["version"]}+sha256.{method["sha256"]}',
        "metric": "Paired mean absolute error of zero-centred magnitudes, plus Pearson phase-bin correlation",
        "units": UNITS,
        "baseline": "Flat light curve: the confirmation survey's own median magnitude (zero after centring).",
        "exclusions": "Use rows with quality_flag 'good' only and report every excluded row by flag. Malformed "
                      "rows, non-finite values, negative errors and non-positive periods reject the whole file.",
        "evaluation": PARTITION + " An object is confirmed when template MAE < flat-null MAE and the phase "
                                  "correlation over at least 3 shared bins is >= 0.5.",
        "stopping_rule": "Fit and score the development sample once; evaluate the reserved sample once.",
        "study_type": "exploratory",
    }


def manifest(accessed_on: str, sha256: str, identifier: str, source_url: str, license_name: str, window: str,
             *, provider: str = DEFAULT_PROVIDER) -> dict:
    """G3 dataset manifest for a prepared development sample. Only the arguments vary."""
    return {
        "kind": "public", "identifier": identifier, "version": DATA_VERSION, "sha256": sha256,
        "source": source_url, "provider": provider, "accessed_on": accessed_on, "license": license_name,
        "units": UNITS, "observation_type": "observed", "window": window,
        "transformations": TRANSFORMATIONS, "partition": PARTITION, "quality_limits": LIMITATIONS,
    }


def snapshot_path(directory: Path, sha256: str) -> Path:
    if not isinstance(sha256, str) or not SHA256.fullmatch(sha256):
        raise LabError("light-curve digest must be a lowercase SHA-256")
    return directory / f"{PREFIX}{sha256}.csv"


def reserved_path(directory: Path, sha256: str) -> Path:
    if not isinstance(sha256, str) or not SHA256.fullmatch(sha256):
        raise LabError("reserved sample digest must be a lowercase SHA-256")
    return directory / f"{RESERVED_PREFIX}{sha256}.csv"


def _read(path: Path) -> bytes:
    """Read a regular file of at most 4 MiB without following a final symbolic link."""
    try:
        fd = os.open(path, os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW)
    except OSError as error:
        raise LabError(f"cannot open light-curve CSV: {error.strerror}") from error
    with os.fdopen(fd, "rb") as stream:
        info = os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_size > variable_stars.MAX_BYTES:
            raise LabError("expected a regular light-curve CSV of at most 4 MiB")
        raw = stream.read(variable_stars.MAX_BYTES + 1)
    if len(raw) > variable_stars.MAX_BYTES:
        raise LabError("expected a regular light-curve CSV of at most 4 MiB")
    return raw


def _listed(directory: Path, prefix: str) -> list[str]:
    pattern = re.compile(re.escape(prefix) + "([0-9a-f]{64})\\.csv")
    return sorted(m.group(1) for name in os.listdir(directory) if (m := pattern.fullmatch(name)))


def prepared_development(directory: Path) -> list[str]:
    """Digests of prepared development samples, by file name only."""
    return _listed(directory, PREFIX)


def prepared_reserved(directory: Path) -> list[str]:
    """Digests of prepared reserved samples, by file name only; no reserved file is opened."""
    return _listed(directory, RESERVED_PREFIX)


def _install(directory: Path, dest: Path, raw: bytes) -> None:
    """Atomically link the exact bytes (mode 0600); an existing copy must match byte for byte."""
    with NamedTemporaryFile(dir=directory) as temp:
        temp.write(raw)
        temp.flush()
        os.fsync(temp.fileno())
        try:
            os.link(temp.name, dest)
        except FileExistsError:
            if _read(dest) != raw:
                raise LabError("existing light-curve snapshot differs from its SHA-256 name") from None
    fd = os.open(directory, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def _expected(expected_sha256: str | None, digest: str) -> str:
    if expected_sha256 is None:
        return "content_address_only"
    if not isinstance(expected_sha256, str) or not SHA256.fullmatch(expected_sha256):
        raise LabError("expected digest must be a lowercase SHA-256")
    if digest != expected_sha256:
        raise LabError("light-curve CSV digest differs from the expected SHA-256")
    return "expected_sha256_matched"


def prepare(directory: Path, path: Path, *, expected_sha256: str | None = None) -> dict:
    """Inventory a development sample in the isolated worker, then install it under its SHA-256.

    The inventory counts objects, observations and quality-flag exclusions; it computes no template,
    error or correlation. Nothing is recorded in the journal.
    """
    directory = Path(directory)
    raw = _read(Path(path))
    digest = hashlib.sha256(raw).hexdigest()
    identity = _expected(expected_sha256, digest)
    if digest in prepared_reserved(directory):
        raise LabError("these bytes are a prepared reserved sample; prepare a separate development sample")
    try:
        inventory = variable_stars.inspect(raw)
    except variable_stars.PilotError as error:
        raise LabError(str(error)) from error
    dest = snapshot_path(directory, digest)
    _install(directory, dest, raw)
    return {"path": str(dest), "sha256": digest, "bytes": len(raw), "identity_check": identity,
            "inventory": inventory}


def prepare_reserved(directory: Path, path: Path, *, expected_sha256: str | None = None) -> dict:
    """Store a held-out sample under its SHA-256, separately from every development sample.

    Only the size and header line are checked. No observation is parsed, counted or scored here.
    """
    directory = Path(directory)
    raw = _read(Path(path))
    digest = hashlib.sha256(raw).hexdigest()
    identity = _expected(expected_sha256, digest)
    if digest in prepared_development(directory):
        raise LabError("these bytes are a prepared development sample; the reserved sample must differ")
    if not (raw.startswith(variable_stars.HEADER + b"\n") or raw.startswith(variable_stars.HEADER + b"\r\n")):
        raise LabError("expected the variable-star light-curve header")
    dest = reserved_path(directory, digest)
    _install(directory, dest, raw)
    return {"path": str(dest), "sha256": digest, "bytes": len(raw), "identity_check": identity,
            "inspection": "header_only"}


def validate_inputs(project: dict, inputs: dict) -> None:
    """Refuse a run unless the project, approved protocol and approved manifest match this method."""
    if project.get("domain") != DOMAIN:
        raise LabError("the variable-star pilot requires an observational_astronomy project")
    protocol = inputs["hypothesis"]["payload"]["content"]
    if not isinstance(protocol, dict):
        raise LabError("approved protocol must be a mapping")
    expected = hypothesis()
    for key in ("method_id", "method_version", "metric", "units", "baseline", "exclusions",
                "evaluation", "stopping_rule", "study_type"):
        if protocol.get(key) != expected[key]:
            raise LabError(f"approved protocol differs from the installed variable-star method in {key}")
    data = inputs["data"]["payload"]["content"]
    keys = set(manifest("", "", "", "", "", ""))
    if not isinstance(data, dict) or set(data) != keys:
        raise LabError("approved dataset must be a variable-star light-curve manifest")
    if not all(isinstance(v, str) and v.strip() for v in data.values()):
        raise LabError("approved dataset manifest fields must be nonempty strings")
    rebuilt = manifest(data["accessed_on"], data["sha256"], data["identifier"], data["source"],
                       data["license"], data["window"], provider=data["provider"])
    try:
        parsed = urlsplit(data["source"])
        port = parsed.port
    except ValueError:
        parsed, port = None, 0
    valid_source = (parsed is not None and parsed.scheme == "https" and bool(parsed.hostname)
                    and parsed.username is None and parsed.password is None and port != 0
                    and "@" not in parsed.netloc and not any(c.isspace() for c in data["source"]))
    if data != rebuilt or not SHA256.fullmatch(data["sha256"]) or not valid_source:
        raise LabError("approved dataset must match the variable-star data contract and partition")


def _environment() -> dict:
    return {"implementation": sys.implementation.name, "python": sys.version.split()[0],
            "platform": sys.platform, "isolation": ENVIRONMENT_ISOLATION}


def run(directory: Path, dataset: dict) -> dict:
    """Run the development comparison on the prepared sample named by the approved manifest."""
    path = snapshot_path(Path(directory), dataset["sha256"])
    raw = _read(path)
    if hashlib.sha256(raw).hexdigest() != dataset["sha256"]:
        raise LabError("the prepared light-curve file no longer matches its SHA-256 name")
    report = variable_stars.run_development(raw)
    return {
        "schema_version": 1, "evidence_class": "development_estimate", "manifest": dataset,
        "method": method_identity(), **report, "environment": _environment(),
        "evaluation_scope": "development_object_sample", "independent_evaluation": "not_performed",
        "limitations": [LIMITATIONS],
    }


def frozen_development_params(result: dict) -> dict:
    """The decision rule recorded by an accepted development run (always the version 1 constants)."""
    try:
        return variable_stars.frozen_development_rule(result)
    except variable_stars.PilotError as error:
        raise LabError(str(error)) from error


def run_reserved(directory: Path, dataset: dict, *, reserved_sha256: str, frozen_params: dict) -> dict:
    """Apply the frozen rule once to the reserved sample. Overlapping object IDs are refused before scoring."""
    directory = Path(directory)
    development_sha256 = dataset["sha256"]
    if reserved_sha256 == development_sha256:
        raise LabError("the reserved sample must differ from the development sample")
    raw = _read(reserved_path(directory, reserved_sha256))
    if hashlib.sha256(raw).hexdigest() != reserved_sha256:
        raise LabError("the prepared reserved file no longer matches its SHA-256 name")
    development = _read(snapshot_path(directory, development_sha256))
    if hashlib.sha256(development).hexdigest() != development_sha256:
        raise LabError("the prepared development file no longer matches its SHA-256 name")
    # Counts and identifiers only: no reserved score exists until the overlap check has passed.
    overlap = (set(variable_stars.inspect(development)["object_ids"])
               & set(variable_stars.inspect(raw)["object_ids"]))
    if overlap:
        raise LabError(f"reserved and development samples share {len(overlap)} object identifier(s)")
    report = variable_stars.evaluate_reserved(raw, development_sha256=development_sha256, frozen=frozen_params)
    return {
        "schema_version": 1, "evidence_class": "independent_evaluation", "method": method_identity(),
        "reserved_dataset": {"sha256": reserved_sha256, "bytes": len(raw)}, **report,
        "environment": _environment(), "evaluation_scope": "reserved_object_sample", "retraining": "none",
        "limitations": [RESERVED_LIMITATIONS, LIMITATIONS],
    }
