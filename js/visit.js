// The auth status request creates the existing first-party PHP session and
// counts it once per UTC day. The server stores only aggregated daily totals.
fetch("auth.php?action=status", {
  credentials: "same-origin",
  cache: "no-store",
}).catch(() => {
  // Traffic logging must never affect page display.
});
