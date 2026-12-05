# timeform-ts justfile
#
# recipe は push の gate だけを持つ。

set shell := ["bash", "-euo", "pipefail", "-c"]

set positional-arguments

# default behaviour: alias for `list`
default: list

# show the recipe list
list:
    @just --list --unsorted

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
push: check-on-default-branch ensure-clean
    bump-semver vcs push --branch "$(bump-semver vcs get default-branch)" --jj-bookmark-auto-advance
