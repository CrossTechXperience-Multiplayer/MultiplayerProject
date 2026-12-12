#!/bin/sh
# Run npm/npx in a node:22-alpine container (the dev host has no Node). Run from Parts/Playercontrol.
# Examples: tools/npm.sh npm test   |   tools/npm.sh npx tsc -p tsconfig.json   |   tools/npm.sh npm run build
# Uses the host network so `npm run load-test` can reach the running container on localhost.
exec docker run --rm --network host -u "$(id -u):$(id -g)" -e HOME=/tmp -v "$(pwd)":/w -w /w node:22-alpine "$@"
