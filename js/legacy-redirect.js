// Forward the retired user-interface.html to the main app, keeping ?kmz=... and #hash.
// location.search is empty or starts with "?", so the target always stays on this origin.
// External file (not inline) so it keeps working once CSP drops 'unsafe-inline'.
location.replace("/" + location.search + location.hash);
