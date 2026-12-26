FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends libgomp1 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY backend/speech/requirements.txt backend/speech/requirements-setup.txt ./
RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir -r requirements.txt -r requirements-setup.txt
COPY backend/speech/ .
# The models go into the image, so the container needs no internet to run.
# Build with --build-arg HINDI_VOICE=--include-hindi-voice after reading its licence.
ARG HINDI_VOICE=
RUN python download_models.py ${HINDI_VOICE} && rm -rf /root/.cache/huggingface
ENV PORT=8002
CMD ["sh", "-c", "uvicorn main:app --host 0.0.0.0 --port ${PORT}"]
