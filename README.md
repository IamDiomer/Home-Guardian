# Home Guardian

**Sistema inteligente de detección de humo y fuego en interiores mediante Computer Vision y YOLOv8.**

Home Guardian analiza imágenes y fotogramas de una cámara, muestra las detecciones anotadas y genera alertas visuales y sonoras. También conserva evidencias para revisar los eventos detectados.

La aplicación combina una interfaz Angular 20 con una API Flask que ejecuta el modelo `best.pt` mediante Ultralytics.

## Funcionalidades

- Selección de cámara y análisis periódico de fotogramas.
- Carga de imágenes y comparación del original con el resultado anotado.
- Visualización de clases detectadas, cantidades y porcentajes de confianza.
- Alertas de humo y fuego tras tres fotogramas analizados consecutivos con la misma clase.
- Sirena con opción de silenciar y monitoreo continuo al navegar entre pantallas.
- Historial de alertas en SQLite, con filtro por tipo, fecha, confianza máxima y evidencia visual.
- Eliminación individual de alertas y su evidencia, con confirmación previa.
- Guardado automático de imágenes analizadas y manual de capturas de cámara.
- Historial local de capturas guardadas, con un máximo de 30 entradas.
- Indicador de conexión con la API, actualizado cada 15 segundos.

## Tecnologías

| Componente | Tecnologías |
| --- | --- |
| Interfaz | Angular 20, TypeScript, PrimeNG y RxJS |
| API | Python, Flask y Flask-CORS |
| Detección y procesamiento | Ultralytics YOLO, OpenCV y NumPy |
| Persistencia | SQLite, archivos JPEG y localStorage |

## Requisitos

- Python compatible con las dependencias de `backend/requirements.txt`.
- Node.js compatible con Angular 20; por ejemplo, Node.js 22.12 o posterior de la rama 22, con npm disponible.
- Archivo del modelo ubicado en `backend/best.pt`.
- Navegador con acceso a una cámara para utilizar el monitoreo en vivo.

## Instalación e inicio local

Abre dos terminales de **PowerShell** desde la carpeta raíz del proyecto. Mantén ambas en ejecución mientras utilizas la aplicación.

### 1. Backend

Crea y activa el entorno virtual:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
```

Instala las dependencias e inicia Flask:

```powershell
python -m pip install -r requirements.txt
python app.py
```

Ejecuta Flask desde la carpeta `backend` para que encuentre `best.pt`. La API estará disponible en [http://127.0.0.1:5000](http://127.0.0.1:5000).

Si PowerShell bloquea la activación, puedes utilizar el intérprete del entorno directamente:

```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

En las siguientes sesiones solo necesitas activar el entorno e iniciar Flask:

```powershell
cd backend
.\.venv\Scripts\Activate.ps1
python app.py
```

Para salir del entorno virtual después de detener Flask con `Ctrl + C`:

```powershell
deactivate
```

### 2. Frontend

En la segunda terminal:

```powershell
cd frontend
npm ci
npm start
```

Abre [http://localhost:4200](http://localhost:4200). En las siguientes sesiones basta con ejecutar `npm start` desde `frontend`, siempre que las dependencias ya estén instaladas.

### 3. Comprobar la conexión

Consulta [http://127.0.0.1:5000/api/estado](http://127.0.0.1:5000/api/estado). Si Flask está disponible, responderá con:

```json
{
  "estado": "correcto",
  "mensaje": "La API funciona correctamente"
}
```

La cabecera mostrará **Motor de detección conectado** cuando reciba esta respuesta.

## Uso

1. En **Cámara en vivo**, selecciona un dispositivo, inicia el monitoreo y concede el permiso del navegador.
2. En **Analizar imagen**, selecciona una fotografía y pulsa **Analizar imagen**.
3. En **Historial de alertas**, filtra por humo o fuego, consulta las evidencias o elimina un registro mediante su botón **Eliminar**.
4. Detén la cámara desde sus controles cuando termines de monitorear.

La cámara continúa activa al cambiar de pantalla dentro de la aplicación. La sala de la portada es una ilustración, no una transmisión ni un resultado de detección.

## Almacenamiento

| Información | Ubicación | Comportamiento |
| --- | --- | --- |
| Modelo | `backend/best.pt` | Pesos utilizados para la inferencia |
| Imágenes analizadas y capturas manuales | `backend/static/resultados/` | Archivos JPEG guardados en el servidor |
| Alertas y evidencias | `backend/instance/alertas.sqlite3` | Persisten aunque se cierre el navegador; eliminar una alerta borra su registro y evidencia de la base de datos |
| Historial de capturas manuales | localStorage del navegador | Vaciar este historial no elimina los archivos JPEG del servidor |

El historial de capturas y el historial de alertas son independientes. Eliminar una alerta no elimina las capturas manuales ni las imágenes analizadas guardadas en `static/resultados`.

## Acceso mediante túneles

La configuración actual utiliza túneles independientes para el frontend y el backend:

| Frontend | Backend |
| --- | --- |
| `https://7rhrqpxn-4200.brs.devtunnels.ms` | `https://7rhrqpxn-5000.brs.devtunnels.ms` |
| `https://kvlxg34h-4200.brs.devtunnels.ms` | `https://kvlxg34h-5000.brs.devtunnels.ms` |

Mantén Angular y Flask activos y comparte los puertos **4200** y **5000**. El navegador debe poder acceder al túnel del backend.

Las direcciones se configuran en `frontend/src/app/services/deteccion.service.ts`. Flask permite los orígenes del frontend mediante CORS en `backend/app.py`. Si cambian las direcciones de los túneles, actualiza ambos archivos.

## Comandos de desarrollo

Desde la carpeta `frontend`:

```powershell
# Compilar la aplicación
npm run build

# Ejecutar las pruebas del frontend con Karma
npm test
```

Desde la raíz del proyecto, con el entorno virtual del backend activado:

```powershell
# Comprobar la eliminación de alertas usando una base de datos temporal
python -m unittest backend/test_alertas.py
```

## Estructura principal

```text
Home-Guardian/
├── backend/
│   ├── app.py                 # API, inferencia y persistencia de alertas
│   ├── best.pt                # Modelo de detección
│   ├── requirements.txt       # Dependencias de Python
│   ├── test_alertas.py        # Pruebas de eliminación de alertas
│   ├── instance/              # Base de datos generada durante el uso
│   └── static/resultados/     # Imágenes y capturas guardadas
├── frontend/
│   ├── src/app/components/    # Inicio, cámara, imágenes e historial
│   ├── src/app/services/      # Comunicación con la API
│   ├── angular.json           # Configuración de Angular
│   └── package.json           # Dependencias y comandos del frontend
└── README.md
```

## Alcance del sistema

El umbral de inferencia está configurado en **0.5**. Las clases internas `smoke` y `flame` corresponden a humo y fuego. Los porcentajes mostrados son puntuaciones de confianza del modelo, no probabilidades de incendio.

La detección depende del entrenamiento de `best.pt`, la iluminación, el encuadre y la visibilidad de la escena. Un resultado vacío no garantiza ausencia de peligro. Home Guardian es una herramienta complementaria de monitoreo visual y no sustituye a los detectores de humo certificados ni a los sistemas de alarma contra incendios.
