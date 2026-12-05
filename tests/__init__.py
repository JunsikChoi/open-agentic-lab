"""Test package. Importing it installs an offline network guard (N14 ``offline-test-suite``).

Every in-process ``socket.connect``/``connect_ex`` and name lookup to a non-loopback host raises
``OSError("live network blocked in tests")``. Loopback (``127.0.0.0/8``, ``::1``, ``localhost``) and
Unix domain sockets keep working. ``make test`` runs ``unittest discover -s tests -t .`` so this package
is always imported; ``python -m unittest tests.test_x`` imports it as well. Subprocess children are not
covered.
"""

from __future__ import annotations

import ipaddress
import socket

BLOCKED_MESSAGE = "live network blocked in tests"
LOOPBACK_NAMES = {"localhost", "localhost.localdomain", "ip6-localhost", "ip6-loopback"}
_MARKER = "_oal_offline_guard"


def is_loopback_host(host: object) -> bool:
    """True for loopback addresses, ``localhost`` and the empty/None host used for local binds."""
    if host is None:
        return True
    if isinstance(host, (bytes, bytearray)):
        try:
            host = bytes(host).decode("ascii")
        except UnicodeDecodeError:
            return False
    if not isinstance(host, str):
        return False
    name = host.strip().strip("[]").split("%", 1)[0].rstrip(".").lower()
    if name in ("", *LOOPBACK_NAMES) or name.endswith(".localhost"):
        return True
    try:
        return ipaddress.ip_address(name).is_loopback
    except ValueError:
        return False


def _guard_address(sock: socket.socket, address: object) -> None:
    if getattr(socket, "AF_UNIX", None) is not None and sock.family == socket.AF_UNIX:
        return
    host = address[0] if isinstance(address, tuple) and address else address
    if not is_loopback_host(host):
        raise OSError(BLOCKED_MESSAGE)


def install_offline_guard() -> None:
    """Patch ``socket`` once (idempotent; the patched functions carry an inspectable marker)."""
    if getattr(socket.socket.connect, _MARKER, False):
        return
    original_connect = socket.socket.connect
    original_connect_ex = socket.socket.connect_ex
    original_getaddrinfo = socket.getaddrinfo
    original_gethostbyname = socket.gethostbyname
    original_gethostbyname_ex = socket.gethostbyname_ex

    def connect(self, address):
        _guard_address(self, address)
        return original_connect(self, address)

    def connect_ex(self, address):
        _guard_address(self, address)
        return original_connect_ex(self, address)

    def getaddrinfo(host, *args, **kwargs):
        if not is_loopback_host(host):
            raise OSError(BLOCKED_MESSAGE)
        return original_getaddrinfo(host, *args, **kwargs)

    def gethostbyname(host):
        if not is_loopback_host(host):
            raise OSError(BLOCKED_MESSAGE)
        return original_gethostbyname(host)

    def gethostbyname_ex(host):
        if not is_loopback_host(host):
            raise OSError(BLOCKED_MESSAGE)
        return original_gethostbyname_ex(host)

    for function in (connect, connect_ex, getaddrinfo, gethostbyname, gethostbyname_ex):
        setattr(function, _MARKER, True)
    socket.socket.connect = connect
    socket.socket.connect_ex = connect_ex
    socket.getaddrinfo = getaddrinfo
    socket.gethostbyname = gethostbyname
    socket.gethostbyname_ex = gethostbyname_ex


def offline_guard_installed() -> bool:
    return all(getattr(fn, _MARKER, False) for fn in (socket.socket.connect, socket.socket.connect_ex,
                                                       socket.getaddrinfo))


install_offline_guard()
