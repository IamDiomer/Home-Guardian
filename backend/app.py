
from flask import Flask, Response, request, jsonify, url_for
from flask_cors import CORS
from ultralytics import YOLO
import cv2
import base64
import binascii
import numpy as np
import os
import sqlite3
from contextlib import closing
from datetime import datetime, timezone
from uuid import UUID

app = Flask(__name__)
app.config["ALERTAS_DB"] = os.path.join(app.instance_path, "alertas.sqlite3")

CORS(app, resources={
    r"/*": {
        "origins": [
            "http://localhost:4200",
            "http://127.0.0.1:4200",
            "https://7rhrqpxn-4200.brs.devtunnels.ms",
            "https://kvlxg34h-4200.brs.devtunnels.ms"
        ]
    }
})

# Cargar el modelo YOLOv8
modelo = YOLO("best.pt")

# Carpeta donde se guardan las imágenes
carpeta_resultados = os.path.join(
    app.static_folder,
    "resultados"
)

os.makedirs(carpeta_resultados, exist_ok=True)


@app.route("/", methods=["GET"])
def inicio():
    return jsonify({
        "estado": "activo",
        "mensaje": "API de deteccion YOLOv8",
        "endpoints": [
            "/api/estado",
            "/detectar",
            "/detectar_camara",
            "/guardar_deteccion",
            "/api/alertas"
        ]
    })


@app.route("/api/estado", methods=["GET"])
def estado():
    return jsonify({
        "estado": "correcto",
        "mensaje": "La API funciona correctamente"
    })


def detectar_objetos(imagen, guardar=False):
    resultados = modelo.predict(
        source=imagen,
        conf=0.5,
        verbose=False
    )

    resultado = resultados[0]
    objetos = []

    for caja in resultado.boxes:
        clase = int(caja.cls[0])
        confianza = float(caja.conf[0])

        objetos.append({
            "nombre": modelo.names[clase],
            "confianza": round(confianza * 100, 2)
        })

    # Imagen con las cajas y nombres de los objetos
    imagen_resultado = resultado.plot()

    nombre_archivo = None

    # Guardar automáticamente solo si se solicita
    if guardar:
        nombre_archivo = datetime.now().strftime(
            "deteccion_%Y%m%d_%H%M%S_%f.jpg"
        )

        ruta_imagen = os.path.join(
            carpeta_resultados,
            nombre_archivo
        )

        if not cv2.imwrite(ruta_imagen, imagen_resultado):
            raise RuntimeError("No se pudo guardar la imagen")

    correcto, buffer = cv2.imencode(
        ".jpg",
        imagen_resultado
    )

    if not correcto:
        raise RuntimeError("No se pudo procesar la imagen")

    imagen_base64 = base64.b64encode(
        buffer.tobytes()
    ).decode("utf-8")

    return {
        "imagen": imagen_base64,
        "objetos": objetos,
        "total": len(objetos),
        "archivo": nombre_archivo
    }


# Detectar objetos en una imagen subida
@app.route("/detectar", methods=["POST"])
def detectar():
    if "imagen" not in request.files:
        return jsonify({
            "error": "No se recibió ninguna imagen"
        }), 400

    archivo = request.files["imagen"]

    datos = np.frombuffer(
        archivo.read(),
        np.uint8
    )

    imagen = cv2.imdecode(
        datos,
        cv2.IMREAD_COLOR
    )

    if imagen is None:
        return jsonify({
            "error": "La imagen no es válida"
        }), 400

    try:
        resultado = detectar_objetos(imagen, guardar=True)
        return jsonify(resultado)

    except Exception:
        app.logger.exception("Error al detectar la imagen")
        return jsonify({
            "error": "No se pudo procesar la imagen"
        }), 500


# Detectar objetos en los fotogramas de la cámara
# Esta ruta NO guarda imágenes en la carpeta
@app.route("/detectar_camara", methods=["POST"])
def detectar_camara():
    if "imagen" not in request.files:
        return jsonify({
            "error": "No se recibió el fotograma de la cámara"
        }), 400

    archivo = request.files["imagen"]

    datos = np.frombuffer(
        archivo.read(),
        np.uint8
    )

    imagen = cv2.imdecode(
        datos,
        cv2.IMREAD_COLOR
    )

    if imagen is None:
        return jsonify({
            "error": "El fotograma no es válido"
        }), 400

    try:
        resultado = detectar_objetos(imagen, guardar=False)
        return jsonify(resultado)

    except Exception:
        app.logger.exception("Error al procesar el fotograma")
        return jsonify({
            "error": "No se pudo procesar el fotograma"
        }), 500


def decodificar_fotograma(imagen_base64):
    contenido = base64.b64decode(imagen_base64.split(",", 1)[-1], validate=True)
    if not contenido:
        return None
    return cv2.imdecode(np.frombuffer(contenido, np.uint8), cv2.IMREAD_COLOR)


def conectar_alertas():
    ruta = app.config["ALERTAS_DB"]
    os.makedirs(os.path.dirname(os.path.abspath(ruta)), exist_ok=True)
    conexion = sqlite3.connect(ruta)
    conexion.row_factory = sqlite3.Row
    return conexion


def preparar_alertas(conexion):
    conexion.execute("""
        CREATE TABLE IF NOT EXISTS alertas (
            id TEXT PRIMARY KEY,
            clase TEXT NOT NULL CHECK (clase IN ('smoke', 'flame')),
            fecha TEXT NOT NULL,
            confianza_maxima REAL NOT NULL CHECK (confianza_maxima BETWEEN 0 AND 100),
            evidencia BLOB NOT NULL
        )
    """)


