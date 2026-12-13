# SmartCA mock for the thesis demo. NOT a VNPT service.
FROM python:3.12-alpine
# tzdata: pyHanko loads a timezone at import. Build tools only for wheels missing on musl/arm64.
COPY requirements.txt /tmp/requirements.txt
RUN apk add --no-cache tzdata \
 && apk add --no-cache --virtual .build gcc musl-dev libffi-dev \
 && pip install --no-cache-dir -r /tmp/requirements.txt \
 && apk del .build \
 && rm /tmp/requirements.txt
WORKDIR /srv
COPY server.py ./
ENV MOCK_HOST=0.0.0.0 MOCK_PORT=8765 MOCK_DATA_DIR=/data PYTHONUNBUFFERED=1
EXPOSE 8765
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO /dev/null http://127.0.0.1:8765/app || exit 1
CMD ["python", "-W", "ignore", "server.py"]
