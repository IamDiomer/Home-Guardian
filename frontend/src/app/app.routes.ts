
import { Component } from '@angular/core';
import { Routes } from '@angular/router';
import { Inicio } from './components/inicio/inicio';
import { Imagen } from './components/imagen/imagen';

// App conserva la cámara montada al cambiar de ruta.
@Component({ template: '' })
class RutaCamara {}

export const routes: Routes = [
  { path: '', redirectTo: 'inicio', pathMatch: 'full' },
  { path: 'inicio', component: Inicio },
  { path: 'camara', component: RutaCamara },
  { path: 'imagen', component: Imagen },
  {
    path: 'historial-alertas',
    title: 'Historial de alertas | Home Guardian',
    loadComponent: () => import('./components/historial-alertas/historial-alertas')
      .then((modulo) => modulo.HistorialAlertas)
  },
  { path: '**', redirectTo: 'inicio' }
];
