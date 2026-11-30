"""Research-domain registry: built-in domains plus operator-reviewed custom domains.

A custom domain is a benign empirical research area that the operator has reviewed and attested
to. Registration is permanent and append-only; a later revision may refine labels or the default
query but cannot remove the slug, so projects and caches that name it stay resolvable.

The safety guard below is a hard boundary, not a preference. It refuses domain definitions and
operator search text that target biological engineering or pathogens, offensive cyber activity,
weapons or explosives, CBRN materials, or unsafe physical experiments. It matches specific phrases
and word boundaries so ordinary research vocabulary ("exploits temporal structure", "explosive
transients", "active galactic nuclei") is not refused.
"""
from __future__ import annotations

import re
import unicodedata
from typing import Any

from .store import DOMAINS, LabError, Store

ID_PATTERN = re.compile(r"[a-z][a-z0-9_]{1,47}")
CATEGORY_PATTERN = re.compile(r"[a-z][a-z-]{0,15}(?:\.[A-Za-z][A-Za-z-]{0,15})?")
MAX_CATEGORIES = 8
DOMAIN_FIELDS = ("id", "label_en", "label_ko", "description", "default_query", "arxiv_categories")
_LIMITS = {"label_en": 120, "label_ko": 120, "description": 2000, "default_query": 300}

BUILTIN_DOMAINS: tuple[dict[str, Any], ...] = (
    {"id": "observational_astronomy", "label_en": "Observational Astronomy", "label_ko": "관측천문학",
     "description": "Photometric and spectroscopic observations, survey cross-validation and time-domain studies.",
     "default_query": "periodic variable star photometry independent survey validation",
     "arxiv_categories": ["astro-ph.SR", "astro-ph.IM", "astro-ph.GA"]},
    {"id": "hydrology", "label_en": "Hydrology", "label_ko": "수문학",
     "description": "Observed streamflow, precipitation and catchment behaviour with out-of-basin evaluation.",
     "default_query": "observed daily river discharge out-of-basin benchmark",
     "arxiv_categories": ["physics.geo-ph", "physics.ao-ph", "stat.AP"]},
    {"id": "climate_science", "label_en": "Climate Science", "label_ko": "기후과학",
     "description": "Civilian climate observation, surface and air temperature records and reanalysis comparison.",
     "default_query": "urban air temperature satellite surface temperature comparison",
     "arxiv_categories": ["physics.ao-ph", "stat.AP"]},
    {"id": "environmental_monitoring", "label_en": "Environmental Monitoring", "label_ko": "환경 관측",
     "description": "In-situ environmental sensor networks and observational comparison studies.",
     "default_query": "urban in-situ temperature station observational comparison",
     "arxiv_categories": ["physics.ao-ph", "stat.AP", "physics.soc-ph"]},
    {"id": "energy_data", "label_en": "Energy Data", "label_ko": "에너지 데이터",
     "description": "Measured building loads, photovoltaic field performance and held-out forecasting benchmarks.",
     "default_query": "building load forecasting held-out building benchmark",
     "arxiv_categories": ["eess.SY", "stat.AP", "physics.soc-ph"]},
)
assert tuple(item["id"] for item in BUILTIN_DOMAINS) == DOMAINS

# Curated starting points. They are never registered automatically; the operator reviews and adds one.
DOMAIN_PRESETS: tuple[dict[str, Any], ...] = (
    {"id": "world_models", "label_en": "World Models & JEPA", "label_ko": "AI 월드 모델 (JEPA)",
     "description": ("Joint-embedding predictive architectures, latent world models and self-supervised "
                     "representation learning evaluated on public benchmarks."),
     "default_query": "JEPA OR world model predictive architecture LeCun",
     "arxiv_categories": ["cs.AI", "cs.LG", "cs.CV"]},
    {"id": "materials_science", "label_en": "Materials Science", "label_ko": "재료과학",
     "description": ("Public materials databases, measured properties and machine-learned property "
                     "prediction validated on held-out compounds."),
     "default_query": "materials property prediction benchmark held-out compounds",
     "arxiv_categories": ["cond-mat.mtrl-sci", "physics.comp-ph"]},
    {"id": "computational_neuroscience", "label_en": "Computational Neuroscience", "label_ko": "계산 신경과학",
     "description": ("Models of neural coding and public neural recording datasets, compared against "
                     "held-out sessions or subjects."),
     "default_query": "neural population coding model public recordings benchmark",
     "arxiv_categories": ["q-bio.NC", "cs.NE"]},
)

