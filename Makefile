PYTHON ?= python3

.PHONY: test check lint ui-build
test:
	$(PYTHON) -m unittest discover -s tests -v

check: test
	$(PYTHON) -m compileall -q apps packages workers tests
	git diff --check

lint:
	$(PYTHON) -m ruff check apps packages workers tests

ui-build:
	cd apps/dashboard/web && npm run build
