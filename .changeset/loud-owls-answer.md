---
'@mmntm/weblate-mcp': patch
---

Fix `WEBLATE_API_URL` with a trailing slash (`…/api/`) silently reporting no projects (#15).

A request that does not get Weblate's answer now fails instead of looking like an empty result: any status other than 200, a body that is not JSON, and a list answer without its list. Projects, components, changes and search require a `results` array; project languages require a top-level array. Redirects are no longer followed, so configure the final API URL. These errors do not repeat the response body.
