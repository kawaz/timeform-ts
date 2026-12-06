# timeform-ts justfile

set shell := ["bash", "-euo", "pipefail", "-c"]

set positional-arguments

# default behaviour: alias for `list`
default: list

# show the recipe list
list:
    @just --list --unsorted

# ---------- dev ----------

# install dev dependencies
install:
    bun install --frozen-lockfile

# run tests
test *args:
    bun test "$@"

# type check (tsc --noEmit)
check:
    bun x tsc --noEmit

# copy fixtures/ of the spec repo (kawaz/timeform) at <rev> into test/fixtures/timeform/ and pin the commit (source: $TIMEFORM_SPEC_REPO, default ../../timeform/main)
update-fixtures rev:
    scripts/fixtures.sh update "$1"

# check that test/fixtures/timeform/ matches fixtures/ of the pinned commit
verify-fixtures:
    scripts/fixtures.sh verify

# ---------- gates ----------

# working copy is clean
[private]
ensure-clean:
    bump-semver vcs is clean

# fail if the current bookmark / branch is not the default
[private]
check-on-default-branch:
    bump-semver vcs is on-default-branch

# ---------- push ----------

# push default branch to origin
push: check-on-default-branch ensure-clean verify-fixtures check test
    bump-semver vcs push --branch "$(bump-semver vcs get default-branch)" --jj-bookmark-auto-advance
