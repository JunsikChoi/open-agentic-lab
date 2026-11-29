# Reviewed fixture computation

`workers.fixture.run_fixture()` compares two prediction columns against the invented target in the repository's 10-row CSV. It accepts no parameters. The synthetic method is `oal.fixture.mae`, version 1. Its result contains the dataset and method SHA-256 digests, Python version, manifest, sample count, baseline and candidate mean absolute errors, and limitations. The output always carries the evidence class `demo`.

The worker requires Linux, CPython 3.11+ and the operating system's `libseccomp.so.2`. The parent starts a fixed installed Python module as an isolated process using an empty environment, closed inherited descriptors and standard streams set by the parent. The trusted interpreter, standard library, worker and system library load before the filter. The child activates a default-deny syscall filter before reading the fixture. The filter allows operations for existing descriptors, memory, process exit and signal return. It denies opening files, creating sockets, spawning processes and executing programs. The child's only output destination is a size-limited temporary file owned by the parent.

Limits include 4 KiB input, 8 KiB output, 2 seconds CPU, 5 seconds elapsed time and 192 MiB address space. The worker checks the exact expected SHA-256 before parsing CSV. An unavailable filter, timeout, changed input or malformed result raises `FixtureError`. The method assumes the installed framework and operating system are trusted. Its intentionally narrow isolation and input contract applies only to this packaged computation.

Run from the repository root on a supported host.

```sh
python -m unittest tests.test_fixture -v
python -c 'import json; from workers.fixture import run_fixture; print(json.dumps(run_fixture(), indent=2))'
```

Persistent job leasing, cancellation of background jobs and additional approved methods remain planned. Each new method will need its own reviewed input, scientific validation and isolation tests.

The [CAMELS-KR pilot](../docs/CAMELS_KR_PILOT.md) uses the same isolation and per-process budgets for a separate installed worker. Its input size and SHA-256 are those of one published development-gauge member (381,533 bytes). Inventory returns calendar coverage. Scoring fits the two fixed climatologies and returns paired development MAEs. Both the parent and isolated child verify input identity. The method digest covers the launcher, analysis code and isolation implementation.
