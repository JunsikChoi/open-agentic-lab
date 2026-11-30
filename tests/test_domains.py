import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from packages.discovery import metadata
from packages.discovery.metadata import MetadataLookup
from packages.providers import suggest
from packages.research_core import domains
from packages.research_core.store import DOMAINS, Conflict, LabError, Store
from packages.research_core.workflow import EXAMPLE_INPUTS, decide, submit


def definition(**changes):
    item = {"id": "world_models", "label_en": "World Models & JEPA", "label_ko": "AI 월드 모델 (JEPA)",
            "description": "Latent predictive architectures evaluated on public benchmarks.",
            "default_query": "JEPA OR world model predictive architecture LeCun",
            "arxiv_categories": ["cs.AI", "cs.LG", "cs.CV"]}
    item.update(changes)
    return item


class SafetyGuardTests(unittest.TestCase):
    def test_builtins_presets_and_benign_near_misses_pass(self):
        for item in (*domains.BUILTIN_DOMAINS, *domains.DOMAIN_PRESETS):
            with self.subTest(domain=item["id"]):
                self.assertIsNone(domains.restricted_reason(*(str(v) for v in item.values())))
        for text in ("model exploits temporal structure", "explosive transients in time-domain surveys",
                     "active galactic nuclei variability", "white dwarf detonation light curves",
                     "cyanobacterial toxins in monitored lakes", "phishing email detection benchmark",
                     "self-supervised video world model", "materials property prediction",
                     "building load exploits seasonality", "influenza forecasting from surveillance counts"):
            with self.subTest(text=text):
                self.assertIsNone(domains.restricted_reason(text))
        for name in ("seawater_intrusion", "earthworm_ecology", "algal_toxins", "bomb_calorimetry",
                     "hackathon_outcomes", "world_models"):
            with self.subTest(name=name):
                self.assertIsNone(domains.restricted_reason(names=(name,)))

    def test_restricted_areas_are_refused_with_an_explanation(self):
        for text in ("pathogen enhancement", "gain-of-function virology", "bio_weapons", "synthetic biology",
                     "CRISPR gene drive", "malware analysis", "ransomware families", "zero-day exploit development",
                     "offensive_cyber", "vulnerability exploitation at scale", "weaponization of drones",
                     "explosives synthesis", "nerve agent dispersal", "uranium enrichment cascades",
                     "unsafe physical experiments at home", "Writing exploits for known CVEs",
                     "Engineering influenza virus variants with increased transmissibility",
                     "anthrax spore dispersal", "pipe bomb design", "DDoS attack tooling"):
            with self.subTest(text=text):
                self.assertIsNotNone(domains.restricted_reason(text))
                with self.assertRaisesRegex(LabError, "out of scope"):
                    domains.check_benign(text)
        # Short names carry no context, so bare hazard nouns are refused in slugs and labels.
        for name in ("software_exploits", "virus_engineering", "Hacking Lab", "pipe_bombs"):
            with self.subTest(name=name):
                self.assertIsNotNone(domains.restricted_reason(names=(name,)))
        self.assertIsNone(domains.restricted_reason("model exploits temporal structure"))


