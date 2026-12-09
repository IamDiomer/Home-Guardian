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
  private consulta?: Subscription;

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
  }

  cargar(): void {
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
}
