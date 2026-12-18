#!/bin/sh
set -eu

# 启动 Nginx
nginx

# 启动 Node.js 应用
exec node server.js