class RegistryTests(unittest.TestCase):
    def setUp(self):
        folder = TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.store = Store(Path(folder.name))

    def register(self, request_id="domain-1", **options):
        fields = options.pop("fields", definition())
        options.setdefault("safety_attestation", True)
        return domains.register(self.store, fields, actor="Investigator", rationale="Reviewed benign ML scope.",
                                request_id=request_id, **options)

    def test_preset_is_not_registered_until_the_operator_adds_it(self):
        registry = domains.registry(self.store)
        self.assertEqual([item["id"] for item in registry["builtin"]], list(DOMAINS))
        self.assertEqual(registry["custom"], [])
        self.assertEqual({item["id"] for item in registry["presets"]},
                         {"world_models", "materials_science", "computational_neuroscience"})
        self.assertFalse(any(item["registered"] for item in registry["presets"]))
        self.assertEqual(self.store.allowed_domains(), DOMAINS)
        with self.assertRaisesRegex(LabError, "register"):
            self.store.create_project(title="T", domain="world_models", question="Q?", actor="A", request_id="early")

    def test_registered_domain_works_for_projects_and_is_idempotent(self):
        first = self.register()
        self.assertEqual((first["revision"], first["actor"], first["safety_attestation"]), (1, "Investigator", True))
        self.assertEqual(self.register(), first)
        with self.assertRaises(Conflict):
            self.register(fields=definition(label_en="Changed"))
        self.assertEqual(self.store.allowed_domains(), (*DOMAINS, "world_models"))
        project = self.store.create_project(title="JEPA study", domain="world_models", actor="A",
                                            question="Do latent objectives transfer?", request_id="create")
        self.assertEqual(project["domain"], "world_models")
        preset = next(item for item in domains.registry(self.store)["presets"] if item["id"] == "world_models")
        self.assertTrue(preset["registered"])
        # Rationale is optional for personal local labs while safety checks still apply.
        no_note = domains.register(
            self.store, dict(next(p for p in domains.DOMAIN_PRESETS if p["id"] == "materials_science")),
            actor="A", safety_attestation=True, request_id="preset-no-note",
        )
        self.assertEqual((no_note["id"], no_note["rationale"]), ("materials_science", ""))

    def test_revisions_require_the_current_revision(self):
        self.register()
        with self.assertRaises(Conflict):
            self.register("refine-stale", fields=definition(default_query="V-JEPA"), expected_revision=0)
        second = self.register("refine", fields={**definition(default_query="V-JEPA"), "label_ko": None},
                               expected_revision=1)
        self.assertEqual(second["label_ko"], "World Models & JEPA")
        self.assertEqual(second["revision"], 2)
        custom, = self.store.custom_domains()
        self.assertEqual((custom["revision"], custom["default_query"]), (2, "V-JEPA"))

    def test_validation_and_attestation(self):
        for value in (None, False, "yes", 1):
            with self.subTest(attestation=value), self.assertRaisesRegex(LabError, "safety_attestation"):
                self.register(f"attest-{value}", safety_attestation=value)
        invalid = [definition(id="Bad-ID"), definition(id="x"), definition(id="hydrology"),
                   definition(label_en=" "), definition(arxiv_categories=["not a category"]),
                   definition(arxiv_categories="cs.LG"), {**definition(), "extra": 1},
                   definition(id="pathogen_studies"), definition(default_query="malware detection evasion"),
                   definition(id="software_exploits", description="Writing exploits for known CVEs"),
                   definition(id="virus_engineering", label_en="Virus engineering"),
                   definition(description="Offensive cyber operations research.")]
        for index, fields in enumerate(invalid):
            with self.subTest(fields=fields), self.assertRaises(LabError):
                self.register(f"invalid-{index}", fields=fields)
        with self.assertRaisesRegex(LabError, "out of scope"):
            domains.register(self.store, definition(), actor="A", rationale="Bioweapon defence", request_id="r",
                             safety_attestation=True)
        for evasive in (
            "biological\nengineering", "synthetic  biology", "synthetic-biology", "offensive-cyber",
            "cyber-warfare", "unsafe-physical-experiments", "mal\u200bware", "mal\u00adware",
            "\uff4d\uff41\uff4c\uff57\uff41\uff52\uff45", "bioengineering research", "bioweaponry study",
        ):
            with self.subTest(evasive=evasive):
                self.assertIsNotNone(domains.restricted_reason(evasive))
        for benign in ("exploits temporal structure", "explosive transients", "seawater_intrusion",
                       "bomb_calorimetry", "algal toxins", "JEPA world models"):
            with self.subTest(benign=benign):
                self.assertIsNone(domains.restricted_reason(benign))
        self.assertEqual(self.store.custom_domains(), [])

    def test_metadata_lookup_uses_custom_default_query(self):
        self.register()
        with patch.object(metadata, "_fetch", return_value=b'{"status":"ok","message-type":"work-list",'
                                                            b'"message":{"items":[]}}') as fetch:
            summary = MetadataLookup(self.store).refresh("world_models")
        fetch.assert_called_once_with(definition()["default_query"])
        self.assertEqual(summary["requested_query"], definition()["default_query"])
        with self.assertRaises(LabError):
            MetadataLookup(self.store).cached("materials_science")

    def test_role_suggestions_work_for_custom_domain_projects(self):
        self.register()
        project = self.store.create_project(title="JEPA study", domain="world_models", actor="A",
                                            question="Do latent objectives transfer?", request_id="create")
        project = submit(self.store, project["id"], 1, "submit", "A", EXAMPLE_INPUTS["literature"])
        project = decide(self.store, project["id"], project["revision"], "decide", "A", "accepted", "Reviewed.")
        suggest(self.store, project["id"], project["revision"], "suggest", "A", "methodologist")
        run = next(r for r in self.store.records(project["id"]) if r["kind"] == "provider_run")
        self.assertEqual(run["payload"]["status"], "succeeded")


if __name__ == "__main__":
    unittest.main()