def datos_alerta(fila):
    return {
        **dict(fila),
        "url_evidencia": url_for("evidencia_alerta", evento_id=fila["id"])
    }


@app.get("/api/alertas")
def historial_alertas():
    with closing(conectar_alertas()) as conexion:
        preparar_alertas(conexion)
        filas = conexion.execute("""
            SELECT id, clase, fecha, confianza_maxima FROM alertas
            ORDER BY fecha DESC, rowid DESC
        """)
        return jsonify([datos_alerta(fila) for fila in filas])


@app.delete("/api/alertas/<uuid:evento_id>")
def eliminar_alerta(evento_id: UUID):
    with closing(conectar_alertas()) as conexion, conexion:
        preparar_alertas(conexion)
        conexion.execute("DELETE FROM alertas WHERE id = ?", (str(evento_id),))
    return "", 204


@app.put("/api/alertas/<uuid:evento_id>")
def registrar_alerta(evento_id: UUID):
    datos = request.get_json(silent=True)
    if not isinstance(datos, dict):
        return jsonify(error="Se requieren los datos del evento"), 400

    confianza = datos.get("confianza_maxima")
    if type(confianza) not in (int, float) or not 0 <= confianza <= 100:
        return jsonify(error="La confianza debe estar entre 0 y 100"), 400

    clase = datos.get("clase")
    fecha = datos.get("fecha")
    if clase not in ("smoke", "flame") or not isinstance(fecha, str):
        return jsonify(error="La clase o la fecha del evento no es válida"), 400
    try:
        inicio = datetime.fromisoformat(fecha.replace("Z", "+00:00"))
        if inicio.utcoffset() is None:
            raise ValueError("Fecha sin zona horaria")
        fecha = inicio.astimezone(timezone.utc).isoformat()
    except (ValueError, OverflowError):
        return jsonify(error="La fecha debe incluir la zona horaria"), 400

    evidencia = None
    if "imagen" in datos:
        try:
            imagen = decodificar_fotograma(datos["imagen"]) if isinstance(datos["imagen"], str) else None
        except (ValueError, cv2.error):
            imagen = None
        if imagen is None:
            return jsonify(error="El fotograma anotado no es válido"), 400
        correcto, jpg = cv2.imencode(".jpg", imagen)
        if not correcto:
            return jsonify(error="No se pudo codificar el fotograma"), 500
        evidencia = jpg.tobytes()

    clave = str(evento_id)
    with closing(conectar_alertas()) as conexion, conexion:
        preparar_alertas(conexion)
        conexion.execute("BEGIN IMMEDIATE")
        fila = conexion.execute(
            "SELECT id, clase, fecha, confianza_maxima FROM alertas WHERE id = ?", (clave,)
        ).fetchone()
        if fila is None:
            if evidencia is None:
                return jsonify(error="Se requiere evidencia para el primer registro"), 400
            conexion.execute(
                "INSERT INTO alertas VALUES (?, ?, ?, ?, ?)",
                (clave, clase, fecha, confianza, evidencia)
            )
            return jsonify(datos_alerta(dict(id=clave, clase=clase, fecha=fecha,
                                             confianza_maxima=confianza))), 201
        if fila["clase"] != clase or fila["fecha"] != fecha:
            return jsonify(error="El identificador corresponde a otro evento"), 409

        maxima = max(fila["confianza_maxima"], confianza)
        if maxima > fila["confianza_maxima"]:
            conexion.execute(
                "UPDATE alertas SET confianza_maxima = ? WHERE id = ?", (maxima, clave)
            )
        return jsonify(datos_alerta({**dict(fila), "confianza_maxima": maxima}))


@app.get("/api/alertas/<uuid:evento_id>/evidencia")
def evidencia_alerta(evento_id: UUID):
    with closing(conectar_alertas()) as conexion:
        preparar_alertas(conexion)
        fila = conexion.execute(
            "SELECT evidencia FROM alertas WHERE id = ?", (str(evento_id),)
        ).fetchone()
        if fila is None:
            return jsonify(error="Evidencia no encontrada"), 404
        return Response(fila["evidencia"], mimetype="image/jpeg")


# Guardar manualmente una detección de la cámara
@app.route("/guardar_deteccion", methods=["POST"])
def guardar_deteccion():
    datos_json = request.get_json(silent=True) or {}
    imagen_base64 = datos_json.get("imagen", "")

    if not isinstance(imagen_base64, str) or not imagen_base64:
        return jsonify({
            "error": "No se recibió la imagen para guardar"
        }), 400

    try:
        imagen = decodificar_fotograma(imagen_base64)

        if imagen is None:
            return jsonify({
                "error": "La imagen enviada no es válida"
            }), 400

        nombre_archivo = datetime.now().strftime(
            "deteccion_%Y%m%d_%H%M%S_%f.jpg"
        )

        ruta_imagen = os.path.join(
            carpeta_resultados,
            nombre_archivo
        )

        if not cv2.imwrite(ruta_imagen, imagen):
            raise RuntimeError("No se pudo escribir el archivo")

        return jsonify({
            "mensaje": "Detección guardada correctamente",
            "archivo": nombre_archivo,
            "url": f"/static/resultados/{nombre_archivo}"
        }), 201

    except (ValueError, binascii.Error):
        return jsonify({
            "error": "La imagen Base64 no es válida"
        }), 400

    except Exception:
        app.logger.exception("Error al guardar la detección")
        return jsonify({
            "error": "No se pudo guardar la detección"
        }), 500


if __name__ == "__main__":
    app.run(
        host="127.0.0.1",
        port=5000,
        debug=True
    )
