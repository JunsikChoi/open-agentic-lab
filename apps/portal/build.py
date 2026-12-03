"""Build both editions of the static public catalogue from release-pinned seeds."""
from __future__ import annotations

import json
from enum import Enum
from html import escape
from importlib.resources import files
from pathlib import Path

from packages.discovery import candidates
from packages.discovery.catalogue import CRITERIA, Candidate
from packages.discovery.interchange import canonical_digest, canonical_manifest_json, load_public_results
from packages.discovery.translations import brief_text
from packages.research_core.store import DOMAINS


class Language(Enum):
    KO = "ko"
    EN = "en"

    def text(self, ko: str, en: str) -> str:
        return ko if self is Language.KO else en

    def path(self, slug: str) -> str:
        if slug == "index":
            return self.text("index.html", "index.en.html")
        return self.text(f"{slug}.ko.html", f"{slug}.html")


DOMAINS_TEXT = {
    "hydrology": ("수문학", "Hydrology"),
    "observational_astronomy": ("천문학", "Observational astronomy"),
    "energy_data": ("에너지", "Energy data"),
    "environmental_monitoring": ("환경 관측", "Environmental monitoring"),
    "climate_science": ("기후 과학", "Climate science"),
}
CRITERIA_TEXT = {
    "data_access": ("자료 접근성", "Data access"),
    "validation": ("검증 가능성", "Validation"),
    "research_gap": ("연구 공백", "Research gap"),
    "scope": ("연구 범위", "Scope"),
    "resource_fit": ("필요 자원", "Resource fit"),
}
OUTCOME_TEXT = {
    "supportive": ("지지", "Supportive"),
    "contradictory": ("반대", "Contradictory"),
    "null": ("효과 없음", "Null"),
    "inconclusive": ("결론 유보", "Inconclusive"),
    "not_evaluated": ("평가 안 함", "Not evaluated"),
}
STATUS_TEXT = {"corrected": ("정정됨", "Corrected"), "retracted": ("철회됨", "Retracted")}
OUTCOME_SCOPE_TEXT = {
    "exploratory_development": ("탐색적 개발 표본", "Exploratory development"),
    "not_evaluated": ("평가 안 함", "Not evaluated"),
}
EVIDENCE_CLASS_TEXT = {
    "development_estimate": ("개발 표본 추정", "Development estimate"),
    "independent_evaluation": ("독립 평가", "Independent evaluation"),
    "empirical_analysis": ("실증 분석", "Empirical analysis"),
}
CLAIM_TYPE_TEXT = {
    "descriptive": ("서술적", "Descriptive"),
    "predictive": ("예측", "Predictive"),
    "causal": ("인과", "Causal"),
    "novelty": ("신규성", "Novelty"),
    "methodological": ("방법론적", "Methodological"),
}
CLAIM_STATUS_TEXT = {
    "supported": ("지지됨", "Supported"),
    "qualified": ("조건부 지지", "Qualified"),
    "contradicted": ("반박됨", "Contradicted"),
    "insufficient": ("근거 불충분", "Insufficient"),
}
REPRO_OUTCOME_TEXT = {
    "reproduced": ("재현됨", "Reproduced"),
    "partially_reproduced": ("부분 재현", "Partially reproduced"),
    "failed": ("실패", "Failed"),
    "contradictory": ("상충", "Contradictory"),
}
REFERENCE_STATUS_TEXT = {
    "human_verified_reference": ("사람이 확인한 참고자료", "Human-verified reference"),
    "deposited": ("기탁됨", "Deposited"),
    "preprint": ("프리프린트", "Preprint"),
    "submitted": ("투고됨", "Submitted"),
    "accepted": ("채택됨", "Accepted"),
    "published": ("출판됨", "Published"),
}
NAV = {"index": ("연구 질문", "Research questions"), "results": ("공개 결과", "Results"),
       "contribute": ("참여 안내", "Contribute")}


def _label(lang: Language, table: dict[str, tuple[str, str]], value: str) -> str:
    pair = table.get(value)
    return escape(lang.text(*pair) if pair else value)


