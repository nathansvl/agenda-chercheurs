"""Inscription des lecteurs dans SOURCES (ordre de lecture ; la plus longue en dernier)."""
from . import SOURCES, bormes, kikourou, utrail

SOURCES[:] = [
    ('kikourou', kikourou.collecter),
    ('utrail', utrail.collecter),
    ('ville-bormes', bormes.collecter),  # une fiche par sortie
]
