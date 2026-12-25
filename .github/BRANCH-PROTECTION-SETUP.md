# Protect the `main` branch

**Current state at the last repository check:** GitHub reported `main` as unprotected. The deployment workflows now run the full reusable test workflow before deploying Pages or the Cloudflare Worker, but repository-level branch protection is still a separate control.

## Recommended rule

In GitHub, open **asnad68/VERQIVIA → Settings → Branches** and add a branch protection rule (or equivalent ruleset) for the branch pattern:

```text
main
```

Enable:

1. **Require a pull request before merging.** For a solo-maintained repository, do not require an approval count that cannot be met; the PR requirement itself blocks ordinary direct pushes.
2. **Require status checks to pass before merging.** Select the checks once they appear in the check picker:
   - `VERQIVIA Tests / test`
   - `VERQIVIA Tests / postgres`
   - `VERQIVIA Tests / container`
   - `CodeQL (javascript-typescript)`
   - `CodeQL (python)`
3. **Block force pushes** and **block branch deletion** for `main`.
4. Keep administrators subject to the rule where the GitHub UI offers that setting, rather than relying on routine bypass.

Do not require the Pages-only site-quality check for every change: that workflow is path-filtered and may not produce a check on a worker-only change. The full test and CodeQL workflows run for every pull request to `main`.

## Important distinction

The release workflows are already designed to stop deployment if their required full-test job fails. Branch protection adds a separate governance barrier against direct commits and force pushes. This document is a setup guide, **not evidence that the branch rule has been enabled**. After applying the settings, reopen the repository branch/ruleset page and verify that the rule is active for `main`.