def _link(href: str, label: str, *, current: bool = False) -> str:
    state = ' aria-current="page"' if current else ""
    return f'<a href="{escape(href, quote=True)}"{state}>{escape(label)}</a>'


def _page(lang: Language, slug: str, title: str, nav_section: str, body: str) -> str:
    t = lang.text
    nav = "".join(_link(lang.path(page), t(*labels), current=page == nav_section)
                  for page, labels in NAV.items())
    languages = []
    for edition, name in ((Language.KO, "한국어"), (Language.EN, "English")):
        state = ' aria-current="page"' if edition == lang else ""
        code = edition.value
        languages.append(f'<a href="{edition.path(slug)}" lang="{code}" hreflang="{code}"{state}>{name}</a>')
    brand = '<span class="mark" aria-hidden="true"><i></i><i></i><i></i></span>Open Agentic Lab'
    return f"""<!doctype html>
<html lang="{lang.value}"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{escape(title)} · Open Agentic Lab</title><link rel="stylesheet" href="portal.css">
</head><body>
<header><div class="masthead frame">
<a href="{lang.path('index')}" class="brand" lang="en">{brand}</a>
<nav aria-label="{t('공개 포털', 'Public catalogue')}">{nav}</nav>
<nav class="languages" aria-label="{t('언어', 'Language')}">{'<span aria-hidden="true">/</span>'.join(languages)}</nav>
</div></header><main>{body}</main>
<footer class="frame"><span lang="en">Open Agentic Lab</span> · {t('공개 연구 포털', 'Public research portal')}</footer>
</body></html>
"""


def _intro(lang: Language) -> str:
    t = lang.text
    return f"""<section class="cover"><div class="frame cover-inner"><div class="cover-copy">
<p class="eyebrow">{t('공개 연구 포털', 'Public research portal')}</p>
<h1>{t('열린 연구 질문집', 'A field guide to open questions')}</h1>
<p>{t('Open Agentic Lab은 독립 연구자가 AI 에이전트와 함께 연구하는 오픈소스 프레임워크입니다. 아래에서 공개 관측자료로 검증할 질문을 고르고, 자신의 컴퓨터에서 가설과 분석, 검토 근거를 이어 기록하세요.',
      'Open Agentic Lab is an open-source framework for independent researchers working with AI agents. Choose a question to test with public observations, then connect hypotheses, analyses and review evidence in a lab on your own computer.')}</p>
</div><div class="cover-art" aria-hidden="true"><div class="volume"><span lang="en">Open Agentic Lab</span>
<strong>?</strong><span>{t('연구 질문집', 'Field guide')}</span></div></div></div></section>"""


def _index(lang: Language, rows: list[Candidate], domain: str | None = None) -> str:
    t = lang.text
    visible = [row for row in rows if domain is None or row["domain"] == domain]
    slug = f"field-{domain}" if domain else "index"
    title = t(*DOMAINS_TEXT[domain]) if domain else t(*NAV["index"])
    filters = [_link(lang.path("index"), t("전체", "All fields"), current=domain is None)]
    for key in DOMAINS:
        count = sum(row["domain"] == key for row in rows)
        filters.append(_link(lang.path(f"field-{key}"), f"{t(*DOMAINS_TEXT[key])} ({count})", current=domain == key))

    blocks = []
    for row in visible:
        copy = brief_text(row, lang.value)
        blocks.append(f"""<li><a class="question-row" href="{lang.path(row['id'])}">
<span class="domain">{t(*DOMAINS_TEXT[row['domain']])}</span>
<span class="question-name"><strong>{escape(copy['title'])}</strong>
<small>{escape(row['source_id'])}</small></span><span class="arrow" aria-hidden="true">→</span></a></li>""")

    count_text = t(f"전체 {len(rows)}개 중 {len(visible)}개", f"{len(visible)} of {len(rows)} briefs")
    empty = t("이 분야에 수록된 후보 질문이 없습니다.", "No candidate brief has been listed in this field.")
    content = f'<ul class="questions">{"".join(blocks)}</ul>' if visible else f'<p class="empty">{empty}</p>'
    body = f"""{_intro(lang)}<section class="frame catalogue">
<div class="section-head"><h2>{t('후보 질문', 'Candidate questions')}</h2><p>{count_text}</p></div>
<nav class="filters" aria-label="{t('분야 필터', 'Filter by field')}">{''.join(filters)}</nav>
{content}</section>"""
    return _page(lang, slug, title, "index", body)


