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

# dist/ に JS と .d.ts を作り直す
build:
    rm -rf dist
    ./node_modules/.bin/tsc -p tsconfig.build.json

# run tests
test *args:
    bun test "$@"

# type check (tsc --noEmit)
check:
    bun x tsc --noEmit

# package が組めるか (dist を作ってから)
check-pack: build
    bun pm pack --dry-run

# bump package.json version (level: patch / minor / major) and commit it
bump-version level="patch":
    jj commit -m "Release v$(bump-semver {{ level }} package.json --write --no-hint)" package.json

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

# ---------- flow ----------

# rebase the current worktree onto origin/<default branch>
sync:
    bump-semver vcs sync --onto "$(bump-semver vcs get default-branch)@origin"

# ---------- push ----------

# push default branch to origin (a push that raises package.json version is released to npm by the Release workflow)
push: check-on-default-branch ensure-clean verify-fixtures check check-pack test
    bump-semver vcs push --branch "$(bump-semver vcs get default-branch)" --jj-bookmark-auto-advance
