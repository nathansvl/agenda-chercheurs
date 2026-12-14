"""Inscription des lecteurs dans SOURCES (ordre de lecture ; la plus longue en dernier)."""
from . import SOURCES, bandol, bormes, kikourou, pierrefeu, utrail

SOURCES[:] = [
    ('kikourou', kikourou.collecter),
    ('utrail', utrail.collecter),
    ('ville-pierrefeu', pierrefeu.collecter),
    ('ville-bandol', bandol.collecter),
    ('ville-bormes', bormes.collecter),  # une fiche par sortie
]
