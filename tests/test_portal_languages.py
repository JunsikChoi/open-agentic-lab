"""The static language links carry the reader through the public catalogue."""
import json
import tempfile
import unittest
from html.parser import HTMLParser
from pathlib import Path

from apps.portal.build import build
from packages.discovery import candidates
from packages.discovery.translations import BriefText, brief_text
from packages.research_core.store import DOMAINS


class Page(HTMLParser):
    def __init__(self, path: Path):
        super().__init__()
        self.lang = ""
        self.links = []
        self.content = []
        self.text = path.read_text(encoding="utf-8")
        self.feed(self.text)

    def handle_starttag(self, tag, attrs):
        fields = dict(attrs)
        if tag == "html":
            self.lang = fields["lang"]
        if tag == "a":
            self.links.append(fields)

    def handle_data(self, data):
        self.content.append(data)


class PortalLanguagesTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.public = Path(temp.name) / "catalogue"
        build(self.public)

    def test_each_page_switches_to_its_counterpart_and_browses_in_the_chosen_language(self):
        rows = candidates()
        slugs = ["index", "results", "contribute", *(f"field-{key}" for key in DOMAINS),
                 *(row["id"] for row in rows)]
        for slug in slugs:
            pair = {"ko": "index.html" if slug == "index" else f"{slug}.ko.html",
                    "en": "index.en.html" if slug == "index" else f"{slug}.html"}
            for lang, filename in pair.items():
                with self.subTest(slug=slug, lang=lang):
                    page = Page(self.public / filename)
                    self.assertEqual(page.lang, lang)
                    switches = {a["hreflang"]: a["href"] for a in page.links if "hreflang" in a}
                    self.assertEqual(switches, pair)
                    for link in page.links:
                        target = link["href"]
                        if target.endswith(".html") and "hreflang" not in link and "://" not in target:
                            self.assertEqual(Page(self.public / target).lang, lang)

    def test_full_bilingual_briefs_share_one_exact_english_download(self):
        for row in candidates():
            source = (self.public / f'{row["id"]}-v{row["revision"]}.json').read_bytes()
            self.assertEqual(source, (json.dumps(row, ensure_ascii=False, indent=2) + "\n").encode())
            for lang, suffix in (("ko", ".ko.html"), ("en", ".html")):
                with self.subTest(brief=row["id"], lang=lang):
                    page = Page(self.public / (row["id"] + suffix))
                    translated = brief_text(row, lang)
                    self.assertEqual(set(translated), BriefText.__required_keys__)
                    self.assertIn(translated["title"], page.content)
                    for field in ("question", "summary", "known_gap", "validation", "uncertainty",
                                  "resource_estimate", "source_status"):
                        self.assertIn(translated[field], page.content)
                    hrefs = [link["href"] for link in page.links]
                    for url in (row["source_url"], row["data_url"], *row["additional_data_urls"]):
                        self.assertIn(url, hrefs)
                    downloads = [link["href"] for link in page.links if "download" in link]
                    self.assertEqual(downloads, [f'{row["id"]}-v{row["revision"]}.json'])
        self.assertEqual(len(list(self.public.glob("*.json"))), len(candidates()))

    def test_intro_precedes_all_questions_and_filter_includes_all_matching_records(self):
        rows = candidates()
        for name, title, suffix in (("index.html", "열린 연구 질문집", ".ko.html"),
                                    ("index.en.html", "A field guide to open questions", ".html")):
            page = Page(self.public / name)
            self.assertLess(page.text.index(f"<h1>{title}</h1>"), page.text.index('class="questions"'))
            for label in ("한국어", "English"):
                self.assertIn(label, page.content)
            self.assertIn("오픈소스 프레임워크" if suffix == ".ko.html" else "open-source framework", page.text)
            for domain in [None, *DOMAINS]:
                if domain:
                    page = Page(self.public / f"field-{domain}{suffix}")
                links = [a["href"] for a in page.links if a.get("class") == "question-row"]
                self.assertEqual(links, [row["id"] + suffix for row in rows
                                         if domain is None or row["domain"] == domain])
        self.assertIn("0건", (self.public / "results.ko.html").read_text())
        self.assertIn("0 reviewed entries", (self.public / "results.html").read_text())


    def test_one_english_setup_prompt_on_both_editions_and_none_on_candidate_pages(self):
        from html import escape

        from apps.portal.build import AGENT_SETUP_PROMPT

        block = f'<code id="agent-setup-prompt">{escape(AGENT_SETUP_PROMPT)}</code>'
        self.assertTrue(AGENT_SETUP_PROMPT.isascii())
        for name in ("index.html", "index.en.html", "contribute.ko.html", "contribute.html"):
            with self.subTest(page=name):
                text = (self.public / name).read_text(encoding="utf-8")
                self.assertEqual(text.count(block), 1)
                self.assertIn('data-copy-target="agent-setup-prompt"', text)
                self.assertIn('aria-live="polite"', text)
        for row in candidates():
            for suffix in (".ko.html", ".html"):
                with self.subTest(brief=row["id"], suffix=suffix):
                    text = (self.public / (row["id"] + suffix)).read_text(encoding="utf-8")
                    for marker in ("data-copy-target", "<pre", "agent-setup-prompt"):
                        self.assertNotIn(marker, text)


class PortalResultLanguagesTests(unittest.TestCase):
    """Result pages follow the same language pairing as the catalogue (invented public-only fixtures)."""

    def test_result_pages_switch_to_their_counterpart(self):
        from tests.test_interchange import sample_manifest, write_results

        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            manifests = [sample_manifest("invented-a"),
                         sample_manifest("invented-b", status="retracted", status_note="Invented notice.")]
            public = root / "catalogue"
            build(public, results_dir=write_results(root / "results", *manifests))
            for slug in ["results", "variable-stars", *(f'result-{m["manifest_id"]}' for m in manifests)]:
                pair = {"ko": f"{slug}.ko.html", "en": f"{slug}.html"}
                for lang, filename in pair.items():
                    with self.subTest(slug=slug, lang=lang):
                        page = Page(public / filename)
                        self.assertEqual(page.lang, lang)
                        switches = {a["hreflang"]: a["href"] for a in page.links if "hreflang" in a}
                        self.assertEqual(switches, pair)
                        for link in page.links:
                            target = link["href"]
                            if target.endswith(".html") and "hreflang" not in link and "://" not in target:
                                self.assertEqual(Page(public / target).lang, lang)
