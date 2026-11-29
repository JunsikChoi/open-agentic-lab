"""Fixed MAE comparison process. Install syscall and resource limits before reading data."""

import csv
import ctypes
import errno
import hashlib
import io
import json
import os
import resource
import sys


EXPECTED_SHA256 = "efc7402c4a4aa2f6eaa72220b913f37c308816dd489b04db9594895b5ba15d7b"
MAX_INPUT = 4096
COLUMNS = ("observed", "predicted", "baseline")


def _install_isolation() -> None:
    # Preserve any stricter bounds that an operator has already imposed.
    for kind, limit in (
        (resource.RLIMIT_CPU, 2),
        (resource.RLIMIT_AS, 192 * 1024 * 1024),
        (resource.RLIMIT_FSIZE, 8192),
        (resource.RLIMIT_CORE, 0),
        (resource.RLIMIT_NOFILE, 16),
    ):
        soft, hard = resource.getrlimit(kind)
        bounded = min(n for n in (soft, hard, limit) if n != resource.RLIM_INFINITY)
        resource.setrlimit(kind, (bounded, bounded))

    lib = ctypes.CDLL("libseccomp.so.2")
    lib.seccomp_init.argtypes = [ctypes.c_uint32]
    lib.seccomp_init.restype = ctypes.c_void_p
    lib.seccomp_release.argtypes = [ctypes.c_void_p]
    lib.seccomp_release.restype = None
    lib.seccomp_syscall_resolve_name.argtypes = [ctypes.c_char_p]
    lib.seccomp_syscall_resolve_name.restype = ctypes.c_int
    lib.seccomp_rule_add.argtypes = [ctypes.c_void_p, ctypes.c_uint32, ctypes.c_int, ctypes.c_uint]
    lib.seccomp_rule_add.restype = ctypes.c_int
    lib.seccomp_load.argtypes = [ctypes.c_void_p]
    lib.seccomp_load.restype = ctypes.c_int

    # SCMP_ACT_ERRNO(EPERM) and SCMP_ACT_ALLOW from the stable libseccomp ABI.
    ctx = lib.seccomp_init(0x00050000 | errno.EPERM)
    if not ctx:
        raise OSError("Cannot initialize syscall filter")
    try:
        for name in (
            b"read", b"write", b"exit", b"exit_group", b"brk", b"mmap",
            b"munmap", b"mremap", b"futex", b"rt_sigreturn",
        ):
            number = lib.seccomp_syscall_resolve_name(name)
            if number < 0 or lib.seccomp_rule_add(ctx, 0x7FFF0000, number, 0) != 0:
                raise OSError("Cannot install required syscall rule")
        if lib.seccomp_load(ctx) != 0:
            raise OSError("Cannot activate syscall filter")
    finally:
        lib.seccomp_release(ctx)


def main() -> int:
    try:
        _install_isolation()
    except (OSError, ValueError, AttributeError):
        return 77
    raw = sys.stdin.buffer.read(MAX_INPUT + 1)
    digest = hashlib.sha256(raw).hexdigest()
    if len(raw) > MAX_INPUT or digest != EXPECTED_SHA256:
        return 65

    reader = csv.DictReader(io.StringIO(raw.decode("ascii"), newline=""))
    if tuple(reader.fieldnames or ()) != COLUMNS:
        return 65
    candidate_error = baseline_error = count = 0
    for row in reader:
        observed = int(row["observed"])
        candidate_error += abs(int(row["predicted"]) - observed)
        baseline_error += abs(int(row["baseline"]) - observed)
        count += 1

    report = {
        "dataset_sha256": digest,
        "row_count": count,
        "metrics": {"prediction_mae": candidate_error / count, "baseline_mae": baseline_error / count},
    }
    payload = json.dumps(report, allow_nan=False, sort_keys=True).encode("ascii")
    if os.write(1, payload) != len(payload):
        return 70
    return 0


if __name__ == "__main__":
    # The fixed worker has emitted all output through fd 1. No interpreter finalizers are needed.
    os._exit(main())
