"""Operator-initiated, metered suggestions for a single-investigator local lab."""
import hashlib
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from time import monotonic_ns

from packages.research_core.store import LabError, Store
from packages.research_core.workflow import accepted_inputs

from . import local, openai_compat, settings
from .adapters import ROLES, ArtifactRef, Completion, LocalInferenceError, MockProvider, RoleRequest, SuggestionProvider

# Defaults; an operator may configure other values within settings.BOUNDS.
MAX_PROJECT_CALLS = settings.DEFAULT_PROJECT_CALLS
MAX_ROLE_CALLS = settings.DEFAULT_ROLE_CALLS
MAX_SUGGESTION_CHARS = 1024
PROVIDERS = ("mock", "llama.cpp", "openai_compat")


def _valid_output(raw: object) -> bool:
    if not isinstance(raw, dict) or set(raw) != {"suggestion"}:
        return False
    value = raw["suggestion"]
    if not isinstance(value, str) or not value.strip() or len(value) > MAX_SUGGESTION_CHARS:
        return False
    try:
        encoded = value.encode("utf-8")
    except UnicodeEncodeError:
        return False
    return b"\x00" not in encoded


def _authorize_attempt(records: list[dict], role: str, inputs: list[dict], retry_of: str | None,
                       limits: tuple[int, int] | None = None) -> None:
    # A local reservation counts even if the client crashes after dispatch. The
    # terminal receipt for that reservation is accounting detail, not a second call.
    receipts = {r["payload"]["reservation_id"]: r for r in records
                if r["kind"] == "provider_run" and "reservation_id" in r["payload"]}
    attempts = [receipts.get(r["id"], r) for r in records if r["kind"] == "provider_reservation"
                or (r["kind"] == "provider_run" and "reservation_id" not in r["payload"])]
    role_runs = [item for item in attempts if item["payload"]["role"] == role]
    max_project, max_role = limits or (MAX_PROJECT_CALLS, MAX_ROLE_CALLS)
    if len(attempts) >= max_project or len(role_runs) >= max_role:
        raise LabError(f"Provider call budget exhausted ({max_project} per project, {max_role} per role); "
                       "an operator can raise the budget in provider settings.")
    latest = next((item for item in reversed(role_runs) if item["payload"]["inputs"] == inputs), None)
    required_parent = None
    if latest:
        prior = latest["payload"]
        if prior["status"] == "reserved" and datetime.now(UTC) < datetime.fromisoformat(prior["expires_at"]):
            raise LabError("A local inference reservation for this role and input is still active.")
        if prior["status"] in ("failed", "reserved", "stale"):
            required_parent = latest["id"]
    if retry_of != required_parent:
        raise LabError("A retry must identify the latest failed, stale or expired attempt for this input.")


def _execute(provider: SuggestionProvider, request: RoleRequest) -> dict:
    started = monotonic_ns()
    output = None
    error_code = None
    input_tokens = output_tokens = fingerprint = None
    try:
        raw = provider.suggest(request)
        if isinstance(raw, Completion):
            input_tokens, output_tokens, fingerprint = raw.input_tokens, raw.output_tokens, raw.fingerprint
            raw = raw.output
        if _valid_output(raw):
            output = raw
        else:
            error_code = "invalid_response"
    except LocalInferenceError as exc:
        error_code = str(exc)
    except Exception:
        # Errors from adapters may include credentials or source material.
        error_code = "adapter_error"
    return {
        "status": "failed" if error_code else "succeeded", "output": output, "error_code": error_code,
        "finished_at": datetime.now(UTC).isoformat(), "duration_ms": (monotonic_ns() - started) // 1_000_000,
        "input_tokens": input_tokens, "output_tokens": output_tokens, "system_fingerprint": fingerprint,
    }