def _result_slug(manifest: dict) -> str:
    return f"result-{manifest['manifest_id']}"


def _badges(lang: Language, manifest: dict) -> str:
    t = lang.text
    outcome = manifest["outcome"]
    level = manifest["evidence_level"]
    review = (t("동료 심사 전", "Not peer-reviewed") if manifest["external_review"] == "not_obtained"
              else t("외부 검토 참고자료 있음", "External review reference supplied"))
    status = manifest["status"]
    badges = [f'<span class="badge outcome-{outcome}">{t(*OUTCOME_TEXT[outcome])}</span>',
              f'<span class="badge level">{escape(level["level"])}</span>',
              f'<span class="badge review">{review}</span>']
    if status != "active":
        badges.append(f'<span class="badge status-{status}">{t(*STATUS_TEXT[status])}</span>')
    return f'<span class="badges">{"".join(badges)}</span>'


def _result_items(lang: Language, manifests: list[dict]) -> str:
    items = []
    for manifest in manifests:
        items.append(f"""<li><a class="result-row" href="{lang.path(_result_slug(manifest))}">
<strong>{escape(manifest['title'])}</strong>{_badges(lang, manifest)}</a></li>""")
    return f'<ul class="results">{"".join(items)}</ul>'


def _detail(lang: Language, row: Candidate, linked: list[dict] | None = None) -> str:
    t = lang.text
    copy = brief_text(row, lang.value)
    domain = row["domain"]
    domain_link = _link(lang.path(f"field-{domain}"), t(*DOMAINS_TEXT[domain]))
    primary = _link(row["source_url"], copy["source_title"])
    citation = (f'<span class="original" lang="en">{escape(row["source_title"])}</span>'
                if lang == Language.KO else "")
    references = "".join(f"<li>{_link(url, url)}</li>" for url in [row["data_url"], *row["additional_data_urls"]])
    criteria = "".join(f'<dt>{t(*CRITERIA_TEXT[name])}</dt><dd>{row["criteria"][name]}/5</dd>'
                       for name in CRITERIA)
    fields = (("연구 질문", "Proposed question", "question"), ("과학적 배경", "Scientific context", "summary"),
              ("질문의 근거", "Basis for the question", "known_gap"), ("검증 계획", "Suggested evaluation", "validation"),
              ("예상 자원", "Expected resources", "resource_estimate"), ("한계와 선행 연구", "Limitations and prior work", "uncertainty"))
    sections = "".join(f'<section><h2>{t(ko, en)}</h2><p>{escape(copy[field])}</p></section>'
                       for ko, en, field in fields)
    brief = f'{row["id"]}-v{row["revision"]}.json'
    results = _link(lang.path("results"), t("공개 결과 보기", "View the results index"))
    if linked:
        replications = sum(m["reproductions_summary"]["total"] for m in linked)
        listed = (f'<p>{t(f"이 브리프에 연결된 공개 결과는 {len(linked)}건이며, 재현 기록은 {replications}건입니다. 부정적 결과와 정정·철회된 항목도 함께 표시합니다.", f"{len(linked)} listed result(s) and {replications} recorded reproduction(s) link to this brief. Negative, corrected and retracted entries remain listed.")}</p>'
                  + _result_items(lang, linked))
    else:
        listed = f"<p>{t('이 브리프에 연결된 공개 검토 결과는 0건입니다.', 'No reviewed result is listed for this brief.')}</p>"
    body = f"""<article class="frame reading">
<p class="meta">{domain_link} · {t('후보 질문', 'Candidate')} · {t('버전', 'Revision')} {row['revision']}
 · {t('목록 등록일', 'Catalogued')} {row['catalogued_on']}</p>
<h1>{escape(copy['title'])}</h1>
<p><a download href="{brief}">{t('원본 JSON 브리프 내려받기 (영문)', 'Download versioned JSON brief (English)')}</a></p>
{sections}<section><h2>{t('근거 문헌', 'Primary reference')}</h2><p>{primary}{citation}<br>
{escape(row['source_id'])} · {escape(row['source_date'])}<br>{escape(copy['source_status'])}</p></section>
<section><h2>{t('데이터 출처', 'Data sources')}</h2><ul>{references}</ul>
<p>{t('이용 전에 배포처에서 최신 사용 조건과 관측 범위를 확인하세요.', 'Check current terms and coverage before using the data.')}</p></section>
<section><h2>{t('실행 가능성 평가', 'Feasibility estimate')}</h2>
<dl>{criteria}<dt>{t('합계', 'Overall')}</dt><dd>{row['score']}/100</dd></dl>
<p>{escape(copy['score_label'].rstrip('.'))}. {t('다섯 기준에 같은 가중치를 적용했습니다.', 'Each criterion carries equal weight.')}</p></section>
<section><h2>{t('연구 결과', 'Research results')}</h2>
{listed}<p>{results}</p></section>
</article>"""
    return _page(lang, row["id"], copy["title"], "index", body)


