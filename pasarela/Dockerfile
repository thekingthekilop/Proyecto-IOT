FROM python:3.11-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY casaiot_pasarela ./casaiot_pasarela
RUN useradd --system --no-create-home casaiot && mkdir -p /datos && chown casaiot /datos
USER casaiot
ENV DB_RUTA=/datos/casaiot.db PYTHONUNBUFFERED=1
EXPOSE 8000
HEALTHCHECK --interval=15s --timeout=3s CMD python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/api/salud')"
CMD ["python", "-m", "casaiot_pasarela"]
