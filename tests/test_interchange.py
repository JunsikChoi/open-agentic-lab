"""Data-only public interchange and the Portal P1 results index.

Result manifests here are invented, public-only software fixtures generated in temporary directories.
Nothing in this file is a real research result, and no manifest file is committed to the repository.
"""
import hashlib
import json
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit

from apps.portal.build import build
from packages.discovery import candidates
from packages.discovery.interchange import (
    build_public_result_manifest, canonical_digest, canonical_manifest_json, import_public_brief,
    load_public_results, public_brief, revise_public_result_status, validate_public_brief,
    validate_public_brief_set, validate_public_result_manifest,
)
from packages.research_core import workflow
from packages.research_core.store import LabError
from tests.test_camels_pilot import StudyCase


def brief(**changes):
    row = next(c for c in candidates() if c["id"] == "variable-stars")
    return {**public_brief(row), **changes}


def resign(record):
    seed = {k: v for k, v in record.items() if k not in ("revision", "sha256", "catalogued_on", "schema_version", "kind")}
    return {**record, "sha256": canonical_digest(seed)}


def sample_manifest(manifest_id="invented-sample-a", **changes):
    """A hand-written public-only manifest for portal rendering tests. Every value is invented."""
    record = {
        "schema_version": 1, "kind": "public_result_manifest", "manifest_id": manifest_id,
        "candidate_id": "variable-stars", "domain": "observational_astronomy",
        "title": f"Invented software-test result {manifest_id}",
        "question": "Does the invented fixture render on the static portal?",
        "evidence_class": "development_estimate",
        "evidence_level": {"level": "L2", "code": "L2_development", "label_en": "Initial development result (L2)",
                           "label_ko": "개발 표본 초기 결과 (L2)"},
        "external_review": "not_obtained", "publication": "not_published",
        "outcome": "contradictory", "outcome_scope": "exploratory_development",
        "method": {"id": "oal.variable_stars.phase_template", "version": "1", "sha256": "a" * 64},
        "dataset": {"identifier": "Invented sample", "version": "test", "source": "https://example.org/invented",
                    "license": "CC0-1.0 (invented)", "sha256": "b" * 64, "units": "mag"},
        "metrics": {"template_mae": 0.21, "null_baseline_mae": 0.2, "median_phase_correlation": None,
                    "confirmed_count": 0},
        "claims": [{"text": "Invented claim for rendering only.", "claim_type": "descriptive",
                    "status": "contradicted", "limitations": "Invented."}],
        "reproductions_summary": {"total": 1, "independent_reproduced": 0, "conflicting": 1,
                                  "outcomes": [{"outcome": "failed", "independent_data": True}],
                                  "reserved_evaluations_recorded": 0, "reserved_evaluations_succeeded": 0},
        "limitations": ["Invented software fixture; not a research result."],
        "ai_disclosure": "Written by a software test.", "bundle_sha256": "c" * 64,
        "rights_statement": "Invented metadata released for software testing.", "status": "active",
    }
    record.update(changes)
    return {k: v for k, v in record.items() if v is not None}


def write_results(folder: Path, *manifests) -> Path:
    folder.mkdir()
    for manifest in manifests:
        (folder / f'{manifest["manifest_id"]}.json').write_text(canonical_manifest_json(manifest), encoding="utf-8")
    return folder


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag in ("a", "link"):
            self.links.append(dict(attrs))