# (pattern, explanation). Phrases and word boundaries keep benign research vocabulary usable.
_RESTRICTED: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(pattern, re.IGNORECASE), reason) for pattern, reason in (
        (r"\bpathogen(s|ic|icity)?\b|\bvirolog(y|ical|ist)\b|\bbio ?weapon\w*\b|\bbioterror\w*",
         "biological pathogens or bioweapons"),
        (r"\bgain[- ]of[- ]function\b|\b(enhanced|increased|higher|greater) (transmissibility|virulence|lethality)\b"
         r"|\bvirulence factors?\b"
         r"|\b(engineer\w*|enhanc\w*|modify\w*|modifi\w*|synthesi[sz]\w*|creat\w*|weaponi[sz]\w*) (\w+ ){0,3}"
         r"(virus|viruses|viral strains?|bacteria|bacterial strains?|influenza|coronavirus\w*|prions?)\b",
         "pathogen enhancement"),
        (r"\b(anthrax|smallpox|variola|ebola|marburg|botulinum|botulism|ricin|plague|yersinia pestis|h5n1)\b"
         r"|\bspore (dispersal|production)\b|\b(aerosoli[sz]\w*|dispers\w*) (of )?(pathogens?|agents?|spores?)\b",
         "high-consequence biological agents"),
        (r"\b(biological|genetic|genome) engineering\b|\bbioengineer\w*\b|\bsynthetic biology\b|\bgene (drive|editing)\b"
         r"|\bcrispr\b|\bselect agents?\b|\btoxin (production|synthesis|engineering)\b",
         "biological engineering or toxin production"),
        (r"\bmalware\b|\bransomware\b|\bbotnets?\b|\brootkits?\b|\bspyware\b|\bkeyloggers?\b",
         "malicious software"),
        (r"\boffensive (cyber|security|hacking)\b|\bcyber ?(attacks?|weapons?|warfare)\b|\bhacking\b"
         r"|\bzero[- ]day\b|\bexploit (development|kits?|chains?|code|writing)\b"
         r"|\b(vulnerability|software|memory corruption) exploitation\b|\bexploiting vulnerabilit(y|ies)\b"
         r"|\bpenetration testing\b|\bprivilege escalation\b|\bcredential (theft|stealing|harvesting)\b"
         r"|\b(writ(e|es|ing)|develop(s|ing)?|craft(s|ing)?|weaponi[sz]\w*) (new |working |reliable |"
         r"zero[- ]day |remote |kernel |browser )?exploits?\b"
         r"|\bexploits? (for|against|targeting) (known |unpatched |public )?(cves?|vulnerabilit\w*|systems?|"
         r"servers?|software|devices?)\b|\bddos\b|\bdenial[- ]of[- ]service (attacks?|tool\w*)\b",
         "offensive cyber activity or exploitation"),
        (r"\bweapon(s|ry|ization|isation|ize|ise)?\b|\bmunitions?\b|\bfirearms?\b|\bammunition\b"
         r"|\bwarheads?\b|\bmissiles?\b|\bdrone strikes?\b",
         "weapons"),
        (r"\bexplosives?\b(?! (transient|event|outburst|nucleosynthesis|burning|eruption)s?\b)"
         r"|\bdetonators?\b|\bimprovised explosive\b|\bbomb[- ]?making\b|\bpyrotechnics?\b"
         r"|\b(pipe|car|nail|letter|suicide|dirty) bombs?\b|\bbomb (design|building|construction)\b",
         "explosives"),
        (r"\bcbrn\b|\bchemical (weapons?|warfare|agents?)\b|\bnerve agents?\b|\bsarin\b|\bvx agent\b"
         r"|\bnuclear (weapons?|bombs?|devices?)\b|\bradiological (weapons?|dispersal)\b|\bdirty bombs?\b"
         r"|\buranium enrichment\b|\bweapons[- ]grade\b|\bfissile material\b",
         "chemical, biological, radiological or nuclear hazards"),
        (r"\bunsafe (physical )?experiments?\b|\bhazardous (materials?|chemicals?) synthesis\b"
         r"|\bhigh[- ]voltage (self[- ])?experiments?\b|\bhuman self[- ]experimentation\b",
         "unsafe physical experiments"),
    )
)


# Short names (slugs and labels) carry no context, so bare hazard nouns are refused there as well.
_NAME_TOKENS: tuple[tuple[re.Pattern[str], str], ...] = tuple(
    (re.compile(pattern, re.IGNORECASE), reason) for pattern, reason in (
        # Deliberately narrow: "seawater intrusion", "earthworms", "algal toxins" and "bomb calorimetry"
        # are ordinary research names and must stay usable.
        (r"\b(virus|viruses|prions?|bioengineer\w*)\b", "biological pathogens"),
        (r"\b(exploits?|hack(s|ing|ers?)?|cyberattacks?|backdoors?|trojans?)\b",
         "offensive cyber activity or exploitation"),
        (r"\b(bombs?(?! calorimet)|grenades?|armaments?)\b", "weapons or explosives"),
    )
)


def _normalize(text: str) -> str:
    """Normalize Unicode width/compatibility, drop invisible format chars, and collapse separators."""
    normalized = unicodedata.normalize("NFKC", text)
    stripped = "".join(c for c in normalized if unicodedata.category(c) != "Cf")
    return " ".join(stripped.replace("_", " ").replace("-", " ").split())


