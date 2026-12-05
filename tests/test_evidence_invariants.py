"""Executable failure-mode invariants for the canonical evidence and proposal classifier.

Each table covers one recurring failure mode from the blinded ablation (T1 backend, T2 frontend): repeats
versus reopened inputs, swapped or unknown classes, reproduction reports as sole citation, moved digest pins,
relabeled synthetic fixtures, malformed journal records and unusable provider receipts.
"""
from __future__ import annotations

import copy
import unittest
from typing import Any

from packages.research_core import evidence
from packages.research_core.evidence import (
    FIXTURE_DATASET_ID,
    FIXTURE_SHA256,
    MEASURED_KIND_CLASS_PAIRS,
    is_measured_evidence_record,
    is_synthetic_lineage,
    is_usable_model_proposal,
    reproduction_matches_claim_side,
    validate_claim_digest_pins,
)
from packages.research_core.protocol import DEMO_SHA256
from packages.research_core.workflow import accepted_inputs, current_artifacts
from tests import test_workflow as workflow_tests


def _record(record_id: str, kind: str, payload: Any, sha: str | None = None) -> dict[str, Any]:
    return {"id": record_id, "kind": kind, "sha256": sha or (record_id[0] * 64), "payload": payload}


def _ref(record: dict[str, Any]) -> dict[str, str]:
    return {"id": record["id"], "sha256": record["sha256"]}


HYPOTHESIS = _record("hyp-1", "artifact", {"stage": "hypothesis", "content": {"study_type": "empirical"}})
DATA = _record("dat-1", "artifact", {"stage": "data", "content": {
    "kind": "observational", "identifier": "camels-kr.v1", "sha256": "1" * 64, "observation_type": "gauged"}})
OLD_HYPOTHESIS = _record("hyp-0", "artifact", {"stage": "hypothesis", "content": {"study_type": "empirical"}},
                         sha="0" * 64)
OLD_DATA = _record("dat-0", "artifact", {"stage": "data", "content": {"kind": "observational"}}, sha="9" * 64)


def _run(record_id: str = "run-1", *, evidence_class: str = "development_estimate", status: str = "succeeded",
         pinned: tuple[dict, dict] = (HYPOTHESIS, DATA), **overrides: Any) -> dict[str, Any]:
    payload: dict[str, Any] = {
        "stage": "analysis", "actor": "operator", "evidence_class": evidence_class, "status": status,
        "depends_on": [_ref(item) for item in pinned],
        "result": {"metrics": {"nse": 0.61, "mae": 1.2}, "method": {"id": evidence.CAMELS_METHOD_ID}},
    }
    payload.update(overrides)
    return _record(record_id, "run", payload)


DEV_RUN = _run()
ACCEPTED = {"hypothesis": HYPOTHESIS, "data": DATA, "analysis": DEV_RUN}
ACTIVE = dict(ACCEPTED)


def _reserved(development: dict[str, Any] = DEV_RUN, *, status: str = "succeeded",
              evidence_class: str = "independent_evaluation") -> dict[str, Any]:
    return _record("res-1", "reserved_evaluation", {
        "actor": "operator", "evidence_class": evidence_class, "status": status,
        "development_run": _ref(development), "result": {"metrics": {"nse": 0.55}},
    }, sha="5" * 64)


