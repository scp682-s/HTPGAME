#!/usr/bin/env bash
# Run in the existing Compose directory, passing a full release commit SHA.
set -euo pipefail
set +x
umask 077
revision=${1:?Provide the release commit SHA}
[[ $revision =~ ^[a-f0-9]{40}$ && -f docker-compose.yml && -d data && ! -L .env ]] || {
  echo 'Check the release ID and current HTPGame directory.' >&2
  exit 1
}
docker_cmd=(sudo -n docker)
inspect() { "${docker_cmd[@]}" inspect --format "$1" htpgame; }
[[ $(inspect '{{index .Config.Labels "com.docker.compose.project.working_dir"}}') == "$(pwd -P)" ]] || {
  echo 'The running container belongs to a different directory.' >&2
  exit 1
}
project=$(inspect '{{index .Config.Labels "com.docker.compose.project"}}')
old_image=$(inspect '{{.Image}}')
old_tag=$(inspect '{{.Config.Image}}')
compose=("${docker_cmd[@]}" compose -p "$project")
exec 9<docker-compose.yml
flock -n 9 || exit 1
mkdir -p /tmp/codex-work
work=$(mktemp -d /tmp/codex-work/htpgame.XXXXXXXX)
changed=0
stamp=$(date -u +%Y%m%d-%H%M%S)
backup="$(pwd -P)/codex-backups/release-$stamp"
candidate="htpgame-candidate:$stamp"
cleanup() {
  status=$?
  trap - EXIT
  if (( changed )); then
    echo "Restoring the previous release from $backup" >&2
    if [[ ! -f "$backup/had-env" ]]; then rm -f -- .env; fi
    sudo -n tar -xzf "$backup/source.tar.gz" &&
      "${docker_cmd[@]}" tag "$old_image" "$old_tag" &&
      "${compose[@]}" up -d --no-build --force-recreate ||
      echo "Automatic rollback failed. Inspect $backup" >&2
  fi
  if [[ -n ${staged_env:-} ]]; then rm -f -- "$staged_env"; fi
  "${docker_cmd[@]}" image rm "$candidate" >/dev/null 2>&1 || true
  rm -rf -- "$work"
  rmdir /tmp/codex-work 2>/dev/null || true
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
curl -fsSL --retry 2 --max-time 180 "https://codeload.github.com/scp682-s/HTPGAME/tar.gz/$revision" -o "$work/release.tar.gz"
tar -xz --strip-components=1 -C "$work" -f "$work/release.tar.gz"
rm -- "$work/release.tar.gz"
[[ -f "$work/.dockerignore" && -f "$work/ai.js" && -f "$work/docker-compose.yml" ]]
read -rsp 'DeepSeek API Key (hidden): ' key </dev/tty
printf '\n'
[[ $key =~ ^sk-[a-zA-Z0-9._-]{16,}$ ]] || { echo 'Invalid key format.' >&2; exit 1; }
printf 'header = "Authorization: Bearer %s"\n' "$key" |
  curl --config - --max-time 20 -fsS https://api.deepseek.com/models |
  grep -q '"deepseek-flash"' || { echo 'DeepSeek key, model access or network check failed.' >&2; exit 1; }
mkdir -p codex-backups
mkdir "$backup"
staged_env="$backup/staged.env"
echo "Backup: $backup"
if [[ -f .env ]]; then
  touch "$backup/had-env"
  grep -vE '^[[:space:]]*(export[[:space:]]+)?DEEPSEEK_API_KEY[[:space:]]*=' .env > "$staged_env" || [[ $? == 1 ]]
fi
printf '\nDEEPSEEK_API_KEY=%s\n' "$key" >> "$staged_env"
unset key DEEPSEEK_API_KEY
sudo -n tar --exclude=./codex-backups --exclude=./.git --exclude=./data --exclude=./uploads --exclude=./logs -czf - . > "$backup/source.tar.gz"
printf '%s\n' "$old_image" "$old_tag" > "$backup/previous-image"
"${docker_cmd[@]}" tag "$old_image" "htpgame-rollback:$stamp"
new_tag="$project-htpgame"
"${docker_cmd[@]}" build -t "$candidate" "$work"
"${docker_cmd[@]}" run --rm --entrypoint sh "$candidate" -ec \
  'nginx -t && node -e "require(\"better-sqlite3\")(\":memory:\").close(); require(\"bcrypt\")"'
changed=1
for file in "$work"/* "$work"/.dockerignore; do
  cp -R -- "$file" ./
done
mv -- "$staged_env" .env
"${docker_cmd[@]}" tag "$candidate" "$new_tag"
"${compose[@]}" up -d --no-build --force-recreate
for attempt in {1..30}; do
  if [[ $(inspect '{{.Image}}') == $("${docker_cmd[@]}" image inspect --format '{{.Id}}' "$new_tag") ]] &&
    curl -fs http://127.0.0.1/ -o /dev/null &&
    curl -fs -H 'Content-Type: application/json' -d '{"imageSource":"photo/1.png"}' http://127.0.0.1/api/validate-image | grep -q '"valid":true' &&
    "${docker_cmd[@]}" exec htpgame node -e 'if (!process.env.DEEPSEEK_API_KEY) process.exit(1)'; then
    changed=0
    echo "HTPGame ready: $revision"
    exit 0
  fi
  sleep 2
done
echo 'Health check failed.' >&2
exit 1
