#!/bin/sh
git diff --quiet && git diff --cached --quiet && [ -z "$(git ls-files --others --exclude-standard)" ] && echo "Nada que commitear." && exit 0
git add .
git commit -m "${1:-Update}"

git push