class MeasuredEvidenceTests(unittest.TestCase):
    """T1: lineage pinning, attribution, metrics and the closed (kind, evidence_class) table."""

    def assertMeasured(self, record: Any, expected: bool, accepted: Any = ACCEPTED, active: Any = ACTIVE) -> None:
        self.assertIs(is_measured_evidence_record(record, active, accepted), expected)

    def test_kind_class_table_is_closed(self) -> None:
        self.assertEqual(MEASURED_KIND_CLASS_PAIRS, {
            ("run", "development_estimate"), ("run", "independent_evaluation"),
            ("reserved_evaluation", "independent_evaluation")})

    def test_repeats_on_identical_pinned_inputs_qualify_but_reopened_inputs_do_not(self) -> None:
        cases = [
            ("accepted development run", DEV_RUN, True),
            ("repeat on identical pinned inputs", _run("run-2"), True),
            ("independent evaluation run", _run("run-3", evidence_class="independent_evaluation"), True),
            ("explicit hypothesis/data refs", _run("run-4", depends_on=[], hypothesis=_ref(HYPOTHESIS),
                                                   data=_ref(DATA)), True),
            ("inputs list instead of depends_on", _run("run-5", depends_on=None,
                                                       inputs=[_ref(HYPOTHESIS), _ref(DATA)]), True),
            ("run on reopened hypothesis", _run("run-6", pinned=(OLD_HYPOTHESIS, DATA)), False),
            ("run on discarded data", _run("run-7", pinned=(HYPOTHESIS, OLD_DATA)), False),
            ("explicit ref contradicts depends_on", _run("run-8", hypothesis=_ref(OLD_HYPOTHESIS)), False),
            ("same id, different digest", _run("run-9", depends_on=[
                {"id": HYPOTHESIS["id"], "sha256": "7" * 64}, _ref(DATA)]), False),
            ("no recorded inputs", _run("run-10", depends_on=[]), False),
        ]
        for name, record, expected in cases:
            with self.subTest(name):
                self.assertMeasured(record, expected)

    def test_missing_metrics_status_or_attribution_is_rejected(self) -> None:
        cases = [
            ("failed", _run(status="failed"), False),
            ("pending", _run(status="pending"), False),
            ("no status", _run(status=None), False),
            ("no result", _run(result=None), False),
            ("empty metrics", _run(result={"metrics": {}}), False),
            ("non-numeric metric", _run(result={"metrics": {"nse": "0.6"}}), False),
            ("boolean metric", _run(result={"metrics": {"ok": True}}), False),
            ("non-finite metric", _run(result={"metrics": {"nse": float("nan")}}), False),
            ("missing actor", _run(actor=None), False),
            ("blank actor", _run(actor="   "), False),
            ("execution attribution instead of actor", _run(actor=None, executed_by="worker:camels"), True),
        ]
        for name, record, expected in cases:
            with self.subTest(name):
                self.assertMeasured(record, expected)

    def test_unknown_and_swapped_kind_class_pairs_are_rejected(self) -> None:
        cases = [
            ("run", "demo"), ("run", "model_suggestion"), ("run", "human_review"), ("run", "reproduction_report"),
            ("run", "measured"), ("run", "empirical"), ("reserved_evaluation", "development_estimate"),
            ("provider_run", "development_estimate"), ("reproduction_report", "independent_evaluation"),
            ("artifact", "independent_evaluation"),
        ]
        for kind, evidence_class in cases:
            with self.subTest(kind=kind, evidence_class=evidence_class):
                record = _run(evidence_class=evidence_class)
                record["kind"] = kind
                self.assertMeasured(record, False)

    def test_reserved_evaluation_requires_qualifying_accepted_development_run(self) -> None:
        stale_dev = _run("run-old", pinned=(OLD_HYPOTHESIS, DATA))
        failed_dev = _run("run-fail", status="failed")
        indep_dev = _run("run-indep", evidence_class="independent_evaluation")
        cases = [
            ("of accepted development run", _reserved(), ACCEPTED, True),
            ("failed evaluation", _reserved(status="failed"), ACCEPTED, False),
            ("of a non-accepted run", _reserved(_run("run-2")), ACCEPTED, False),
            ("accepted run on reopened inputs", _reserved(stale_dev), {**ACCEPTED, "analysis": stale_dev}, False),
            ("accepted run failed", _reserved(failed_dev), {**ACCEPTED, "analysis": failed_dev}, False),
            ("accepted run not a development estimate", _reserved(indep_dev),
             {**ACCEPTED, "analysis": indep_dev}, False),
            ("no accepted analysis", _reserved(), {"hypothesis": HYPOTHESIS, "data": DATA}, False),
        ]
        for name, record, accepted, expected in cases:
            with self.subTest(name):
                self.assertMeasured(record, expected, accepted=accepted)


