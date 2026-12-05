PYTHON ?= python3

.PHONY: test check lint ui-build
test:
	$(PYTHON) -m unittest discover -s tests -t . -v

check: test
	$(PYTHON) scripts/check_repo_invariants.py
	$(PYTHON) -m compileall -q apps packages workers tests
	git diff --check

lint:
	$(PYTHON) -m ruff check apps packages workers tests

ui-build:
	cd apps/dashboard/web && npm run build
