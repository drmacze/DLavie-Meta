#!/bin/bash
set -e

ADK=/home/runner/workspace/.bin/adk
AGENT_DIR=/home/runner/workspace/agent/DLavie

echo "Authenticating with Botpress..."
$ADK login --token "${BP_TOKEN}" 2>&1

echo "Starting ADK Dev Server..."
cd "$AGENT_DIR"
exec $ADK dev --non-interactive
