FROM python:3.12-alpine

# socat публикует порт сервера наружу: server.py по контракту слушает
# только 127.0.0.1 внутри контейнера, менять его нельзя.
RUN apk add --no-cache socat

# Сообщения сервера сразу попадают в логи контейнера.
ENV PYTHONUNBUFFERED=1

WORKDIR /app

COPY server.py .
COPY web/ web/
COPY docker-entrypoint.sh .

RUN chmod +x docker-entrypoint.sh

EXPOSE 8776

ENTRYPOINT ["./docker-entrypoint.sh"]
