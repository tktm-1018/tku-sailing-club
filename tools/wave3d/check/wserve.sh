#!/bin/bash
# serve the staged wave viewer (or the folder in WDIR) on 8140 only while one command runs:  wserve.sh <command...>
python3 -m http.server 8140 --bind 127.0.0.1 --directory "${WDIR:-/home/claude/waveview}" >/dev/null 2>&1 &
SP=$!
sleep 0.7
kill -0 $SP 2>/dev/null || { echo "wserve: the server did not start (is port 8140 in use?)" >&2; exit 97; }
cd /home/claude/tools && "$@"; RC=$?
kill $SP 2>/dev/null; wait $SP 2>/dev/null
exit $RC