def _results(lang: Language, manifests: list[dict] | None = None) -> str:
    t = lang.text
    title = t(*NAV["results"])
    if manifests:
        return _page(lang, "results", title, "results", _results_index(lang, manifests))
    body = f"""<section class="frame reading"><p class="eyebrow">{t('연구 결과 목록', 'Results index')}</p>
<h1>{title}</h1><div class="empty"><h2>{t('아직 수록된 연구 결과가 없습니다.', 'No reviewed research results have been listed.')}</h2>
<p>{t('검토를 거쳐 수록된 결과는 현재 0건입니다. 자료의 출처, 사용권, 검증 기록을 확인하는 수록 절차는 준비 중입니다.',
      'There are 0 reviewed entries. The submission and moderation workflow for checking sources, permissions and validation records is in development.')}</p>
<p>{_link(lang.path('index'), t('연구 질문 둘러보기', 'Browse research questions'))} ·
{_link(lang.path('contribute'), t('참여 방법', 'Contribution guide'))}</p></div></section>"""
    return _page(lang, "results", title, "results", body)


def _results_index(lang: Language, manifests: list[dict]) -> str:
    t = lang.text
    count = len(manifests)
    notice = t(f"수동 검토를 거쳐 목록에 수록된 결과는 {count}건입니다. 목록 수록은 동료 심사나 독립 검증이 아닙니다. 지지·반대·효과 없음·결론 유보 결과를 같은 기준으로 표시하고, 정정되거나 철회된 항목도 지우지 않고 남깁니다.",
               f"There are {count} entries listed after manual catalogue review. A listing is not peer review or independent verification. Supportive, contradictory, null and inconclusive outcomes are shown alike, and corrected or retracted entries stay listed with their notices.")
    return f"""<section class="frame reading"><p class="eyebrow">{t('연구 결과 목록', 'Results index')}</p>
<h1>{t(*NAV['results'])}</h1><p>{notice}</p>{_result_items(lang, manifests)}</section>"""


def _reference_text(lang: Language, value: object, default: tuple[str, str]) -> str:
    t = lang.text
    if not isinstance(value, dict):
        return escape(t(*default))
    return (f"{_label(lang, REFERENCE_STATUS_TEXT, value['status'])} · {_link(value['reference_url'], value['reference_url'])} · "
            f"{t('사람이 확인한 날짜', 'checked by a person on')} {escape(value['checked_on'])} · "
            f"{escape(value['note'])} ({t('포털은 이 참고자료를 검증하지 않습니다', 'the portal does not verify this reference')})")


def _number(value: object) -> str:
    if value is None:
        return "—"
    return str(value) if isinstance(value, int) else f"{value:.6g}"