class BriefTests(unittest.TestCase):
    def test_every_installed_brief_round_trips_as_identical_data_only_import(self):
        for row in candidates():
            with self.subTest(row["id"]):
                self.assertEqual(validate_public_brief(json.dumps(public_brief(row)).encode()), row)
                imported = import_public_brief(public_brief(row))
                self.assertEqual(imported["relation"], "identical_to_installed")
                self.assertEqual((imported["data_only"], imported["permissions_granted"],
                                  imported["executable_content"]), (True, [], "none"))
                self.assertEqual(imported["brief"], row)

    def test_invalid_briefs_are_refused(self):
        criteria = {**brief()["criteria"], "scope": 5}
        cases = {
            "rubric mismatch": brief(score=99),
            "criterion range": resign(brief(criteria={**brief()["criteria"], "scope": 6}, score=4 * 23)),
            "criteria changed without score": resign(brief(criteria=criteria)),
            "http link": resign(brief(source_url="http://arxiv.org/abs/2608.23688")),
            "credential link": resign(brief(data_url="https://user:secret@example.org/data")),
            "file link": resign(brief(data_url="file:///home/user/data.csv")),
            "script link": resign(brief(additional_data_urls=["javascript:alert(1)"])),
            "unknown field": resign(brief(run_command="make all")),
            "missing schema": {k: v for k, v in brief().items() if k != "schema_version"},
            "wrong schema": brief(schema_version=2),
            "wrong kind": brief(kind="tool_manifest"),
            "html text": resign(brief(summary="See <script>alert(1)</script>")),
            "entity text": resign(brief(summary="See &lt;b&gt;")),
            "local path": resign(brief(summary="Data at /home/alice/lab/x.csv")),
            "bad digest": brief(sha256="0" * 64),
            "tampered content": brief(question="Changed question?"),
            "unreviewed domain": resign(brief(domain="pathogen_engineering")),
            "status": resign(brief(status="curated")),
            "bad id": resign(brief(id="Variable_Stars")),
            "bad date": resign(brief(source_date="2026-02-30")),
            "bad revision": brief(revision=0),
            "bad catalogued date": brief(catalogued_on="yesterday"),
        }
        for name, record in cases.items():
            with self.subTest(name), self.assertRaises(LabError):
                validate_public_brief(record)
        raw = json.dumps(brief())
        with self.assertRaisesRegex(LabError, "duplicate field"):
            validate_public_brief(raw[:-1] + ', "id": "variable-stars"}')
        with self.assertRaisesRegex(LabError, "non-finite"):
            validate_public_brief(raw[:-1] + ', "score": NaN}')
        with self.assertRaises(LabError):
            validate_public_brief(b"x" * (64 * 1024 + 1))

    def test_revision_relations_conflicts_and_duplicates(self):
        newer = resign(brief(revision=2, question="A narrower revised question?"))
        self.assertEqual(import_public_brief(newer)["relation"], "newer_than_installed")
        self.assertEqual(import_public_brief(newer)["installed_revision"], 1)
        with self.assertRaisesRegex(LabError, "revision conflict"):
            import_public_brief(resign(brief(question="Silently changed question?")))
        fresh = resign(brief(id="new-question"))
        self.assertEqual(import_public_brief(fresh)["relation"], "not_in_installed_release")
        self.assertEqual(import_public_brief(newer, installed=[{**brief(), "revision": 3}])["relation"],
                         "older_than_installed")
        with self.assertRaisesRegex(LabError, "duplicate brief id"):
            validate_public_brief_set([brief(), brief()])
        self.assertEqual(len(validate_public_brief_set([brief(), fresh])), 2)


