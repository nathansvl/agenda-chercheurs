// Après une navigation vers une ancre (mois, jour), le focus va au titre visé.
if (location.hash) { const c = document.getElementById(location.hash.slice(1)); if (c) { c.setAttribute('tabindex', '-1'); c.focus(); } }
