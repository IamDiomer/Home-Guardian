import { Component, OnInit, OnDestroy, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Subscription, timer, switchMap, catchError, of, timeout, filter, map, scan, startWith } from 'rxjs';
import { DeteccionService } from './services/deteccion.service';
import { Camara, InicioAlerta } from './components/camara/camara';

@Component({selector:'app-root', standalone:true, imports:[RouterLink,RouterLinkActive,RouterOutlet,Camara], templateUrl:'./app.html', styleUrl:'./app.css'})
export class App implements OnInit, OnDestroy {
  estado = 'Comprobando conexión';
  conectado = false;
  readonly alertasCerradas: Partial<Record<InicioAlerta['clase'], string>> = {};
  private conexion?: Subscription;
  private readonly router = inject(Router);
  readonly vistaCamara = toSignal(this.router.events.pipe(
    filter((evento) => evento instanceof NavigationEnd),
    startWith(null),
    map(() => this.router.isActive('/camara', {
      paths: 'exact', queryParams: 'ignored', matrixParams: 'ignored', fragment: 'ignored'
    })),
    scan((vista, visible) => ({ montada: vista.montada || visible, visible }), {
      montada: false, visible: false
    })
  ), { requireSync: true });
  constructor(private api: DeteccionService) {}

  cerrarAviso(alerta: InicioAlerta | null): void {
    if (alerta) this.alertasCerradas[alerta.clase] = alerta.id;
  }
  ngOnInit(): void {
    this.conexion = timer(0,15000).pipe(switchMap(() => this.api.comprobarEstado().pipe(timeout(5000),catchError(() => of(null))))).subscribe(res => {
      this.conectado = res?.estado === 'correcto';
      this.estado = this.conectado ? 'Motor de detección conectado' : 'Motor de detección sin conexión';
    });
  }
  ngOnDestroy(): void { this.conexion?.unsubscribe(); }
}
