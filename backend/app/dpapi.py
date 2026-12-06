"""Windows DPAPI through ctypes: encrypt bytes so that only the current Windows account
on this laptop can decrypt them (ADR 0007). Used for the backup key and Drive tokens."""

import ctypes
from ctypes import wintypes


class _Blob(ctypes.Structure):
    _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]


_UI_FORBIDDEN = 0x1  # never show a prompt: the server may run with no console


def _transform(function, data: bytes) -> bytes:
    buffer = ctypes.create_string_buffer(data, len(data))
    source = _Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_char)))
    result = _Blob()
    if not function(ctypes.byref(source), None, None, None, None, _UI_FORBIDDEN, ctypes.byref(result)):
        raise ctypes.WinError()
    try:
        return ctypes.string_at(result.pbData, result.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(result.pbData)


def protect(data: bytes) -> bytes:
    return _transform(ctypes.windll.crypt32.CryptProtectData, data)


def unprotect(data: bytes) -> bytes:
    return _transform(ctypes.windll.crypt32.CryptUnprotectData, data)
