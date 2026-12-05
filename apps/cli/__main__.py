"""Operator console. All writes require an explicit local command."""
import argparse
import json
import os
import sqlite3
import stat
import sys
from hashlib import sha256
from pathlib import Path
from tempfile import NamedTemporaryFile

from packages.discovery import accept, candidates, interchange, synthesis, triage, triage_history
from packages.discovery.arxiv import DEFAULT_RESULTS, SORTS, ArxivLookup
from packages.discovery.metadata import MetadataLookup
from packages.providers import PROVIDERS, ROLES, settings, suggest
from packages.research_core import camels_pilot, domains, variable_stars_pilot, workflow
from packages.research_core.config import default_data_dir
from packages.research_core.store import DOMAINS, Store
from workers.camels_kr import PilotError
from workers.variable_stars import PilotError as VariableStarsPilotError


def parser() -> argparse.ArgumentParser:
    app = argparse.ArgumentParser(prog="python -m apps.cli", description=__doc__)
    app.add_argument("--data-dir", type=Path, default=default_data_dir(),
                     help="private directory outside this checkout (default: OAL_DATA_DIR or user data directory)")
    commands = app.add_subparsers(dest="command", required=True)
    commands.add_parser("init", help="initialize or reopen the private lab")
    commands.add_parser("list", help="show stored project summaries")
    catalog = commands.add_parser("candidates", help="browse the bundled public catalogue")
    catalog.add_argument("--query", default="")
    catalog.add_argument("--domain", choices=DOMAINS)
    history = commands.add_parser("triage-history", help="inspect private human decisions for a candidate")
    history.add_argument("candidate_id")
    triage = commands.add_parser("triage", help="defer or decline a candidate at a reviewed revision")
    triage.add_argument("candidate_id")
    triage.add_argument("decision", choices=("deferred", "declined"))
    triage.add_argument("--triage-revision", type=int, required=True, help="latest local decision revision (0 for first review)")
    triage.add_argument("--actor", required=True)
    triage.add_argument("--reason", required=True)
    triage.add_argument("--sha256", required=True)
    triage.add_argument("--request-id", required=True)
    metadata = commands.add_parser("metadata", help="inspect private Crossref cache; --refresh makes one bounded network lookup")
    metadata.add_argument("domain", help="built-in or registered domain ID")
    selector = metadata.add_mutually_exclusive_group()
    selector.add_argument("--refresh", action="store_true", help="send the fixed public domain query to Crossref")
    selector.add_argument("--snapshot", type=int, help="read a previously saved lookup revision")
    commands.add_parser("domains", help="list built-in, registered and preset research domains")
    register = commands.add_parser("domain-register", help="register a reviewed benign custom research domain")
    source = register.add_mutually_exclusive_group(required=True)
    source.add_argument("--preset", choices=[item["id"] for item in domains.DOMAIN_PRESETS])
    source.add_argument("--input", type=Path, help="JSON object: id, label_en, label_ko, description, "
                        "default_query, arxiv_categories")
    register.add_argument("--attest-benign", action="store_true", required=True,
                          help="confirm this is a benign empirical research domain")
    register.add_argument("--revision", type=int, default=0, help="current revision when refining a domain")
    arxiv = commands.add_parser("arxiv-search", help="one bounded live arXiv query; stores an immutable snapshot")
    arxiv.add_argument("domain")
    arxiv.add_argument("--query", help="free-form public topic query (default: the domain's default query)")
    arxiv.add_argument("--max-results", type=int, default=DEFAULT_RESULTS)
    arxiv.add_argument("--category", action="append", dest="categories",
                       help="restrict to an arXiv category (repeatable; default: the domain's categories)")
    arxiv.add_argument("--all-categories", action="store_true", help="do not restrict categories")
    arxiv.add_argument("--sort", choices=SORTS, default="relevance")
    cache = commands.add_parser("arxiv-cache", help="read saved arXiv snapshots without a network call")
    cache.add_argument("--domain")
    cache.add_argument("--snapshot")
    cache.add_argument("--limit", type=int, default=20)
    synth = commands.add_parser("synthesize", help="propose grounded research gaps from a cached arXiv snapshot")
    synth.add_argument("domain")
    synth.add_argument("--snapshot", required=True)
    synth.add_argument("--arxiv-id", action="append", dest="arxiv_ids", help="limit to these papers (repeatable)")
    synth.add_argument("--focus", help="optional research focus sent to the chosen provider")
    synth.add_argument("--provider", choices=PROVIDERS, default="mock")
    synth.add_argument("--model")
    listing = commands.add_parser("synthesized", help="list stored model-synthesized candidates")
    listing.add_argument("--domain")
    synth_triage = commands.add_parser("synth-triage", help="defer or decline a synthesized candidate")
    synth_triage.add_argument("candidate_id")
    synth_triage.add_argument("decision", choices=("deferred", "declined"))
    synth_triage.add_argument("--triage-revision", type=int, required=True)
    synth_triage.add_argument("--sha256", required=True)
    synth_accept = commands.add_parser("synth-accept", help="open a project from a reviewed synthesized candidate")
    synth_accept.add_argument("candidate_id")
    synth_accept.add_argument("--sha256", required=True)
    synth_accept.add_argument("--triage-revision", type=int, default=0)
    synth_accept.add_argument("--checks", type=Path, required=True,
                              help="JSON object with source, novelty, data_rights, validation notes")
    provider = commands.add_parser("provider-settings", help="show or update provider endpoint, model and budgets")
    provider.add_argument("--set", action="append", default=[], metavar="KEY=VALUE",
                          help=f"one of {', '.join(settings.FIELDS)}; an empty VALUE resets to the default")
    provider.add_argument("--expected-revision", type=int)
    for command in (register, synth, synth_triage, synth_accept, provider):
        command.add_argument("--actor", required=command is not provider)
        command.add_argument("--request-id", required=command is not provider)
    register.add_argument("--reason", default="", help="optional local note for this domain registration")
    for command in (synth_triage, synth_accept):
        command.add_argument("--reason", required=True)
    commands.add_parser("eval-harness", help="run the offline safeguard evaluation in a disposable lab")
    verify = commands.add_parser("verify-export", help="verify a local export: repeat the synthetic fixture, or check "
                                 "an empirical bundle's digests, gates and labels without re-executing its data")
    verify.add_argument("--input", type=Path, required=True)
    imp = commands.add_parser("import-brief", help="validate a versioned public problem brief (data-only, no persistence)")
    imp.add_argument("--input", type=Path, required=True)
    example = commands.add_parser("fixture-template", help="print an illustrative stage input as JSON")
    example.add_argument("stage", choices=workflow.EXAMPLE_INPUTS)
    plan = commands.add_parser("camels-plan", help="print a proposed development pilot document for review, "
                               "or the read-only source retrieval recipe")
    plan.add_argument("stage", choices=("literature", "hypothesis", "retrieval"))
    prepare = commands.add_parser("camels-prepare", help="verify and store the pinned development gauge; report coverage")
    prepare.add_argument("--input", type=Path, required=True, help="original CAMELS-KR v1.1 gauge 1001620 CSV")
    reserved = commands.add_parser("camels-prepare-reserved",
                                   help="store the reserved gauge 2001655 CSV separately under its SHA-256 (header check only)")
    reserved.add_argument("--input", type=Path, required=True, help="original CAMELS-KR v1.1 gauge 2001655 CSV")
    reserved.add_argument("--sha256", help="expected SHA-256 of the reserved member, if known")
    s_plan = commands.add_parser("stars-plan", help="print a proposed variable-star pilot document for review")
    s_plan.add_argument("stage", choices=("literature", "hypothesis"))
    s_prep = commands.add_parser("stars-prepare", help="inventory and store a variable-star development light-curve CSV")
    s_prep.add_argument("--input", type=Path, required=True, help="seven-column variable-star CSV")
    s_prep.add_argument("--sha256", help="expected SHA-256, if known")
    s_res = commands.add_parser("stars-prepare-reserved",
                                help="store a reserved variable-star CSV separately under its SHA-256 (header check only)")
    s_res.add_argument("--input", type=Path, required=True, help="seven-column reserved variable-star CSV")
    s_res.add_argument("--sha256", help="expected SHA-256, if known")
    for name, help_text in [
        ("show", "inspect project and immutable history"),
        ("create", "open a human-scoped project"),
        ("accept", "open a project from a personally reviewed candidate snapshot"),
        ("submit", "submit a structured document for the active stage"),
        ("decide", "record a human gate decision for the active stage"),
        ("revise", "reopen an earlier stage with a recorded reason"),
        ("fixture", "execute the fixed synthetic numeric comparison"),
        ("camels-run", "execute the approved CAMELS-KR development comparison"),
        ("camels-eval-reserved", "score the accepted frozen development predictors once on the reserved gauge"),
        ("stars-run", "execute the approved variable-star cross-survey development comparison"),
        ("stars-eval-reserved", "apply the accepted frozen variable-star rule once on a reserved sample"),
        ("record-reproduction", "record an independent reproduction attempt of a succeeded run"),
        ("suggest", "request one bounded offline role suggestion"),
        ("approve-export", "authorize the current reviewed draft for local export only"),
        ("export", "write the approved local JSON bundle to private exports"),
        ("public-manifest", "build a sanitized schema_version 1 public result manifest preview for human review"),
    ]:
        command = commands.add_parser(name, help=help_text)
        if name not in {"create", "accept"}:
            command.add_argument("project_id")
        if name not in {"show", "create", "accept"}:
            command.add_argument("--revision", type=int, required=True, help="exact reviewed revision")
        if name not in {"show", "export", "public-manifest"}:
            command.add_argument("--actor", required=True, help="local operator name")
            command.add_argument("--request-id", required=True, help="unique per operation; reuse only for an exact retry")
        if name == "create":
            command.add_argument("--title", required=True)
            command.add_argument("--domain", required=True, help="built-in or registered domain ID")
            command.add_argument("--question", required=True)
        elif name == "accept":
            command.add_argument("candidate_id")
            command.add_argument("--sha256", required=True)
            command.add_argument("--triage-revision", type=int, default=0, help="latest local triage revision")
            command.add_argument("--checks", type=Path, required=True, help="JSON object with source, novelty, data_rights, validation notes")
            command.add_argument("--reason", required=True)
        elif name == "submit":
            command.add_argument("--input", type=Path, required=True, help="UTF-8 JSON object")
        elif name == "decide":
            command.add_argument("decision", choices=("accepted", "changes_requested", "paused", "rejected"))
            command.add_argument("--reason", required=True)
            command.add_argument("--outcome", default="not_evaluated",
                                 choices=("not_evaluated", "null", "inconclusive", "supportive", "contradictory"))
        elif name == "revise":
            command.add_argument("stage", choices=("literature", "hypothesis", "data", "analysis",
                                                   "validation", "manuscript", "review"))
            command.add_argument("--reason", required=True)
            command.add_argument("--question")
        elif name == "suggest":
            command.add_argument("role", choices=ROLES)
            command.add_argument("--retry-of")
            command.add_argument("--local-model", metavar="ALIAS", help="use this model on the operator’s direct loopback llama-server; default is mock")
            command.add_argument("--provider", choices=PROVIDERS,
                                 help="openai_compat uses the configured endpoint and default model")
        elif name in ("camels-eval-reserved", "stars-eval-reserved"):
            command.add_argument("--confirm-reserved-once", action="store_true", required=True,
                                 help="confirm this single use of the reserved holdout")
            command.add_argument("--reserved-sha256", help="choose a prepared reserved file by SHA-256")
        elif name == "record-reproduction":
            command.add_argument("--input", type=Path, required=True, help="UTF-8 JSON reproduction report")
        elif name == "approve-export":
            command.add_argument("--reason", required=True)
            command.add_argument("--rights-checked", action="store_true", required=True)
        elif name == "public-manifest":
            command.add_argument("--manifest-id", required=True, help="lowercase slug for the public result manifest")
            command.add_argument("--title", required=True)
            command.add_argument("--rights", required=True, help="public rights/reuse statement")
            command.add_argument("--candidate-id")
            command.add_argument("--domain")
            command.add_argument("--question")
    return app


