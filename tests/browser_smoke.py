"""Optional workstation/CI browser check for the React dashboard. Run with python3 -m tests.browser_smoke."""
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread

from playwright.sync_api import expect, sync_playwright

from apps.api.server import LabHandler
from packages.research_core.store import Store


def check() -> None:
    with TemporaryDirectory() as private:
        store = Store(Path(private))
        project = store.create_project(
            title="Repeatability study",
            domain="hydrology",
            question="What changes with a held-out basin?",
            actor="fixture operator",
            request_id="browser-create",
        )
        with ThreadingHTTPServer(
            ("127.0.0.1", 0),
            partial(LabHandler, store=store, csrf_token="smoke-token"),
        ) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            try:
                with sync_playwright() as playwright:
                    with playwright.chromium.launch() as browser:
                        page = browser.new_page()
                        root = f"http://127.0.0.1:{server.server_port}"
                        for width in (360, 768, 1024, 1440):
                            page.set_viewport_size({"width": width, "height": 850})
                            page.goto(root)
                            expect(page.get_by_role("heading", name="연구 작업공간")).to_be_visible()
                            page.get_by_role("button", name="EN", exact=True).click()
                            expect(page.get_by_role("heading", name="Research Workspace")).to_be_visible()
                            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                            page.goto(f"{root}/projects/{project['id']}")
                            expect(page.get_by_role("heading", name=project["title"])).to_be_visible()
                            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                            page.goto(f"{root}/discover")
                            expect(page.get_by_role("heading", name="Discovery & Candidate Triage")).to_be_visible()
                            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
                            print(f"Passed React dashboard layout & navigation check at {width}px")
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    check()