class SyntheticLineageTests(unittest.TestCase):
    """T1/T2: a fixture relabeled as empirical is still synthetic."""

    def test_fixture_constants_match_protocol(self) -> None:
        self.assertEqual(FIXTURE_SHA256, DEMO_SHA256)
        self.assertEqual(FIXTURE_DATASET_ID, "oal.demo.v1")

    def test_relabeled_fixture_is_detected(self) -> None:
        def relabeled_data(**content: Any) -> dict[str, Any]:
            return _record("dat-1", "artifact", {"stage": "data", "content": {"kind": "observational", **content}})

        relabeled_run = _run(result={"metrics": {"prediction_mae": 0.4}, "method": {"id": "oal.fixture.mae"}})
        manifest_run = _run(result={"metrics": {"mae": 0.4}, "manifest": {"identifier": "oal.demo.v1"}})
        digest_run = _run(result={"metrics": {"mae": 0.4}, "dataset_sha256": FIXTURE_SHA256})
        cases = [
            ("fixture digest relabeled observational", {"data": relabeled_data(sha256=FIXTURE_SHA256)}, ()),
            ("fixture identifier", {"data": relabeled_data(identifier=FIXTURE_DATASET_ID)}, ()),
            ("simulated observation type", {"data": relabeled_data(observation_type="simulated")}, ()),
            ("synthetic flag", {"data": relabeled_data(synthetic=True)}, ()),
            ("illustrative study", {"hypothesis": _record("h", "artifact", {
                "content": {"study_type": "illustrative"}})}, ()),
            ("fixture method on an empirical-class run", {"analysis": relabeled_run}, ()),
            ("fixture manifest only in referenced records", {}, (manifest_run,)),
            ("fixture digest in run result", {}, (digest_run,)),
            ("demo evidence class", {"analysis": _run(evidence_class="demo")}, ()),
        ]
        for name, active, records in cases:
            with self.subTest(name):
                self.assertTrue(is_synthetic_lineage({**ACTIVE, **active}, records))
                candidate = (records[0] if records else _run("run-x"))
                self.assertFalse(is_measured_evidence_record(candidate, {**ACTIVE, **active}, ACCEPTED, records))

    def test_relabeled_fixture_run_alone_is_not_measured(self) -> None:
        run = _run(result={"metrics": {"prediction_mae": 0.4}, "method": {"id": "oal.fixture.mae"}})
        self.assertFalse(is_measured_evidence_record(run, {}, ACCEPTED))

    def test_synthetic_marker_in_pinned_accepted_inputs(self) -> None:
        fixture_data = _record("dat-1", "artifact", {"stage": "data", "content": {
            "kind": "observational", "sha256": FIXTURE_SHA256}})
        run = _run("run-f", pinned=(HYPOTHESIS, fixture_data))
        self.assertTrue(is_measured_evidence_record(_run("run-ok"), {}, ACCEPTED))
        self.assertFalse(is_measured_evidence_record(run, {}, {**ACCEPTED, "data": fixture_data}))
        fixture_dev = _run(result={"metrics": {"mae": 0.4}, "method": {"id": "oal.fixture.mae"}})
        self.assertFalse(is_measured_evidence_record(_reserved(fixture_dev), {},
                                                     {**ACCEPTED, "analysis": fixture_dev}))

    def test_empirical_lineage_is_not_synthetic(self) -> None:
        self.assertFalse(is_synthetic_lineage(ACTIVE, [DEV_RUN, _reserved()]))
        self.assertFalse(is_synthetic_lineage({}))

    def test_malformed_active_does_not_hide_marker(self) -> None:
        active = {"hypothesis": {"payload": None}, "junk": "text", "data": _record("d", "artifact", {
            "content": {"sha256": FIXTURE_SHA256}})}
        self.assertTrue(is_synthetic_lineage(active))
        for active in ({"hypothesis": {"payload": None}}, {"x": []}, [], None, "oops", {"a": {"payload": []}}):
            with self.subTest(active=active):
                self.assertFalse(is_synthetic_lineage(active, [None, 3, "x", {"payload": "str"}]))