def read_object(path: Path, max_bytes: int = 128 * 1024) -> dict:
    with os.fdopen(os.open(path, os.O_RDONLY | os.O_NONBLOCK), "rb") as stream:
        if not stat.S_ISREG(os.fstat(stream.fileno()).st_mode):
            raise ValueError("input must be a regular JSON file")
        raw = stream.read(max_bytes + 1)
    if len(raw) > max_bytes:
        raise ValueError(f"input exceeds the {max_bytes}-byte limit")

    def unique_fields(items):
        fields = dict(items)
        if len(fields) != len(items):
            raise ValueError("duplicate JSON field")
        return fields

    result = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_fields)
    if not isinstance(result, dict):
        raise ValueError("input must contain a JSON object")
    return result


def save_bundle(directory: Path, bundle: dict) -> dict:
    data = (json.dumps(bundle, sort_keys=True, ensure_ascii=False, indent=2, allow_nan=False) + "\n").encode()
    digest = sha256(data).hexdigest()
    parent = directory / "exports"
    parent.mkdir(mode=0o700, exist_ok=True)
    if parent.is_symlink() or not parent.is_dir():
        raise ValueError("exports must be a local private directory")
    dest = parent / f"{digest}.json"
    with NamedTemporaryFile(dir=parent) as temp:
        temp.write(data)
        temp.flush()
        os.fsync(temp.fileno())
        try:
            os.link(temp.name, dest)
        except FileExistsError:
            if dest.is_symlink() or not dest.is_file() or dest.stat().st_size != len(data) or dest.read_bytes() != data:
                raise ValueError("existing export differs from the approved bundle") from None
    folder = os.open(parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(folder)
    finally:
        os.close(folder)
    return {"path": str(dest), "sha256": digest, "bytes": len(data), "scope": "local_export_only"}


def parse_settings(pairs: list[str]) -> dict:
    """Parse KEY=VALUE pairs into typed provider settings. An empty value resets a key to its default."""
    updates: dict = {}
    for pair in pairs:
        key, sep, value = pair.partition("=")
        if not sep or key not in settings.FIELDS:
            raise ValueError(f"expected KEY=VALUE with KEY one of: {', '.join(settings.FIELDS)}")
        if value == "":
            updates[key] = None
        elif key in settings.BOUNDS:
            if not value.isdigit():
                raise ValueError(f"{key} must be an integer")
            updates[key] = int(value)
        elif key == "allow_remote":
            if value not in ("true", "false"):
                raise ValueError("allow_remote must be true or false")
            updates[key] = value == "true"
        else:
            updates[key] = value
    return updates


def execute(args):
    command = args.command
    if command == "candidates":
        return candidates(args.query, args.domain)
    if command == "fixture-template":
        return workflow.EXAMPLE_INPUTS[args.stage]
    if command == "camels-plan":
        if args.stage == "retrieval":
            return camels_pilot.retrieval()
        return camels_pilot.literature() if args.stage == "literature" else camels_pilot.hypothesis()
    if command == "stars-plan":
        return variable_stars_pilot.literature() if args.stage == "literature" else variable_stars_pilot.hypothesis()
    if command == "import-brief":
        return interchange.import_public_brief(read_object(args.input, max_bytes=interchange.MAX_BRIEF_BYTES))

    if command == "verify-export":
        return workflow.verify_bundle(read_object(args.input, max_bytes=2 * 1024 * 1024))
    if command == "eval-harness":
        from packages.evaluation import run_suite

        return run_suite()

    store = Store(args.data_dir)
    if command == "camels-prepare":
        return camels_pilot.prepare(store.directory, args.input)
    if command == "camels-prepare-reserved":
        return camels_pilot.prepare_reserved(store.directory, args.input, expected_sha256=args.sha256)
    if command == "stars-prepare":
        return variable_stars_pilot.prepare(store.directory, args.input, expected_sha256=args.sha256)
    if command == "stars-prepare-reserved":
        return variable_stars_pilot.prepare_reserved(store.directory, args.input, expected_sha256=args.sha256)
    if command == "triage-history":
        return triage_history(store, args.candidate_id)
    if command == "triage":
        return triage(store, args.candidate_id, args.actor, args.reason, args.request_id, decision=args.decision,
                      expected_sha256=args.sha256, expected_triage_revision=args.triage_revision)
    if command == "metadata":
        lookup = MetadataLookup(store)
        if args.refresh:
            return lookup.refresh(args.domain)
        if args.snapshot is not None:
            return lookup.snapshot(args.domain, args.snapshot)
        return lookup.cached(args.domain)
    if command == "domains":
        return domains.registry(store)
    if command == "domain-register":
        if args.preset:
            fields = dict(next(item for item in domains.DOMAIN_PRESETS if item["id"] == args.preset))
        else:
            fields = read_object(args.input)
        return domains.register(store, fields, actor=args.actor, rationale=args.reason,
                                safety_attestation=args.attest_benign, request_id=args.request_id,
                                expected_revision=args.revision)
    if command == "arxiv-search":
        categories = [] if args.all_categories else args.categories
        return ArxivLookup(store).search(args.domain, args.query, max_results=args.max_results,
                                         categories=categories, sort=args.sort)
    if command == "arxiv-cache":
        lookup = ArxivLookup(store)
        return lookup.snapshot(args.snapshot) if args.snapshot else lookup.snapshots(args.domain, limit=args.limit)
    if command == "synthesize":
        return synthesis.synthesize(store, domain=args.domain, snapshot_id=args.snapshot, actor=args.actor,
                                    request_id=args.request_id, arxiv_ids=args.arxiv_ids, focus=args.focus,
                                    provider=args.provider, model=args.model)
    if command == "synthesized":
        return synthesis.candidates(store, args.domain)
    if command == "synth-triage":
        return synthesis.triage(store, args.candidate_id, args.actor, args.reason, args.request_id,
                                decision=args.decision, expected_sha256=args.sha256,
                                expected_triage_revision=args.triage_revision)
    if command == "synth-accept":
        return synthesis.accept(store, args.candidate_id, args.actor, args.reason, args.request_id,
                                expected_sha256=args.sha256, checks=read_object(args.checks),
                                expected_triage_revision=args.triage_revision)
    if command == "provider-settings":
        if not args.set:
            return settings.effective(store)
        if not args.actor or not args.request_id:
            raise ValueError("--actor and --request-id are required with --set")
        return settings.save(store, parse_settings(args.set), actor=args.actor, request_id=args.request_id,
                             expected_revision=args.expected_revision)
    if command == "init":
        return {"directory": str(store.directory), "mode": "local"}
    if command == "list":
        return store.projects()
    if command == "create":
        return store.create_project(title=args.title, domain=args.domain, question=args.question,
                                    actor=args.actor, request_id=args.request_id)
    if command == "accept":
        return accept(store, args.candidate_id, args.actor, args.reason, args.request_id,
                      expected_sha256=args.sha256, checks=read_object(args.checks),
                      expected_triage_revision=args.triage_revision)
    if command == "show":
        project, records = store.read_project(args.project_id)
        return {"project": project, "records": records}
    if command == "export":
        return save_bundle(store.directory, workflow.export_bundle(store, args.project_id, args.revision))
    if command == "public-manifest":
        bundle = workflow.export_bundle(store, args.project_id, args.revision)
        manifest = interchange.build_public_result_manifest(
            bundle, manifest_id=args.manifest_id, title=args.title, rights_statement=args.rights,
            candidate_id=args.candidate_id, domain=args.domain, question=args.question,
        )
        return {
            "manifest": manifest,
            "canonical_json": interchange.canonical_manifest_json(manifest),
            "sha256": interchange.canonical_digest(manifest),
            "scope": "local_preview_only",
        }

    operation = (store, args.project_id, args.revision, args.request_id, args.actor)
    if command == "submit":
        return workflow.submit(*operation, read_object(args.input))
    if command == "decide":
        return workflow.decide(*operation, args.decision, args.reason, args.outcome)
    if command == "revise":
        return workflow.revise(*operation, args.stage, args.reason, question=args.question)
    if command == "fixture":
        return workflow.fixture(*operation)
    if command == "camels-run":
        return workflow.camels_development(*operation)
    if command == "camels-eval-reserved":
        project = workflow.camels_evaluate_reserved(*operation, confirm_reserved_once=args.confirm_reserved_once,
                                                    reserved_sha256=args.reserved_sha256)
        return {**project, "evaluation": workflow.reserved_evaluation_summary(store, args.project_id,
                                                                               project["revision"])}
    if command == "stars-run":
        return workflow.variable_stars_development(*operation)
    if command == "stars-eval-reserved":
        project = workflow.variable_stars_evaluate_reserved(
            *operation, confirm_reserved_once=args.confirm_reserved_once, reserved_sha256=args.reserved_sha256,
        )
        return {**project, "evaluation": workflow.reserved_evaluation_summary(store, args.project_id,
                                                                               project["revision"])}
    if command == "record-reproduction":
        return workflow.record_reproduction(*operation, read_object(args.input))
    if command == "suggest":
        options = {"retry_of": args.retry_of}
        if args.local_model is not None:
            options["local_model"] = args.local_model
        if args.provider is not None:
            options["provider"] = args.provider
        project = suggest(*operation, args.role, **options)
        runs = (r for r in reversed(store.records(args.project_id))
                if r["kind"] in ("provider_run", "provider_reservation")
                and r["payload"].get("request_id") == args.request_id)
        run = next(runs, None)
        return {**project, "invocation": {
            "id": run["id"] if run else None,
            "status": run["payload"]["status"] if run else "unknown",
            "observed_revision": run["revision"] if run else None,
        }}
    if command == "approve-export":
        return workflow.approve_export(*operation, args.reason, rights_checked=args.rights_checked)
    raise AssertionError(command)


def main(argv=None) -> int:
    app = parser()
    try:
        args = app.parse_args(argv)
        result = execute(args)
        print(json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False))
        if args.command in ("fixture", "camels-run", "stars-run") and result["status"] == "changes_requested":
            print("The computation failed. Its run record is saved; inspect it with show.", file=sys.stderr)
            return 1
        if args.command in ("camels-eval-reserved", "stars-eval-reserved") and result["evaluation"]["status"] != "succeeded":
            print("The reserved evaluation failed. Its record is saved; inspect it with show.", file=sys.stderr)
            return 1
        if args.command == "suggest" and result["invocation"]["status"] != "succeeded":
            print("The model invocation has no current successful result. Inspect the invocation record.", file=sys.stderr)
            return 1
        if args.command == "metadata" and args.refresh and result["last_error"]:
            print("The lookup failed. See the saved status and any previous snapshot above.", file=sys.stderr)
            return 1
        if args.command == "arxiv-search" and result["status"] != "ok":
            print("The arXiv search failed. The failed attempt is saved in the cache.", file=sys.stderr)
            return 1
        if args.command == "synthesize" and result["status"] != "succeeded":
            print("The synthesis produced no verified proposal. The attempt is saved; see error_code.", file=sys.stderr)
            return 1
        if args.command == "eval-harness" and not result["all_passed"]:
            print("One or more safeguard checks failed.", file=sys.stderr)
            return 1
        return 0
    except (ValueError, OSError, sqlite3.Error, PilotError, VariableStarsPilotError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
