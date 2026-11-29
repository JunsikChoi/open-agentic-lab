"""Typed adapter boundary for local, operator-initiated suggestions."""
from dataclasses import dataclass
from types import MappingProxyType
from typing import Protocol


@dataclass(frozen=True)
class Role:
    stage: str
    input_stage: str
    model: str
    instruction: str


ROLES = MappingProxyType({
    "methodologist": Role(
        "hypothesis", "literature", "mock-design",
        "Specify a competing explanation and the observation that would distinguish it.",
    ),
    "data_curator": Role(
        "data", "hypothesis", "mock-design",
        "Record units, exclusions and the partition before inspecting any held-out values.",
    ),
    "writer": Role(
        "manuscript", "validation", "mock-editor",
        "Link each substantive sentence to an accepted record and disclose remaining limitations.",
    ),
    "reviewer": Role(
        "review", "manuscript", "mock-critic",
        "Check the draft for unsupported claims, counter-evidence and qualification of any null result.",
    ),
})


@dataclass(frozen=True)
class ArtifactRef:
    id: str
    revision: int
    sha256: str


@dataclass(frozen=True)
class RoleRequest:
    role: str
    model: str
    instruction: str
    input_ref: ArtifactRef


class SuggestionProvider(Protocol):
    name: str
    version: str

    def suggest(self, request: RoleRequest) -> object:
        """Return a structured suggestion for inspection by the application."""
        ...


class MockProvider:
    """Fixed local response with no dependencies, tools or research content access."""

    name = "mock"
    version = "1"

    def suggest(self, request: RoleRequest) -> dict[str, str]:
        label = f"{request.input_ref.id} (revision {request.input_ref.revision})"
        return {"suggestion": f"Review {label}. {request.instruction}"}


class LocalInferenceError(Exception):
    """Safe inference error code for the journal; never carries response text or credentials."""


@dataclass(frozen=True)
class Completion:
    output: object
    input_tokens: int | None
    output_tokens: int | None
    fingerprint: str | None
    response_model: str | None = None