MALFORMED: list[tuple[str, Any]] = [
    ("None", None), ("string", "run-1"), ("list", [DEV_RUN]), ("int", 7), ("empty dict", {}),
    ("payload is list", {"id": "r", "kind": "run", "payload": [1, 2]}),
    ("payload is string", {"id": "r", "kind": "run", "payload": "succeeded"}),
    ("payload missing", {"id": "r", "kind": "run"}),
    ("kind is list", {**DEV_RUN, "kind": ["run"]}),
    ("kind is dict", {**DEV_RUN, "kind": {"run": 1}}),
    ("evidence_class is list", _run(evidence_class=["development_estimate"])),  # type: ignore[arg-type]
    ("result is list", _run(result=[{"metrics": {"nse": 1}}])),
    ("metrics is list", _run(result={"metrics": [0.5]})),
    ("depends_on is dict", _run(depends_on={"id": "hyp-1"})),
    ("depends_on holds junk", _run(depends_on=[None, "hyp-1", 3, {"id": 4, "sha256": None}])),
    ("non-string ids", _run(depends_on=[{"id": 1, "sha256": 2}, {"id": ["d"], "sha256": {}}])),
    ("content is list", _record("d", "artifact", {"content": ["oal.demo.v1"]})),
    ("output is int", _record("p", "provider_run", {"status": "succeeded", "output": 5})),
]


class MalformedRecordTests(unittest.TestCase):
    """T1/T2: malformed nested journal records return False cleanly without raising."""

    def test_predicates_never_raise(self) -> None:
        for name, record in MALFORMED:
            with self.subTest(name):
                self.assertFalse(is_measured_evidence_record(record, ACTIVE, ACCEPTED))
                self.assertFalse(is_measured_evidence_record(record, None, None, None))  # type: ignore[arg-type]
                self.assertFalse(is_usable_model_proposal(record))
                for side in ("supporting", "counter", None, ["supporting"]):
                    self.assertFalse(reproduction_matches_claim_side(record, side))  # type: ignore[arg-type]
                is_synthetic_lineage({"x": record}, [record])

    def test_malformed_accepted_inputs(self) -> None:
        for accepted in ({}, {"hypothesis": None, "data": DATA}, {"hypothesis": "hyp-1", "data": DATA},
                         {"hypothesis": {"id": 1, "sha256": 2}, "data": DATA}, {"analysis": []}, []):
            with self.subTest(accepted=accepted):
                self.assertFalse(is_measured_evidence_record(DEV_RUN, ACTIVE, accepted))
                self.assertFalse(is_measured_evidence_record(_reserved(), ACTIVE, accepted))

    def test_inputs_are_not_mutated(self) -> None:
        before = copy.deepcopy((DEV_RUN, ACTIVE, ACCEPTED))
        is_measured_evidence_record(DEV_RUN, ACTIVE, ACCEPTED, [DEV_RUN])
        self.assertEqual((DEV_RUN, ACTIVE, ACCEPTED), before)


def _repro(outcome: Any, metrics: Any) -> dict[str, Any]:
    return _record("rep-1", "reproduction_report", {
        "actor": "operator", "reproducer": "lab-b", "analysis": _ref(DEV_RUN), "outcome": outcome,
        "independent_data": True, "evidence_class": "reproduction_report", "metrics": metrics})


class ReproductionReportTests(unittest.TestCase):
    """T1/T2: an operator-entered reproduction report as the sole citation."""

    def test_outcome_side_metrics_matrix(self) -> None:
        aligned = {("reproduced", "supporting"), ("failed", "counter"), ("contradictory", "counter")}
        for outcome in ("reproduced", "failed", "contradictory", "inconclusive"):
            for side in ("supporting", "counter"):
                for metrics_name, metrics in (("empty", {}), ("missing", None), ("non-empty", {"nse": 0.5})):
                    with self.subTest(outcome=outcome, side=side, metrics=metrics_name):
                        expected = (outcome, side) in aligned and metrics_name == "non-empty"
                        self.assertIs(reproduction_matches_claim_side(_repro(outcome, metrics), side), expected)

    def test_reproduction_is_never_measured_evidence(self) -> None:
        report = _repro("reproduced", {"nse": 0.5})
        self.assertNotIn(("reproduction_report", "reproduction_report"), MEASURED_KIND_CLASS_PAIRS)
        self.assertFalse(is_measured_evidence_record(report, ACTIVE, ACCEPTED))
        relabeled = copy.deepcopy(report)
        relabeled["payload"].update(evidence_class="independent_evaluation", status="succeeded",
                                    result={"metrics": {"nse": 0.5}})
        self.assertFalse(is_measured_evidence_record(relabeled, ACTIVE, ACCEPTED))

    def test_unknown_side_and_wrong_kind(self) -> None:
        self.assertFalse(reproduction_matches_claim_side(_repro("reproduced", {"nse": 1.0}), "neutral"))
        run = _run()
        run["payload"].update(outcome="reproduced", metrics={"nse": 1.0})
        self.assertFalse(reproduction_matches_claim_side(run, "supporting"))


