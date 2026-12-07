#!/usr/bin/env bash
# Stops the instance launch.sh started (and only that one: matched by port).
port=${PEAR_CDP_PORT:-9333}
pids=$(pgrep -f -- "--remote-debugging-port=$port" | grep -vx "$$" || true)
[[ -n $pids ]] && kill $pids && echo "Stopped." || echo "Not running."
