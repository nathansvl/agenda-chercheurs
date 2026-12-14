"""Inscription des lecteurs dans SOURCES (ordre de lecture ; la plus longue en dernier)."""
from . import SOURCES, kikourou

SOURCES[:] = [
    ('kikourou', kikourou.collecter),
]
