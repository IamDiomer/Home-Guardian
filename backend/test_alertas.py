import importlib.util
from contextlib import closing
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import Mock, patch
from types import SimpleNamespace
from uuid import uuid4


class EliminarAlertaTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # Las rutas de historial no necesitan cargar los pesos ni ejecutar inferencia.
        spec = importlib.util.spec_from_file_location('app_prueba_alertas', Path(__file__).with_name('app.py'))
        cls.modulo = importlib.util.module_from_spec(spec)
        with patch.dict('sys.modules', {'ultralytics': SimpleNamespace(YOLO=Mock())}):
            spec.loader.exec_module(cls.modulo)

    def setUp(self):
        self.temporal = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporal.cleanup)
        self.ruta = str(Path(self.temporal.name) / 'alertas.sqlite3')
        self.modulo.app.config.update(TESTING=True, ALERTAS_DB=self.ruta)
        self.cliente = self.modulo.app.test_client()
        self.ids = [str(uuid4()), str(uuid4())]
        with closing(sqlite3.connect(self.ruta)) as conexion, conexion:
            self.modulo.preparar_alertas(conexion)
            for clave in self.ids:
                conexion.execute('INSERT INTO alertas VALUES (?, ?, ?, ?, ?)',
                                 (clave, 'flame', '2026-12-10T00:00:00+00:00', 83, b'evidencia'))

    def test_elimina_solo_la_alerta_elegida_y_su_evidencia(self):
        respuesta = self.cliente.delete('/api/alertas/' + self.ids[0])
        self.assertEqual(respuesta.status_code, 204)
        registros = self.cliente.get('/api/alertas').get_json()
        self.assertEqual([r['id'] for r in registros], [self.ids[1]])
        self.assertEqual(self.cliente.get('/api/alertas/' + self.ids[0] + '/evidencia').status_code, 404)
        self.assertEqual(self.cliente.get('/api/alertas/' + self.ids[1] + '/evidencia').data, b'evidencia')

    def test_repetir_el_borrado_es_seguro(self):
        for _ in range(2):
            self.assertEqual(self.cliente.delete('/api/alertas/' + self.ids[0]).status_code, 204)

    def test_identificador_invalido_no_borra_registros(self):
        self.assertEqual(self.cliente.delete('/api/alertas/no-valido').status_code, 404)
        self.assertEqual(len(self.cliente.get('/api/alertas').get_json()), 2)


if __name__ == '__main__':
    unittest.main()
