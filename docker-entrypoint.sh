#!/bin/sh
# Запуск учебного портала «Контур» в контейнере.
#
# server.py слушает 127.0.0.1:8775 внутри контейнера (так заложено в проекте,
# сервер не изменяем). socat принимает внешние подключения на 0.0.0.0:8776 и
# передаёт их на локальный порт сервера; Docker пробрасывает 8775 -> 8776,
# поэтому в браузере портал открывается по прежнему адресу 127.0.0.1:8775.
# Заголовки Host и Origin при такой передаче не меняются, проверки сервера
# проходят как при обычном запуске.

mkdir -p /app/runtime

# Публичный адрес портала (за nginx с HTTPS), например https://example.ru.
EXTRA=""
if [ -n "$PORTAL_PUBLIC_URL" ]; then
  EXTRA="--public-url $PORTAL_PUBLIC_URL"
fi

DB=/app/runtime/portal.sqlite3

if [ ! -f "$DB" ] && [ -z "$PORTAL_TRAINING_PASSWORD" ]; then
  echo "База /app/runtime/portal.sqlite3 не найдена."
  echo "Учебный пароль нельзя вводить вручную в контейнер без терминала."
  echo "Два способа: подключите существующую папку runtime как том (сделано"
  echo "в docker-compose.yml) или задайте переменную PORTAL_TRAINING_PASSWORD"
  echo "(минимум 10 символов) в секции environment файла docker-compose.yml."
  exit 1
fi

if [ ! -f "$DB" ]; then
  # Первое создание базы: пароль передаётся в штатные два скрытых запроса
  # сервера через stdin, нигде не печатается и не сохраняется в файлах.
  printf '%s\n%s\n' "$PORTAL_TRAINING_PASSWORD" "$PORTAL_TRAINING_PASSWORD" \
    | python server.py --port 8775 --data-dir /app/runtime $EXTRA &
else
  python server.py --port 8775 --data-dir /app/runtime $EXTRA &
fi

socat TCP4-LISTEN:8776,bind=0.0.0.0,fork,reuseaddr TCP4:127.0.0.1:8775 &

# Остановка: docker stop присылает TERM, завершаем оба процесса.
trap 'kill 0' TERM INT
wait