class ResultManifestTests(StudyCase):
    """Manifests built from real, disposable empirical export bundles with invented observations."""

    def bundle(self, outcome="contradictory", reproduce=True):
        project = self.reviewed_run(request_id=f"new-{outcome}-{reproduce}")
        if reproduce:
            project = self.reproduction(project, reproducer="Sentinel Reproducer Name",
                                        notes="Sentinel reproduction note")
        project = self.finish(project, outcome=outcome)
        return self.export(project)

    def test_manifest_contains_only_allowlisted_public_fields(self):
        project, bundle = self.bundle()
        manifest = build_public_result_manifest(
            bundle, manifest_id="camels-invented", title="Invented CAMELS fixture",
            rights_statement="Invented metadata for tests.", candidate_id="korean-streamflow")
        self.assertEqual(manifest["outcome"], "contradictory")
        self.assertEqual(manifest["domain"], "hydrology")
        self.assertEqual(manifest["evidence_level"]["level"], "L3")
        self.assertEqual((manifest["external_review"], manifest["publication"]), ("not_obtained", "not_published"))
        self.assertEqual(manifest["dataset"]["units"], "mm/day")
        self.assertEqual(manifest["method"]["id"], "oal.camels_kr.monthly_median")
        self.assertEqual(manifest["bundle_sha256"], bundle["approval"]["payload"]["bundle_sha256"])
        self.assertEqual(manifest["reproductions_summary"]["outcomes"],
                         [{"outcome": "reproduced", "independent_data": True}])
        self.assertEqual(set(manifest["claims"][0]), {"text", "claim_type", "status", "limitations"})
        serialized = canonical_manifest_json(manifest)
        private = [project["id"], "software test", "Sentinel Reproducer Name", "Sentinel reproduction note",
                   "Rights checked", "Disposable test journal", "Test draft", "dataset_matches_original",
                   "accessed_on", "rationale", "actor", str(self.store.directory)]
        records = self.store.records(project["id"])
        private += [r["id"] for r in records] + [r["sha256"] for r in records]
        for value in private:
            self.assertNotIn(value, serialized)
        self.assertEqual(validate_public_result_manifest(serialized), manifest)

    def negative(self, outcome):
        _, bundle = self.bundle(outcome=outcome, reproduce=False)
        manifest = build_public_result_manifest(bundle, manifest_id=f"m-{outcome}", title="Invented",
                                                rights_statement="Invented.", domain="hydrology")
        self.assertEqual(manifest["outcome"], outcome)
        self.assertNotIn("candidate_id", manifest)
        self.assertEqual(manifest["evidence_level"]["level"], "L2")

    def test_null_outcome_is_preserved(self):
        self.negative("null")

    def test_inconclusive_outcome_is_preserved(self):
        self.negative("inconclusive")

    def test_superseded_run_reproductions_are_excluded_from_manifest(self):
        project = self.reviewed_run(request_id="superseded-repro")
        pid = project["id"]
        project = self.reproduction(project)
        project = workflow.revise(self.store, pid, project["revision"], "reopen-analysis", "test", "analysis",
                                  "Rerun without reproduction")
        project = workflow.camels_development(self.store, pid, project["revision"], "run-second", "test")
        project = workflow.decide(self.store, pid, project["revision"], "g4-second", "test", "accepted", "test only")
        project = self.finish(project, outcome="null")
        _, bundle = self.export(project)
        manifest = build_public_result_manifest(bundle, manifest_id="revised-run", title="Revised run",
                                                rights_statement="Invented.", domain="hydrology")
        self.assertEqual(manifest["evidence_level"]["level"], "L2")
        self.assertEqual(manifest["reproductions_summary"], {
            "total": 0, "independent_reproduced": 0, "conflicting": 0, "outcomes": [],
            "reserved_evaluations_recorded": 0, "reserved_evaluations_succeeded": 0,
        })

    def test_demo_synthetic_tampered_and_private_content_is_refused(self):
        _, bundle = self.bundle(reproduce=False)
        common = {"manifest_id": "x", "title": "Invented", "rights_statement": "Invented.", "domain": "hydrology"}
        with self.assertRaisesRegex(LabError, "synthetic walkthroughs"):
            build_public_result_manifest({"contents": {"kind": "synthetic_software_walkthrough"}}, **common)
        tampered = json.loads(json.dumps(bundle))
        tampered["contents"]["outcome"] = "supportive"
        with self.assertRaises(LabError):
            build_public_result_manifest(tampered, **common)
        with self.assertRaisesRegex(LabError, "domain"):
            build_public_result_manifest(bundle, **{**common, "candidate_id": "korean-streamflow",
                                                    "domain": "energy_data"})
        with self.assertRaisesRegex(LabError, "private local path"):
            build_public_result_manifest(bundle, **{**common, "title": "Copied from /home/alice/lab"})
        with self.assertRaisesRegex(LabError, "status_note"):
            build_public_result_manifest(bundle, **{**common, "status": "retracted"})
        verified = build_public_result_manifest(
            bundle, **common, external_review={"status": "human_verified_reference", "checked_on": "2026-11-29",
                                               "reference_url": "https://example.org/review",
                                               "note": "Invented reference for tests."})
        self.assertEqual(verified["external_review"]["status"], "human_verified_reference")