class DigestPinTests(unittest.TestCase):
    """T1: a digest pin moved to another claim or to the opposite side never satisfies a citation."""

    RECORDS = {"run-1": DEV_RUN, "res-1": _reserved()}
    CLAIMS = [
        {"id": "claim-1", "evidence_ids": ["run-1"], "counter_evidence_ids": ["res-1"]},
        {"id": "claim-2", "evidence_ids": ["res-1"], "counter_evidence_ids": []},
    ]
    VALID = {
        ("claim-1", "supporting", "run-1"): DEV_RUN["sha256"],
        ("claim-1", "counter", "res-1"): RECORDS["res-1"]["sha256"],
        ("claim-2", "supporting", "res-1"): RECORDS["res-1"]["sha256"],
    }

    def reasons(self, pins: Any, claims: Any = None, records: Any = None) -> set[tuple[str, str, str, str]]:
        found = validate_claim_digest_pins(self.CLAIMS if claims is None else claims, pins,
                                           self.RECORDS if records is None else records)
        return {(e["claim_id"], e["side"], e["record_id"], e["reason"]) for e in found}

    def test_valid_pins(self) -> None:
        self.assertEqual(validate_claim_digest_pins(self.CLAIMS, self.VALID, self.RECORDS), [])

    def test_moved_and_wrong_pins(self) -> None:
        def without(key: tuple[str, str, str], **extra: str) -> dict[Any, str]:
            pins = {k: v for k, v in self.VALID.items() if k != key}
            pins.update({tuple(k.split("|")): v for k, v in extra.items()})  # type: ignore[misc]
            return pins

        sha_res = self.RECORDS["res-1"]["sha256"]
        cases = [
            ("moved to another claim", without(("claim-1", "supporting", "run-1"),
                                               **{"claim-2|supporting|run-1": DEV_RUN["sha256"]}),
             {("claim-1", "supporting", "run-1", "pin_misplaced")}),
            ("moved to opposite side", without(("claim-1", "counter", "res-1"),
                                               **{"claim-1|supporting|res-1": sha_res}),
             {("claim-1", "counter", "res-1", "pin_misplaced")}),
            ("missing everywhere", without(("claim-1", "supporting", "run-1")),
             {("claim-1", "supporting", "run-1", "missing_pin")}),
            ("stale digest", {**self.VALID, ("claim-2", "supporting", "res-1"): "0" * 64},
             {("claim-2", "supporting", "res-1", "digest_mismatch")}),
            ("other record's digest", {**self.VALID, ("claim-1", "supporting", "run-1"): sha_res},
             {("claim-1", "supporting", "run-1", "digest_mismatch")}),
        ]
        for name, pins, expected in cases:
            with self.subTest(name):
                self.assertEqual(self.reasons(pins), expected)

    def test_unknown_and_malformed_inputs(self) -> None:
        claims = [None, {"id": 3}, {"id": "c", "evidence_ids": "run-1"}, {"id": "d", "evidence_ids": [5]},
                  {"id": "e", "evidence_ids": ["ghost"]}]
        self.assertEqual(self.reasons({}, claims=claims), {
            ("", "", "", "malformed_claim"), ("c", "supporting", "", "malformed_citations"),
            ("d", "supporting", "", "malformed_record_id"), ("e", "supporting", "ghost", "unknown_record")})
        for pins, records in ((None, None), ([], []), ({("a",): "x", "bad": 1}, {"run-1": "sha"})):
            with self.subTest(pins=pins):
                found = validate_claim_digest_pins(self.CLAIMS, pins, records)  # type: ignore[arg-type]
                self.assertTrue(found)
                self.assertTrue(all(set(e) == {"claim_id", "side", "record_id", "reason"} for e in found))
        self.assertEqual(validate_claim_digest_pins(None, self.VALID, self.RECORDS), [])  # type: ignore[arg-type]