def suggest(
    store: Store, project_id: str, revision: int, request_id: str,
    actor: str, role: str, *, retry_of: str | None = None, local_model: str | None = None,
    provider: str | None = None, exchange: openai_compat.Exchange | None = None,
) -> dict:
    """Record one reviewed role attempt.

    With no provider and no model the offline mock runs. ``local_model`` alone keeps the original
    direct llama.cpp route on 127.0.0.1:8080. ``provider="openai_compat"`` sends the same public
    payload to the operator-configured endpoint, using ``local_model`` or the configured default model.
    """
    if not isinstance(actor, str) or not actor.strip() or len(actor) > 120:
        raise LabError("Provide the operator's name (1 to 120 characters).")
    if not isinstance(role, str) or role not in ROLES:
        raise LabError("Choose a supported role: " + ", ".join(ROLES))
    if retry_of is not None and (not isinstance(retry_of, str) or not 1 <= len(retry_of) <= 128):
        raise LabError("Invalid retry record ID.")
    if provider is not None and provider not in PROVIDERS:
        raise LabError("Choose a provider: " + ", ".join(PROVIDERS))
    if provider is None:
        provider = "mock" if local_model is None else "llama.cpp"
    config = settings.effective(store)
    if provider == "mock" and local_model is not None:
        raise LabError("The mock provider takes no model name.")
    if provider == "llama.cpp" and local_model is None:
        raise LabError("Name the llama.cpp model alias to opt into local inference.")
    client = None
    if provider == "openai_compat":
        local_model = local_model or config["default_model"]
        if local_model is None:
            raise LabError("Configure a default model or name one for the OpenAI-compatible provider.")
        endpoint = openai_compat.parse_endpoint(config["endpoint_url"], allow_remote=config["allow_remote"])
        client = openai_compat.ChatClient(endpoint, config["api_key_env"], config["timeout_seconds"],
                                          exchange or openai_compat.http_exchange)
    limits = (config["max_project_calls"], config["max_role_calls"])
    allowed = store.allowed_domains()
    actor = actor.strip()
    route = ROLES[role]
    outbound = None
    request = None

    def apply(project: dict, records: list[dict]) -> tuple[dict, list[dict]]:
        nonlocal outbound, request
        if project["domain"] not in allowed or project["stage"] != route.stage:
            raise LabError(f"The {role} role requires a supported project at the {route.stage} stage.")
        if project["status"] not in ("draft", "review_pending", "changes_requested"):
            raise LabError("Resume this project before requesting suggestions.")
        accepted = accepted_inputs(records).get(route.input_stage)
        if accepted is None or accepted["kind"] != "artifact":
            raise LabError(f"A current accepted {route.input_stage} artifact is required.")
        reference = ArtifactRef(accepted["id"], accepted["revision"], accepted["sha256"])
        inputs = [asdict(reference)]
        _authorize_attempt(records, role, inputs, retry_of, limits)
        model = route.model if local_model is None else local_model
        request = RoleRequest(role, model, route.instruction, reference)
        now = datetime.now(UTC)
        payload = {
            "stage": route.stage, "actor": actor, "role": role, "model": model,
            "request_id": request_id, "expected_revision": revision, "inputs": inputs,
            "instruction": route.instruction,
            "instruction_sha256": hashlib.sha256(route.instruction.encode()).hexdigest(),
            "output_schema": "suggestion/v1", "evidence_class": "model_suggestion",
            "retry_of": retry_of, "started_at": now.isoformat(),
        }
        if provider == "mock":
            mock = MockProvider()
            payload.update(provider=mock.name, model_version=mock.version, estimated_cost_usd=0,
                           actual_cost_usd=0, **_execute(mock, request))
            return {}, [{"kind": "provider_run", "payload": payload}]
        if provider == "llama.cpp":
            outbound = local.build_request(project.get("origin"), local_model, route)
            lease = 2 * local.TIME_LIMIT + 10
            payload.update(provider=local.LocalProvider.name, adapter_version=local.LocalProvider.version)
        else:
            outbound = local.build_request(project.get("origin"), local_model, route,
                                           model_pattern=openai_compat.MODEL)
            lease = 2 * config["timeout_seconds"] + 10
            payload.update(provider=openai_compat.OpenAICompatProvider.name,
                           adapter_version=openai_compat.OpenAICompatProvider.version,
                           endpoint=client.endpoint.url, endpoint_remote=client.endpoint.remote,
                           api_key_env=config["api_key_env"])
        payload.update(model_version=None, estimated_cost_usd=None, actual_cost_usd=None, status="reserved",
                       expires_at=(now + timedelta(seconds=lease)).isoformat(), outbound=outbound,
                       outbound_sha256=hashlib.sha256(local.encode_request(outbound)).hexdigest())
        return {}, [{"kind": "provider_reservation", "payload": payload}]

    command_input = {"actor": actor, "role": role, "retry_of": retry_of}
    if local_model is not None:
        command_input["local_model"] = local_model
    if provider == "openai_compat":
        command_input["provider"] = provider
    project = store.mutate(project_id, revision, request_id, "suggest", command_input, apply)
    # An identical request is replayed by the store without calling apply.
    if outbound is not None:
        current, records = store.read_project(project_id)
        reservation = next(r for r in records if r["kind"] == "provider_reservation"
                           and r["payload"]["request_id"] == request_id)
        if (current["revision"] == reservation["revision"]
                and datetime.now(UTC) < datetime.fromisoformat(reservation["payload"]["expires_at"])):
            adapter = (local.LocalProvider(outbound) if provider == "llama.cpp"
                       else openai_compat.OpenAICompatProvider(outbound, client))
            result = _execute(adapter, request)
        else:
            result = {"status": "failed", "error_code": "reservation_expired", "output": None,
                      "duration_ms": 0, "finished_at": datetime.now(UTC).isoformat(),
                      "input_tokens": None, "output_tokens": None, "system_fingerprint": None}
        store.finish_provider_run(project_id, reservation["id"], result)
    return project
