import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, OnDestroy, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ButtonModule } from 'primeng/button';
import { Subscription, timeout } from 'rxjs';
import { DeteccionService, RegistroAlerta } from '../../services/deteccion.service';

@Component({
  selector: 'app-historial-alertas',
  standalone: true,
  imports: [DatePipe, DecimalPipe, FormsModule, ButtonModule],
  templateUrl: './historial-alertas.html',
  styleUrl: './historial-alertas.css'
})
export class HistorialAlertas implements OnInit, OnDestroy {
  registros: RegistroAlerta[] = [];
  filtro: 'todas' | RegistroAlerta['clase'] = 'todas';
  cargando = true;
  error = false;
  eliminando: string | null = null;
  mensajeEliminacion = '';
  private consulta?: Subscription;
  private eliminacion?: Subscription;

  constructor(private deteccion: DeteccionService) {}

  get registrosFiltrados(): RegistroAlerta[] {
    return this.filtro === 'todas'
      ? this.registros
      : this.registros.filter((registro) => registro.clase === this.filtro);
  }

  ngOnInit(): void {
    this.cargar();
  }

  ngOnDestroy(): void {
    this.consulta?.unsubscribe();
    this.eliminacion?.unsubscribe();
  }

  cargar(): void {
    if (this.eliminando) return;
    this.consulta?.unsubscribe();
    this.cargando = true;
    this.error = false;
    this.consulta = this.deteccion.historialAlertas().pipe(timeout(5000)).subscribe({
      next: (registros) => {
        this.registros = registros;
        this.cargando = false;
      },
      error: () => {
        this.error = true;
        this.cargando = false;
      }
    });
  }

  urlEvidencia(registro: RegistroAlerta): string {
    return this.deteccion.urlImagen(registro.url_evidencia);
  }

  eliminar(registro: RegistroAlerta): void {
    if (this.cargando || this.eliminando) return;
    if (!window.confirm('¿Eliminar esta alerta y su evidencia? Esta acción no se puede deshacer.')) return;

    this.eliminando = registro.id;
    this.mensajeEliminacion = '';
    this.eliminacion = this.deteccion.eliminarAlerta(registro.id).pipe(timeout(5000)).subscribe({
      next: () => {
        this.registros = this.registros.filter((actual) => actual.id !== registro.id);
        this.eliminando = null;
        this.mensajeEliminacion = 'Alerta eliminada correctamente.';
      },
      error: () => {
        this.eliminando = null;
        this.mensajeEliminacion = 'No se pudo confirmar la eliminación. Actualiza el historial e inténtalo de nuevo.';
      }
    });
  }
}
