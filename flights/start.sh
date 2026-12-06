#!/bin/sh
# Start a saved flight in the running X-Plane 12: ./flights/start.sh flights/mpda-approach-t210m.json
curl -s -X POST http://127.0.0.1:8086/api/v3/flight -H 'Content-Type: application/json' -d @"${1:?flight json}"; echo