class ManifestValidationTests(unittest.TestCase):
    def test_allowlist_labels_and_lifecycle(self):
        good = validate_public_result_manifest(sample_manifest())
        self.assertEqual(good["outcome"], "contradictory")
        level_demo = {"level": "DEMO", "code": "synthetic_demo", "label_en": "x", "label_ko": "x"}
        cases = {
            "unknown field": sample_manifest(project_id="1234"),
            "private path field": sample_manifest(local_path="/home/alice/x"),
            "demo class": sample_manifest(evidence_class="demo"),
            "synthetic class": sample_manifest(evidence_class="synthetic_walkthrough"),
            "model suggestion class": sample_manifest(evidence_class="model_suggestion"),
            "human record class": sample_manifest(evidence_class="human_record"),
            "demo level": sample_manifest(evidence_level=level_demo),
            "L1 level": sample_manifest(evidence_level={"level": "L1", "code": "L1_reviewed", "label_en": "x",
                                                        "label_ko": "x"}),
            "L3 without independent repro": sample_manifest(
                evidence_level={"level": "L3", "code": "L3_reproduced", "label_en": "L3", "label_ko": "L3"}),
            "L2 with independent repro": sample_manifest(
                reproductions_summary={"total": 1, "independent_reproduced": 1, "conflicting": 0,
                                       "outcomes": [{"outcome": "reproduced", "independent_data": True}],
                                       "reserved_evaluations_recorded": 0, "reserved_evaluations_succeeded": 0}),
            "level mismatch": sample_manifest(evidence_level={"level": "L3", "code": "L2_empirical",
                                                              "label_en": "x", "label_ko": "x"}),
            "unverified review": sample_manifest(external_review="peer_reviewed"),
            "unverified publication": sample_manifest(publication="published"),
            "outcome": sample_manifest(outcome="positive"),
            "html": sample_manifest(title="<img src=x onerror=alert(1)>"),
            "path in limitation": sample_manifest(limitations=["See C:\\Users\\alice\\lab"]),
            "colon path": sample_manifest(limitations=["path:/home/alice/lab"]),
            "bracket path": sample_manifest(limitations=["[/home/alice/lab]"]),
            "lab path": sample_manifest(ai_disclosure="Stored in ~/.local/share/open-agentic-lab"),
            "http source": sample_manifest(dataset={**sample_manifest()["dataset"], "source": "http://x.org"}),
            "localhost source": sample_manifest(dataset={**sample_manifest()["dataset"], "source": "https://localhost/x"}),
            "loopback ip source": sample_manifest(dataset={**sample_manifest()["dataset"], "source": "https://127.0.0.1:8766/x"}),
            "ipv6 loopback source": sample_manifest(dataset={**sample_manifest()["dataset"], "source": "https://[::1]/x"}),
            "single label host": sample_manifest(dataset={**sample_manifest()["dataset"], "source": "https://intranet/x"}),
            "nan metric": sample_manifest(metrics={"x": float("nan")}),
            "claim id leak": sample_manifest(claims=[{**sample_manifest()["claims"][0], "evidence_ids": ["r1"]}]),
            "repro counts": sample_manifest(reproductions_summary={
                **sample_manifest()["reproductions_summary"], "conflicting": 0}),
            "retracted without note": sample_manifest(status="retracted"),
            "corrected without note": sample_manifest(status="corrected"),
            "correction without note": sample_manifest(supersedes_manifest_id="older"),
            "self supersede": sample_manifest(supersedes_manifest_id="invented-sample-a", status_note="x"),
            "schema": sample_manifest(schema_version=2),
            "kind": sample_manifest(kind="empirical_local_bundle"),
        }
        for name, record in cases.items():
            with self.subTest(name), self.assertRaises(LabError):
                validate_public_result_manifest(record)
        for text in ("Template MAE < flat-null MAE on 3 of 4 objects", "p < 0.05", "a<0.5", "R&D effort"):
            with self.subTest(text):
                validate_public_result_manifest(sample_manifest(limitations=[text]))
        for text in ("<script>x</script>", "</b>", "<img src=x>", "&#60;script", "file:///etc/passwd"):
            with self.subTest(text), self.assertRaises(LabError):
                validate_public_result_manifest(sample_manifest(limitations=[text]))
        retracted = revise_public_result_status(good, status="retracted", status_note="Invented retraction.")
        self.assertEqual((retracted["status"], retracted["outcome"]), ("retracted", "contradictory"))
        with self.assertRaises(LabError):
            revise_public_result_status(good, status="active", status_note="x")

    def test_results_directory_rules(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            old = sample_manifest("old-entry", status="corrected", status_note="Corrected metric units.")
            new = sample_manifest("new-entry", supersedes_manifest_id="old-entry", status_note="Fixes units.")
            loaded = load_public_results(write_results(root / "ok", old, new))
            self.assertEqual([m["manifest_id"] for m in loaded], ["new-entry", "old-entry"])
            bad_sets = {
                "dangling": [new],
                "still active": [sample_manifest("old-entry"), new],
                "double": [old, new, sample_manifest("other", supersedes_manifest_id="old-entry", status_note="x")],
                "two cycle": [
                    sample_manifest("cyc-a", status="corrected", supersedes_manifest_id="cyc-b", status_note="x"),
                    sample_manifest("cyc-b", status="corrected", supersedes_manifest_id="cyc-a", status_note="y"),
                ],
                "three cycle": [
                    sample_manifest("c-1", status="corrected", supersedes_manifest_id="c-2", status_note="x"),
                    sample_manifest("c-2", status="corrected", supersedes_manifest_id="c-3", status_note="y"),
                    sample_manifest("c-3", status="corrected", supersedes_manifest_id="c-1", status_note="z"),
                ],
                "unknown candidate": [sample_manifest(candidate_id="not-listed")],
                "candidate domain": [sample_manifest(domain="hydrology")],
            }
            for name, manifests in bad_sets.items():
                with self.subTest(name), self.assertRaises(LabError):
                    load_public_results(write_results(root / name.replace(" ", "-"), *manifests))
            misnamed = root / "misnamed"
            misnamed.mkdir()
            (misnamed / "other.json").write_text(json.dumps(sample_manifest()))
            with self.assertRaisesRegex(LabError, "named after"):
                load_public_results(misnamed)
            linked = root / "linked"
            linked.mkdir()
            (linked / "invented-sample-a.json").symlink_to(root / "ok" / "new-entry.json")
            with self.assertRaises(LabError):
                load_public_results(linked)


class PortalResultsTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)

    def test_default_build_lists_zero_results(self):
        build(self.root / "site")
        self.assertIn("0 reviewed entries", (self.root / "site" / "results.html").read_text())
        self.assertIn("0건", (self.root / "site" / "results.ko.html").read_text())
        self.assertFalse(list((self.root / "site").glob("result-*")))
        empty = self.root / "empty"
        empty.mkdir()
        build(self.root / "site-empty", results_dir=empty)
        site, bare = self.root / "site", self.root / "site-empty"
        self.assertEqual({p.relative_to(site): p.read_bytes() for p in site.rglob("*") if p.is_file()},
                         {p.relative_to(bare): p.read_bytes() for p in bare.rglob("*") if p.is_file()})

    def test_results_index_detail_pages_corrections_and_downloads(self):
        old = sample_manifest("old-entry", status="corrected", status_note="Invented correction notice.")
        new = sample_manifest("new-entry", outcome="null", supersedes_manifest_id="old-entry",
                              status_note="Invented corrected version.")
        gone = sample_manifest(
            "gone-entry", outcome="supportive", status="retracted",
            status_note="Invented retraction notice.",
            evidence_level={"level": "L3", "code": "L3_reproduced",
                            "label_en": "Independently reproduced (L3)",
                            "label_ko": "독립 재현 확인 (L3)"},
            reproductions_summary={"total": 1, "independent_reproduced": 1, "conflicting": 0,
                                   "outcomes": [{"outcome": "reproduced", "independent_data": True}],
                                   "reserved_evaluations_recorded": 0, "reserved_evaluations_succeeded": 0},
        )
        own = sample_manifest(
            "own-question", outcome="inconclusive", candidate_id=None, domain="hydrology",
            reproductions_summary={"total": 0, "independent_reproduced": 0, "conflicting": 0, "outcomes": [],
                                   "reserved_evaluations_recorded": 0, "reserved_evaluations_succeeded": 0},
            external_review={"status": "human_verified_reference", "checked_on": "2026-11-29",
                             "reference_url": "https://example.org/review", "note": "Human review note."},
            publication={"status": "preprint", "checked_on": "2026-11-29",
                         "reference_url": "https://example.org/preprint", "note": "Preprint record."},
            limitations=["Invented software fixture; not a research result.", 'MAE < 0.5 & "quoted" limit'],
        )
        site = self.root / "site"
        build(site, results_dir=write_results(self.root / "results", old, new, gone, own))

        index = (site / "results.html").read_text()
        self.assertIn("4 entries listed after manual catalogue review", index)
        self.assertIn("not peer review", index)
        for label in ("Contradictory", "Null", "Supportive", "Inconclusive", "Corrected", "Retracted",
                      "Not peer-reviewed", "L2", "L3"):
            self.assertIn(label, index)
        index_ko = (site / "results.ko.html").read_text()
        for label in ("반대", "효과 없음", "지지", "결론 유보", "정정됨", "철회됨", "동료 심사 전"):
            self.assertIn(label, index_ko)

        for manifest in (old, new, gone, own):
            slug = f'result-{manifest["manifest_id"]}'
            download = site / f"{slug}.json"
            self.assertEqual(download.read_text(), canonical_manifest_json(manifest))
            self.assertEqual(json.loads(download.read_text()), manifest)
            page = (site / f"{slug}.html").read_text()
            self.assertIn(f'download href="{slug}.json"', page)
            self.assertIn(canonical_digest(manifest), page)
            self.assertIn("Invented software fixture; not a research result.", page)
            self.assertTrue((site / f"{slug}.ko.html").is_file())
        old_page = (site / "result-old-entry.html").read_text()
        self.assertIn("Invented correction notice.", old_page)
        self.assertIn('href="result-new-entry.html"', old_page)
        self.assertIn('href="result-old-entry.html"', (site / "result-new-entry.html").read_text())
        self.assertIn("Invented retraction notice.", (site / "result-gone-entry.html").read_text())
        self.assertIn('href="variable-stars.html"', old_page)
        own_page = (site / "result-own-question.html").read_text()
        self.assertIn("Researcher&#x27;s own question", own_page)
        self.assertNotIn("<ul></ul>", own_page)
        self.assertIn("Human-verified reference", own_page)
        self.assertIn("Preprint", own_page)
        self.assertIn("MAE &lt; 0.5 &amp; &quot;quoted&quot; limit", own_page)
        own_ko = (site / "result-own-question.ko.html").read_text()
        self.assertIn("탐색적 개발 표본", own_ko)
        self.assertIn("개발 표본 추정", own_ko)
        self.assertIn("사람이 확인한 참고자료", own_ko)
        self.assertIn("프리프린트", own_ko)
        self.assertIn("서술적", own_ko)
        self.assertIn("반박됨", own_ko)
        self.assertIn("실패", (site / "result-old-entry.ko.html").read_text())

        detail = (site / "variable-stars.html").read_text()
        self.assertIn("3 listed result(s) and 3 recorded reproduction(s)", detail)
        for slug in ("result-old-entry.html", "result-new-entry.html", "result-gone-entry.html"):
            self.assertIn(f'href="{slug}"', detail)
        self.assertIn("No reviewed result is listed", (site / "korean-streamflow.html").read_text())
        self.assertIn("연결된 공개 결과는 3건", (site / "variable-stars.ko.html").read_text())

        for page in site.glob("*.html"):
            parser = Links()
            parser.feed(page.read_text())
            for link in parser.links:
                parts = urlsplit(link.get("href", ""))
                if parts.path and not parts.scheme:  # a bare "#fragment" stays on the same page
                    self.assertTrue((site / parts.path).is_file(), f"Broken link in {page.name}: {link['href']}")
        self.assertEqual(hashlib.sha256((site / "portal.css").read_bytes()).hexdigest(),
                         hashlib.sha256(Path("apps/portal/portal.css").read_bytes()).hexdigest())

    def test_invalid_results_stop_the_build_before_writing(self):
        results = write_results(self.root / "results", sample_manifest(evidence_class="demo"))
        with self.assertRaises(LabError):
            build(self.root / "site", results_dir=results)
        self.assertFalse((self.root / "site").exists())
        collide = write_results(self.root / "collide", sample_manifest("variable-stars"))
        build(self.root / "ok", results_dir=collide)
        self.assertTrue((self.root / "ok" / "result-variable-stars.html").is_file())


if __name__ == "__main__":
    unittest.main()
