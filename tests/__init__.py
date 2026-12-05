"""Test package. Importing it installs an offline network guard (N14 ``offline-test-suite``).

Every in-process ``socket.connect``/``connect_ex``/``sendto``/``sendmsg``, forward lookup
(``getaddrinfo``/``gethostbyname[_ex]``) and reverse lookup (``gethostbyaddr``/``getnameinfo``) for a
non-loopback host raises ``OSError("live network blocked in tests")``. Loopback (``127.0.0.0/8``, ``::1``, ``localhost``) and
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


def _guard_host(host: object) -> None:
    if not is_loopback_host(host):
        raise OSError(BLOCKED_MESSAGE)


def install_offline_guard() -> None:
    """Patch ``socket`` once (idempotent; the patched functions carry an inspectable marker)."""
    if getattr(socket.socket.connect, _MARKER, False):
        return
    cls = socket.socket
    original = {name: getattr(cls, name) for name in ("connect", "connect_ex", "sendto", "sendmsg")
                if hasattr(cls, name)}
    lookups = {name: getattr(socket, name) for name in ("getaddrinfo", "gethostbyname", "gethostbyname_ex",
                                                        "gethostbyaddr", "getnameinfo")}

    def connect(self, address):
        _guard_address(self, address)
        return original["connect"](self, address)

    def connect_ex(self, address):
        _guard_address(self, address)
        return original["connect_ex"](self, address)

    def sendto(self, data, *args):
        # sendto(data, address) or sendto(data, flags, address)
        if args:
            _guard_address(self, args[-1])
        return original["sendto"](self, data, *args)

    def sendmsg(self, buffers, ancdata=(), flags=0, address=None):
        if address is not None:
            _guard_address(self, address)
            return original["sendmsg"](self, buffers, ancdata, flags, address)
        return original["sendmsg"](self, buffers, ancdata, flags)

    def getaddrinfo(host, *args, **kwargs):
        _guard_host(host)
        return lookups["getaddrinfo"](host, *args, **kwargs)

    def gethostbyname(host):
        _guard_host(host)
        return lookups["gethostbyname"](host)

    def gethostbyname_ex(host):
        _guard_host(host)
        return lookups["gethostbyname_ex"](host)

    def gethostbyaddr(host):
        _guard_host(host)
        return lookups["gethostbyaddr"](host)

    def getnameinfo(sockaddr, flags):
        _guard_host(sockaddr[0] if isinstance(sockaddr, tuple) and sockaddr else sockaddr)
        return lookups["getnameinfo"](sockaddr, flags)

    methods = {"connect": connect, "connect_ex": connect_ex, "sendto": sendto, "sendmsg": sendmsg}
    functions = {"getaddrinfo": getaddrinfo, "gethostbyname": gethostbyname, "gethostbyname_ex": gethostbyname_ex,
                 "gethostbyaddr": gethostbyaddr, "getnameinfo": getnameinfo}
    for name, function in {**methods, **functions}.items():
        setattr(function, _MARKER, True)
    for name, function in methods.items():
        if name in original:
            setattr(cls, name, function)
    for name, function in functions.items():
        setattr(socket, name, function)


GUARDED = ("connect", "connect_ex", "sendto", "getaddrinfo", "gethostbyname", "gethostbyname_ex", "gethostbyaddr",
           "getnameinfo")


def offline_guard_installed() -> bool:
    return all(getattr(getattr(socket.socket, name, None) or getattr(socket, name), _MARKER, False)
               for name in GUARDED)


install_offline_guard()