def _result_detail(lang: Language, manifest: dict, by_id: dict[str, dict], superseded_by: dict[str, str],
                   rows: dict[str, Candidate]) -> str:
    t = lang.text
    level = manifest["evidence_level"]
    domain = manifest["domain"]
    banners = []
    if manifest["status"] != "active":
        newer = superseded_by.get(manifest["manifest_id"])
        follow = (" " + _link(lang.path(_result_slug(by_id[newer])), t("정정된 항목 보기", "See the correction"))
                  if newer else "")
        banners.append(f'<p class="banner status-{manifest["status"]}"><strong>{t(*STATUS_TEXT[manifest["status"]])}</strong> · '
                       f'{escape(manifest["status_note"])}{follow}</p>')
    if "supersedes_manifest_id" in manifest:
        older = by_id[manifest["supersedes_manifest_id"]]
        banners.append(f'<p class="banner">{t("이 항목은 이전 항목을 정정합니다:", "This entry corrects an earlier entry:")} '
                       f'{_link(lang.path(_result_slug(older)), older["title"])} · {escape(manifest["status_note"])}</p>')
    candidate = rows.get(manifest.get("candidate_id", ""))
    origin = (_link(lang.path(candidate["id"]), brief_text(candidate, lang.value)["title"]) if candidate
              else escape(t("연구자가 직접 제안한 질문", "Researcher's own question")))
    method, dataset = manifest["method"], manifest["dataset"]
    metrics = "".join(f"<dt>{escape(key)}</dt><dd>{_number(value)}</dd>" for key, value in manifest["metrics"].items())
    claims = "".join(
        f"<li>{escape(claim['text'])}<br><small>"
        f"{_label(lang, CLAIM_TYPE_TEXT, claim['claim_type']) if claim['claim_type'] else t('유형 미지정', 'type not stated')} · "
        f"{_label(lang, CLAIM_STATUS_TEXT, claim['status']) if claim['status'] else t('상태 미지정', 'status not stated')}"
        f"{' · ' + escape(claim['limitations']) if claim['limitations'] else ''}</small></li>"
        for claim in manifest["claims"]) or f"<li>{t('기록된 주장이 없습니다.', 'No claim recorded.')}</li>"
    repro = manifest["reproductions_summary"]
    outcomes = "".join(f"<li>{_label(lang, REPRO_OUTCOME_TEXT, item['outcome'])} · "
                       f"{t('독립 자료', 'independent data') if item['independent_data'] else t('같은 자료', 'same data')}</li>"
                       for item in repro["outcomes"])
    outcomes_list = f"<ul>{outcomes}</ul>" if outcomes else ""
    limitations = "".join(f"<li>{escape(item)}</li>" for item in manifest["limitations"])
    download = f"{_result_slug(manifest)}.json"
    digest = canonical_digest(manifest)
    body = f"""<article class="frame reading">
<p class="meta">{_link(lang.path(f"field-{domain}"), t(*DOMAINS_TEXT[domain]))} · {t('공개 결과', 'Public result')}
 · {escape(manifest['manifest_id'])}</p>
{''.join(banners)}<h1>{escape(manifest['title'])}</h1>{_badges(lang, manifest)}
<p><a download href="{download}">{t('정규화된 JSON 결과 명세 내려받기 (영문)', 'Download canonical JSON result manifest (English)')}</a></p>
<section><h2>{t('연구 질문', 'Question')}</h2><p>{escape(manifest['question'])}</p><p>{t('출발점', 'Origin')}: {origin}</p></section>
<section><h2>{t('결과와 근거 수준', 'Outcome and evidence level')}</h2><dl>
<dt>{t('결과', 'Outcome')}</dt><dd>{t(*OUTCOME_TEXT[manifest['outcome']])} ({_label(lang, OUTCOME_SCOPE_TEXT, manifest['outcome_scope'])})</dd>
<dt>{t('근거 수준', 'Evidence level')}</dt><dd>{escape(level['label_ko'] if lang is Language.KO else level['label_en'])}</dd>
<dt>{t('근거 유형', 'Evidence class')}</dt><dd>{_label(lang, EVIDENCE_CLASS_TEXT, manifest['evidence_class'])}</dd>
<dt>{t('외부 검토', 'External review')}</dt><dd>{_reference_text(lang, manifest['external_review'], ('외부 검토 없음 · 동료 심사 전', 'Not obtained · not peer-reviewed'))}</dd>
<dt>{t('출판', 'Publication')}</dt><dd>{_reference_text(lang, manifest['publication'], ('출판되지 않음', 'Not published'))}</dd>
</dl></section>
<section><h2>{t('측정값', 'Metrics')}</h2><dl>{metrics}</dl></section>
<section><h2>{t('주장', 'Claims')}</h2><ul>{claims}</ul></section>
<section><h2>{t('방법과 자료', 'Method and data')}</h2><dl>
<dt>{t('방법', 'Method')}</dt><dd>{escape(method['id'])} v{escape(method['version'])}<br><code>{method['sha256']}</code></dd>
<dt>{t('자료', 'Dataset')}</dt><dd>{escape(dataset['identifier'])} · {escape(dataset['version'])}<br>{_link(dataset['source'], dataset['source'])}<br>
{t('사용 조건', 'License')}: {escape(dataset['license'])} · {t('단위', 'Units')}: {escape(dataset['units'])}<br><code>{dataset['sha256']}</code></dd>
</dl></section>
<section><h2>{t('재현과 독립 평가', 'Reproductions and independent evaluation')}</h2>
<p>{t(f"재현 기록 {repro['total']}건 · 독립 자료 재현 {repro['independent_reproduced']}건 · 상충 {repro['conflicting']}건 · 예비 표본 평가 {repro['reserved_evaluations_succeeded']}/{repro['reserved_evaluations_recorded']}건 성공",
      f"{repro['total']} reproduction(s) recorded · {repro['independent_reproduced']} independent reproduction(s) · {repro['conflicting']} conflicting · {repro['reserved_evaluations_succeeded']} of {repro['reserved_evaluations_recorded']} reserved evaluation(s) succeeded")}</p>
{outcomes_list}<p>{t('재현 기록은 연구자가 남긴 기록이며 포털이 다시 실행하지 않았습니다.', 'Reproduction records are operator-recorded; the portal did not re-execute them.')}</p></section>
<section><h2>{t('한계', 'Limitations')}</h2><ul>{limitations}</ul></section>
<section><h2>{t('AI 사용 공개', 'AI assistance disclosure')}</h2><p>{escape(manifest['ai_disclosure'])}</p></section>
<section><h2>{t('사용권과 무결성', 'Rights and integrity')}</h2><p>{escape(manifest['rights_statement'])}</p><dl>
<dt>{t('로컬 묶음 SHA-256', 'Local bundle SHA-256')}</dt><dd><code>{manifest['bundle_sha256']}</code></dd>
<dt>{t('명세 SHA-256', 'Manifest SHA-256')}</dt><dd><code>{digest}</code></dd></dl></section>
</article>"""
    return _page(lang, _result_slug(manifest), manifest["title"], "results", body)


