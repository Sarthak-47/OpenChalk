FROM python:3.13-slim
WORKDIR /app
COPY pyproject.toml ./
COPY openchalk_engine ./openchalk_engine
RUN pip install --no-cache-dir -e .
ENV OPENCHALK_MODELS_DIR=/models
EXPOSE 8765
CMD ["uvicorn", "openchalk_engine.main:app", "--host", "0.0.0.0", "--port", "8765"]
