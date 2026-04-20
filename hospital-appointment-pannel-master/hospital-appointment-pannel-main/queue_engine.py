"""
Smart queue ordering and wait-time estimation.
Uses pure Python; optional C library accelerates weighted batch sums when available.
"""
from __future__ import annotations

import ctypes
import os
import sys
from typing import Any, List, Optional, Tuple

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
_NATIVE = None


def _load_native():
    global _NATIVE
    if _NATIVE is not None:
        return _NATIVE
    names = []
    if sys.platform == "win32":
        names.append(os.path.join(BASE_DIR, "native", "queue_opt.dll"))
        names.append(os.path.join(BASE_DIR, "queue_opt.dll"))
    else:
        names.append(os.path.join(BASE_DIR, "native", "libqueue_opt.so"))
        names.append(os.path.join(BASE_DIR, "libqueue_opt.so"))
    for path in names:
        if os.path.isfile(path):
            try:
                _NATIVE = ctypes.CDLL(path)
                return _NATIVE
            except OSError:
                continue
    _NATIVE = False
    return None


def weighted_sum_wait_minutes(ahead_counts: List[int], slot_minutes: List[int]) -> int:
    """Sum of (people ahead in segment * minutes per segment). Pure Python fallback always works."""
    if len(ahead_counts) != len(slot_minutes):
        raise ValueError("Length mismatch")
    lib = _load_native()
    if lib and len(ahead_counts) > 0:
        try:
            lib.queue_weighted_sum.argtypes = [
                ctypes.POINTER(ctypes.c_int32),
                ctypes.POINTER(ctypes.c_int32),
                ctypes.c_int32,
            ]
            lib.queue_weighted_sum.restype = ctypes.c_int64
            n = len(ahead_counts)
            w = (ctypes.c_int32 * n)(*ahead_counts)
            v = (ctypes.c_int32 * n)(*slot_minutes)
            return int(lib.queue_weighted_sum(w, v, n))
        except (AttributeError, OSError):
            pass
    return sum(a * b for a, b in zip(ahead_counts, slot_minutes))


def sort_waiting_appointments(rows: List[dict]) -> List[dict]:
    """
    rows: each has 'priority' (int), 'queue_number' (int), 'status' (str).
    Returns only waiting rows, sorted: higher priority first, then lower queue_number.
    """
    waiting = [r for r in rows if r.get("status") == "waiting"]
    return sorted(
        waiting,
        key=lambda r: (-int(r.get("priority") or 0), int(r.get("queue_number") or 0)),
    )


def position_in_smart_queue(
    target: dict, all_rows: List[dict]
) -> Tuple[int, int]:
    """
    Returns (1-based position among waiting, count ahead) for target appointment.
    """
    ordered = sort_waiting_appointments(all_rows)
    tid = target.get("id")
    for i, r in enumerate(ordered):
        if r.get("id") == tid:
            return (i + 1, i)
    return (0, 0)


def estimate_wait_minutes(
    ahead_count: int, avg_consult_minutes: int, doctor_slot_minutes: int
) -> int:
    """Rough ETA: people ahead * average minutes per patient."""
    slot = max(1, int(avg_consult_minutes or doctor_slot_minutes or 15))
    return max(0, ahead_count * slot)