def _contribute(lang: Language) -> str:
    t = lang.text
    title = t(*NAV["contribute"])
    body = f"""<article class="frame reading"><h1>{title}</h1>
<section><h2>{t('새 질문 제안하기', 'Propose a question')}</h2>
<p>{t('질문, 1차 문헌과 날짜, 자료 사용 조건, 가능한 기준선과 검증 계획, 예상 자원과 불확실성을 적은 브리프를 풀 리퀘스트로 제안하세요. 관리자가 연구 범위, 중복, 출처와 공개 재사용 조건을 확인합니다.',
      'Open a pull request with a brief covering the question, primary reference and date, data terms, baseline and validation plan, resource needs and uncertainties. Maintainers review scope, duplication, attribution and public reuse before listing.')}</p></section>
<section><h2>{t('내 연구실에서 시작하기', 'Study a brief privately')}</h2>
<p>{t('원본 JSON 브리프를 내려받고 버전과 출처를 확인하세요. 자신의 연구실에서 선행 연구, 데이터 사용권, 검증 방법을 검토하고 기록한 뒤 프로젝트를 여세요.',
      'Download the JSON brief and check its revision and sources. Record your source check, prior-work search, data rights and evaluation plan in your local lab before opening a project.')}</p></section>
<section><h2>{t('결과 공유와 정정', 'Share a result or correction')}</h2>
<p>{t('승인된 실증 내보내기 묶음에서 허용된 공개 항목만 담은 결과 명세(schema_version 1)를 만들고, 사용권과 개인정보를 확인한 뒤 풀 리퀘스트로 제안하세요. 합성 예시는 받지 않으며 부정적 결과도 같은 기준으로 수록합니다. 방법과 한계, 독립 평가 기록, 사용권 판단은 연구실에 보관하세요. 결과나 공개 브리프의 정정·철회는 정확한 ID와 버전, 사유를 포함해 풀 리퀘스트로 요청하세요. 공개 사이트에 결과를 싣는 수록 경로는 아직 준비 중입니다.',
      'Build a field-allowlisted public result manifest (schema_version 1) from an approved empirical export bundle, check rights and privacy, then propose it in a pull request for manual review. Synthetic walkthroughs are not accepted, and negative results are listed on equal terms. Keep methods, limitations, independent evaluation records and licensing decisions in your lab. To correct or retract a result or a public brief, reference its exact ID, revision and reason in a pull request. The path that lists reviewed results on the published site is still being set up.')}</p></section>
<p>{_link("https://github.com/JunsikChoi/open-agentic-lab", t("GitHub에서 프로젝트와 기여 안내 보기", "Framework and contribution guide on GitHub"))}</p></article>"""
    return _page(lang, "contribute", title, "contribute", body)


