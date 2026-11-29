"""Build both editions of the static public catalogue from release-pinned seeds."""
from __future__ import annotations

import json
from enum import Enum
from html import escape
from importlib.resources import files
from pathlib import Path

from packages.discovery import candidates
from packages.discovery.catalogue import CRITERIA, Candidate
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
NAV = {"index": ("연구 질문", "Research questions"), "results": ("공개 결과", "Results"),
       "contribute": ("참여 안내", "Contribute")}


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


def _detail(lang: Language, row: Candidate) -> str:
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
<p>{t('이 브리프에 연결된 공개 검토 결과는 0건입니다.', 'No reviewed result is listed for this brief.')}</p><p>{results}</p></section>
</article>"""
    return _page(lang, row["id"], copy["title"], "index", body)


def _results(lang: Language) -> str:
    t = lang.text
    title = t(*NAV["results"])
    body = f"""<section class="frame reading"><p class="eyebrow">{t('연구 결과 목록', 'Results index')}</p>
<h1>{title}</h1><div class="empty"><h2>{t('아직 수록된 연구 결과가 없습니다.', 'No reviewed research results have been listed.')}</h2>
<p>{t('검토를 거쳐 수록된 결과는 현재 0건입니다. 자료의 출처, 사용권, 검증 기록을 확인하는 수록 절차는 준비 중입니다.',
      'There are 0 reviewed entries. The submission and moderation workflow for checking sources, permissions and validation records is in development.')}</p>
<p>{_link(lang.path('index'), t('연구 질문 둘러보기', 'Browse research questions'))} ·
{_link(lang.path('contribute'), t('참여 방법', 'Contribution guide'))}</p></div></section>"""
    return _page(lang, "results", title, "results", body)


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
<p>{t('공개 결과 명세와 검토 절차는 준비 중입니다. 방법과 한계, 부정적 결과, 독립 평가 기록, 사용권 판단을 연구실에 보관하세요. 공개 브리프의 정정은 정확한 후보 ID와 버전, 출처를 포함해 풀 리퀘스트로 요청하세요.',
      'The public result manifest and moderation workflow are planned. Retain methods, negative results, limitations, independent evaluation records and licensing decisions in your lab. To correct a public brief, reference its exact candidate ID, revision and source in a pull request.')}</p></section>
<p>{_link("https://github.com/JunsikChoi/open-agentic-lab", t("GitHub에서 프로젝트와 기여 안내 보기", "Framework and contribution guide on GitHub"))}</p></article>"""
    return _page(lang, "contribute", title, "contribute", body)


def build(output: Path) -> None:
    """Write to a new directory. A previous build and unrelated files are preserved."""
    rows = candidates()
    pages = {"portal.css": files("apps.portal").joinpath("portal.css").read_text(encoding="utf-8")}
    for lang in Language:
        pages[lang.path("index")] = _index(lang, rows)
        pages[lang.path("results")] = _results(lang)
        pages[lang.path("contribute")] = _contribute(lang)
        for domain in DOMAINS:
            pages[lang.path(f"field-{domain}")] = _index(lang, rows, domain)
        for row in rows:
            pages[lang.path(row["id"])] = _detail(lang, row)
    for row in rows:
        pages[f'{row["id"]}-v{row["revision"]}.json'] = json.dumps(row, ensure_ascii=False, indent=2) + "\n"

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