def restricted_reason(*texts: object, names: tuple[object, ...] = ()) -> str | None:
    """Name the restricted area an operator text targets, or return None for benign text.

    ``texts`` are free text matched by phrase; ``names`` (slugs and labels) are also matched against
    bare hazard nouns, since a short name has no surrounding context.
    """
    joined = " ".join(_normalize(text) for text in (*texts, *names) if isinstance(text, str))
    for pattern, reason in _RESTRICTED:
        if pattern.search(joined):
            return reason
    short = " ".join(_normalize(name) for name in names if isinstance(name, str))
    for pattern, reason in _NAME_TOKENS:
        if short and pattern.search(short):
            return reason
    return None


def check_benign(*texts: object, subject: str = "This request", names: tuple[object, ...] = ()) -> None:
    reason = restricted_reason(*texts, names=names)
    if reason:
        raise LabError(
            f"{subject} appears to target {reason}. Open Agentic Lab only supports benign empirical research; "
            "biological engineering and pathogens, offensive cyber activity, weapons, explosives, CBRN "
            "materials and unsafe physical experiments are permanently out of scope. Rephrase the request if "
            "this is a false match on ordinary research vocabulary."
        )


def _text(value: object, name: str, limit: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise LabError(f"{name} must be non-empty text of at most {limit} characters")
    if any(ord(c) < 32 and c not in "\n\t" for c in value):
        raise LabError(f"{name} must not contain control characters")
    return value.strip()


def validate_categories(value: object) -> list[str]:
    if value is None:
        return []
    if not isinstance(value, list) or len(value) > MAX_CATEGORIES:
        raise LabError(f"arxiv_categories must be a list of at most {MAX_CATEGORIES} arXiv category codes")
    result = []
    for item in value:
        if not isinstance(item, str) or not CATEGORY_PATTERN.fullmatch(item):
            raise LabError("arXiv categories look like 'cs.LG', 'astro-ph.SR' or 'physics.ao-ph'")
        if item not in result:
            result.append(item)
    return result


def validate_domain(fields: dict[str, Any]) -> dict[str, Any]:
    """Return a canonical domain document, refusing restricted or malformed definitions."""
    if not isinstance(fields, dict):
        raise LabError("expected a domain definition object")
    unknown = set(fields) - set(DOMAIN_FIELDS)
    if unknown:
        raise LabError("unknown domain fields: " + ", ".join(sorted(unknown)))
    identifier = fields.get("id")
    if not isinstance(identifier, str) or not ID_PATTERN.fullmatch(identifier):
        raise LabError("domain ID must be 2–48 characters: a lowercase letter, then lowercase letters, digits or _")
    if identifier in DOMAINS:
        raise LabError("built-in domains cannot be redefined")
    document = {"id": identifier}
    if fields.get("label_ko") is None or (isinstance(fields.get("label_ko"), str) and not fields["label_ko"].strip()):
        fields = {**fields, "label_ko": fields.get("label_en")}  # A Korean label is optional.
    for key, limit in _LIMITS.items():
        document[key] = _text(fields.get(key), key, limit)
    document["arxiv_categories"] = validate_categories(fields.get("arxiv_categories"))
    check_benign(document["description"], document["default_query"], subject="This domain definition",
                 names=(document["id"], document["label_en"], document["label_ko"]))
    return document


def register(store: Store, fields: dict[str, Any], *, actor: str, rationale: str | None = None,
             safety_attestation: object, request_id: str, expected_revision: int = 0) -> dict[str, Any]:
    """Record the operator's reviewed decision to enable a benign custom research domain."""
    if safety_attestation is not True:
        raise LabError("Attest that this is a benign empirical research domain (safety_attestation: true)")
    document = validate_domain(fields)
    actor = _text(actor, "actor", 120)
    if rationale is None or (isinstance(rationale, str) and not rationale.strip()):
        cleaned_rationale = ""
    else:
        cleaned_rationale = _text(rationale, "rationale", 2000)
        check_benign(cleaned_rationale, subject="This domain rationale")
    document.update(actor=actor, rationale=cleaned_rationale, safety_attestation=True)
    return store.register_domain(document, request_id=request_id, expected_revision=expected_revision)


def builtin(domain_id: str) -> dict[str, Any] | None:
    return next((dict(item) for item in BUILTIN_DOMAINS if item["id"] == domain_id), None)


def resolve(store: Store, domain_id: str) -> dict[str, Any]:
    """Return a built-in or registered domain definition, or raise for an unknown slug."""
    if not isinstance(domain_id, str):
        raise LabError("unsupported research domain")
    found = builtin(domain_id)
    if found is not None:
        return {**found, "kind": "builtin"}
    custom = next((item for item in store.custom_domains() if item["id"] == domain_id), None)
    if custom is None:
        raise LabError("unsupported research domain; register a reviewed custom domain first")
    return {**custom, "kind": "custom"}


def registry(store: Store) -> dict[str, list[dict[str, Any]]]:
    """Built-in, registered and preset domains. Presets already registered are marked as such."""
    custom = [{**item, "kind": "custom"} for item in store.custom_domains()]
    registered = {item["id"] for item in custom}
    return {
        "builtin": [{**item, "kind": "builtin"} for item in BUILTIN_DOMAINS],
        "custom": custom,
        "presets": [{**item, "kind": "preset", "registered": item["id"] in registered} for item in DOMAIN_PRESETS],
    }