def build(output: Path, *, results_dir: Path | None = None) -> None:
    """Write to a new directory. A previous build and unrelated files are preserved.

    Without `results_dir` the results index is empty. With it, every `<manifest_id>.json` there must be
    a valid public result manifest; all of them are validated before anything is written.
    """
    rows = candidates()
    manifests = load_public_results(Path(results_dir)) if results_dir is not None else []
    by_id = {m["manifest_id"]: m for m in manifests}
    superseded_by = {m["supersedes_manifest_id"]: m["manifest_id"] for m in manifests if "supersedes_manifest_id" in m}
    known = {row["id"]: row for row in rows}
    # portal.css `@import`s the generated ODS tokens (scripts/build_tokens.py); both ship byte-for-byte.
    stylesheets = files("apps.portal")
    pages = {name: stylesheets.joinpath(name).read_text(encoding="utf-8") for name in ("tokens.css", "portal.css")}

    def add(name: str, content: str) -> None:
        if name in pages:
            raise ValueError(f"Two catalogue pages would share the file name {name}")
        pages[name] = content

    for lang in Language:
        add(lang.path("index"), _index(lang, rows))
        add(lang.path("results"), _results(lang, manifests))
        add(lang.path("contribute"), _contribute(lang))
        for domain in DOMAINS:
            add(lang.path(f"field-{domain}"), _index(lang, rows, domain))
        for row in rows:
            add(lang.path(row["id"]), _detail(lang, row, [m for m in manifests if m.get("candidate_id") == row["id"]]))
        for manifest in manifests:
            add(lang.path(_result_slug(manifest)), _result_detail(lang, manifest, by_id, superseded_by, known))
    for row in rows:
        add(f'{row["id"]}-v{row["revision"]}.json', json.dumps(row, ensure_ascii=False, indent=2) + "\n")
    for manifest in manifests:
        add(f"{_result_slug(manifest)}.json", canonical_manifest_json(manifest))

    output = Path(output)
    output.mkdir()
    created = []
    try:
        for name, content in pages.items():
            target = output / name
            with target.open("x", encoding="utf-8", newline="\n") as file:
                created.append(target)
                file.write(content)
    except OSError:
        for target in created:
            target.unlink(missing_ok=True)
        if not any(output.iterdir()):
            output.rmdir()
        raise
