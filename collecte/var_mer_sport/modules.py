"""Inscription des lecteurs dans SOURCES (ordre de lecture ; la plus longue en dernier)."""
from . import SOURCES, kikourou, utrail

SOURCES[:] = [
    ('kikourou', kikourou.collecter),
    ('utrail', utrail.collecter),
]