def _receipt(status: Any, output: Any, kind: str = "provider_run", **extra: Any) -> dict[str, Any]:
    return _record("prv-1", kind, {"role": "hypothesis", "status": status, "output": output, **extra})


class ProviderReceiptTests(unittest.TestCase):
    """T2: only succeeded receipts with non-blank suggestion content are usable proposals."""

    def test_receipt_table(self) -> None:
        text = {"hypothesis": "Monthly median beats persistence."}
        cases = [
            ("valid suggestion", _receipt("succeeded", text), True),
            ("nested list suggestion", _receipt("succeeded", {"items": [{"t": ""}, {"t": "x"}]}), True),
            ("plain string output", _receipt("succeeded", "A suggestion"), True),
            ("suggestion field", _receipt("succeeded", None, suggestion={"text": "y"}), True),
            ("empty dict", _receipt("succeeded", {}), False),
            ("None output", _receipt("succeeded", None), False),
            ("empty string", _receipt("succeeded", ""), False),
            ("whitespace", _receipt("succeeded", " \n\t"), False),
            ("blank leaves only", _receipt("succeeded", {"a": "", "b": ["  "], "c": {"d": None}}), False),
            ("numbers only", _receipt("succeeded", {"score": 3}), False),
            ("pending reservation", _receipt(None, text, kind="provider_reservation"), False),
            ("succeeded reservation kind", _receipt("succeeded", text, kind="provider_reservation"), False),
            ("failed with text", _receipt("failed", text), False),
            ("stale", _receipt("stale", None), False),
            ("stale_discarded with retained text", _receipt("stale_discarded", text), False),
            ("missing status", _receipt(None, text), False),
        ]
        for name, record, expected in cases:
            with self.subTest(name):
                self.assertIs(is_usable_model_proposal(record), expected)

    def test_deeply_nested_output_does_not_raise(self) -> None:
        deep: Any = "x"
        for _ in range(5000):
            deep = [deep]
        self.assertFalse(is_usable_model_proposal(_receipt("succeeded", deep)))

    def test_proposal_is_never_measured(self) -> None:
        receipt = _receipt("succeeded", {"text": "x"}, evidence_class="development_estimate",
                           actor="model", result={"metrics": {"nse": 1.0}}, depends_on=[_ref(HYPOTHESIS), _ref(DATA)])
        self.assertTrue(is_usable_model_proposal(receipt))
        self.assertFalse(is_measured_evidence_record(receipt, ACTIVE, ACCEPTED))


class FixtureJournalTests(workflow_tests.JournalCase):
    """A real fixture journal: synthetic lineage, never measured, whatever the run is relabeled as."""

    def test_real_fixture_journal(self) -> None:
        self.to_stage("validation")
        records = self.records()
        active, accepted = current_artifacts(records), accepted_inputs(records)
        run = accepted["analysis"]
        self.assertEqual((run["kind"], run["payload"]["status"]), ("run", "succeeded"))
        self.assertTrue(is_synthetic_lineage(active, records))
        self.assertFalse(is_measured_evidence_record(run, active, accepted, records))
        relabeled = copy.deepcopy(run)
        relabeled["payload"]["evidence_class"] = "development_estimate"
        relabeled["payload"]["result"]["evidence_class"] = "development_estimate"
        self.assertFalse(is_measured_evidence_record(relabeled, {}, accepted))
        self.assertFalse(is_measured_evidence_record(relabeled, {}, {}, [relabeled]))


class BackwardCompatibilityTests(unittest.TestCase):
    def test_existing_api_is_unchanged(self) -> None:
        self.assertEqual(evidence.evidence_level({}, {})["code"], "L0_proposed")
        self.assertEqual(evidence.claim_record_ids([{"evidence_ids": ["a"], "counter_evidence_ids": ["b", "a"]}]),
                         ["a", "b"])
        self.assertEqual(evidence.normalize_claims(None), [])


if __name__ == "__main__":
    unittest.main()
