import {
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  output
} from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { FormsModule } from '@angular/forms';
import { MessageService } from 'primeng/api';
import { retry, Subscription, timeout } from 'rxjs';

import { CardModule } from 'primeng/card';
import { ButtonModule } from 'primeng/button';
import { TagModule } from 'primeng/tag';
import { ChipModule } from 'primeng/chip';
import { DividerModule } from 'primeng/divider';
import { ProgressBarModule } from 'primeng/progressbar';
import { SelectModule } from 'primeng/select';
import { ImageModule } from 'primeng/image';
import { ToastModule } from 'primeng/toast';

import { DeteccionService } from '../../services/deteccion.service';

interface ObjetoDetectado {
  nombre: string;
  confianza: number;
}

interface ClaseDetectada {
  nombre: string;
  cantidad: number;
}

/** Datos que se muestran bajo cada imagen: métricas, clases y lista. */
interface Resumen {
  total: number;
  objetos: ObjetoDetectado[]; // ordenados por confianza
  clases: ClaseDetectada[];
  confianzaMedia: number;
}

interface ImagenGuardada {
  archivo: string;
  url: string;
  fecha: string;
  resumen: Resumen;
}

interface OpcionCamara {
  label: string;
  value: string;
}

type TipoMensaje = 'exito' | 'error' | 'info';
type Severidad = 'success' | 'warn' | 'danger';

const CLAVE_HISTORIAL = 'detecciones-guardadas';
const MAXIMO_HISTORIAL = 30;
const CLASES_ALERTA = ['smoke', 'flame'] as const;
type ClaseAlerta = typeof CLASES_ALERTA[number];

export interface InicioAlerta {
  readonly id: string;
  readonly clase: ClaseAlerta;
  readonly fecha: string;
  readonly confianza: number;
  readonly fotogramaAnotado: string;
}

interface GuardadoAlerta {
  inicio: InicioAlerta;
  maxima: number;
  registrada: number | null;
  enviando: boolean;
}

@Component({
  selector: 'app-camara',
  standalone: true,
  imports: [
    RouterLink,
    DecimalPipe,
    NgTemplateOutlet,
    FormsModule,
    CardModule,
    ButtonModule,
    TagModule,
    ChipModule,
    DividerModule,
    ProgressBarModule,
    SelectModule,
    ImageModule,
    ToastModule
  ],
  providers: [MessageService],
  templateUrl: './camara.html',
  styleUrl: './camara.css'
})
export class Camara implements OnInit, OnDestroy {
  @ViewChild('video') video!: ElementRef<HTMLVideoElement>;
  @ViewChild('canvas') canvas!: ElementRef<HTMLCanvasElement>;

  activo = false;
  iniciando = false;
  procesando = false;
  guardando = false;

  imagenResultado = '';
  resumen: Resumen = this.resumir([]);

  readonly alertaIniciada = output<InicioAlerta>();
  readonly alertasActivas: Record<ClaseAlerta, InicioAlerta | null> = {
    smoke: null,
    flame: null
  };
  sonidoSilenciado = false;
  readonly alertasSinRegistrar = new Set<string>();

  opcionesCamara: OpcionCamara[] = [];
  camaraSeleccionada: string | null = null;

  imagenesGuardadas: ImagenGuardada[] = [];

  private flujo?: MediaStream;
  private intervalo?: number;
  private ultimoErrorFotograma = 0;
  private sesionCamara = 0;
  private solicitudFotograma?: Subscription;
  private readonly consecutivos = { smoke: 0, flame: 0 };
  private audio?: AudioContext;
  private sirena?: { tono: OscillatorNode; modulador: OscillatorNode };
  private readonly guardadoActivo: Partial<Record<ClaseAlerta, GuardadoAlerta>> = {};

  // Actualiza la lista si se conecta o desconecta una cámara.
  private readonly alCambiarDispositivos = () => {
    void this.cargarCamaras();
  };

  constructor(
    private deteccion: DeteccionService,
    private avisos: MessageService
  ) {}

  severidad(confianza: number): Severidad {
    if (confianza >= 80) return 'success';
    if (confianza >= 50) return 'warn';
    return 'danger';
  }

  /* ---------- Ciclo de vida ---------- */

  ngOnInit(): void {
    this.imagenesGuardadas = this.leerHistorial();
    void this.cargarCamaras();
    navigator.mediaDevices?.addEventListener?.(
      'devicechange',
      this.alCambiarDispositivos
    );
  }

  ngOnDestroy(): void {
    navigator.mediaDevices?.removeEventListener?.(
      'devicechange',
      this.alCambiarDispositivos
    );
    this.detenerCamara();
    void this.audio?.close().catch(() => undefined);
  }

  /* ---------- Cámaras ---------- */

  private async cargarCamaras(): Promise<void> {
    if (!navigator.mediaDevices?.enumerateDevices) return;

    try {
      const dispositivos = await navigator.mediaDevices.enumerateDevices();

      // Antes de conceder el permiso el navegador puede ocultar los ids.
      this.opcionesCamara = dispositivos
        .filter((d) => d.kind === 'videoinput' && d.deviceId)
        .map((d, i) => ({
          label: d.label || `Cámara ${i + 1}`,
          value: d.deviceId
        }));

      const existe = this.opcionesCamara.some(
        (o) => o.value === this.camaraSeleccionada
      );
      if (this.camaraSeleccionada && !existe) {
        this.camaraSeleccionada = null;
      }
    } catch {
      this.opcionesCamara = [];
    }
  }

  async cambiarCamara(): Promise<void> {
    // Si la cámara está apagada, solo se guarda la elección.
    if (!this.activo) return;

    this.detenerCamara();
    await this.iniciarCamara();
  }

  async iniciarCamara(): Promise<void> {
    if (this.activo || this.iniciando) return;

    if (!navigator.mediaDevices?.getUserMedia) {
      this.mostrarMensaje(
        'El navegador no permite acceder a la cámara en esta dirección. Usa HTTPS o localhost.',
        'error'
      );
      return;
    }

    this.iniciando = true;
    const sesion = ++this.sesionCamara;
    this.habilitarAudio();

    try {
      const flujo = await navigator.mediaDevices.getUserMedia({
        video: this.camaraSeleccionada
          ? { deviceId: { exact: this.camaraSeleccionada } }
          : true,
        audio: false
      });

      if (sesion !== this.sesionCamara) {
        flujo.getTracks().forEach((pista) => pista.stop());
        return;
      }
      this.flujo = flujo;
      const elementoVideo = this.video.nativeElement;
      elementoVideo.srcObject = this.flujo;
      await elementoVideo.play();
      if (sesion !== this.sesionCamara) return;

      this.activo = true;

      // Con el permiso concedido ya se conocen los nombres de las cámaras.
      const idActual = this.flujo.getVideoTracks()[0]?.getSettings().deviceId;
      await this.cargarCamaras();
      if (sesion !== this.sesionCamara) return;
      if (!this.camaraSeleccionada && idActual) {
        this.camaraSeleccionada = idActual;
      }

      // Enviar fotogramas para detectar objetos.
      this.intervalo = window.setInterval(() => {
        this.enviarFotograma();
      }, 700);
    } catch (error) {
      if (sesion !== this.sesionCamara) return;
      this.detenerCamara();

      const nombre = error instanceof DOMException ? error.name : '';
      let detalle = 'No se pudo iniciar la cámara.';

      if (nombre === 'NotAllowedError') {
        detalle = 'Permiso de cámara denegado. Actívalo en el navegador e inténtalo de nuevo.';
      } else if (nombre === 'NotReadableError') {
        detalle = 'La cámara está siendo usada por otra aplicación.';
      } else if (nombre === 'NotFoundError' || nombre === 'OverconstrainedError') {
        detalle = 'La cámara seleccionada no está disponible.';
        this.camaraSeleccionada = null;
        await this.cargarCamaras();
      }

      this.mostrarMensaje(detalle, 'error');
    } finally {
      if (sesion === this.sesionCamara) this.iniciando = false;
    }
  }

  detenerCamara(): void {
    this.sesionCamara++;
    this.activo = false;
    this.iniciando = false;
    this.solicitudFotograma?.unsubscribe();
    this.solicitudFotograma = undefined;
    for (const clase of CLASES_ALERTA) {
      this.consecutivos[clase] = 0;
      this.alertasActivas[clase] = null;
      delete this.guardadoActivo[clase];
    }
    this.detenerTono();

    if (this.intervalo !== undefined) {
      window.clearInterval(this.intervalo);
      this.intervalo = undefined;
    }

    if (this.flujo) {
      this.flujo.getTracks().forEach((pista) => pista.stop());
      this.flujo = undefined;
    }

    if (this.video?.nativeElement) {
      this.video.nativeElement.srcObject = null;
    }

    this.procesando = false;
  }

  /* ---------- Detección ---------- */

  private enviarFotograma(): void {
    if (!this.activo || this.procesando) return;
    const sesion = this.sesionCamara;

    const video = this.video.nativeElement;
    const canvas = this.canvas.nativeElement;

    if (!video.videoWidth || !video.videoHeight) return;

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;

    const contexto = canvas.getContext('2d');
    if (!contexto) return;

    contexto.drawImage(video, 0, 0, canvas.width, canvas.height);
    this.procesando = true;

    canvas.toBlob((blob) => {
      if (sesion !== this.sesionCamara || !this.activo) return;
      if (!blob) {
        this.procesando = false;
        return;
      }

      const datos = new FormData();
      datos.append('imagen', blob, 'fotograma.jpg');

      this.solicitudFotograma = this.deteccion.detectarCamara(datos).subscribe({
        next: (respuesta) => {
          if (sesion !== this.sesionCamara || !this.activo) return;
          this.procesando = false;
          this.imagenResultado = 'data:image/jpeg;base64,' + respuesta.imagen;
          this.resumen = this.resumir(
            this.normalizar(respuesta.objetos),
            respuesta.total
          );
          this.actualizarAlertas();
        },
        error: () => {
          if (sesion !== this.sesionCamara || !this.activo) return;
          this.procesando = false;


          // Evita llenar la pantalla de avisos si Flask está caído.
          const ahora = Date.now();
          if (ahora - this.ultimoErrorFotograma > 10000) {
            this.ultimoErrorFotograma = ahora;
            this.mostrarMensaje(
              'No se pudo procesar el fotograma. Comprueba que Flask esté ejecutándose.',
              'error'
            );
          }
        }
      });
    }, 'image/jpeg', 0.9);
  }

  private actualizarAlertas(): void {
    for (const clase of CLASES_ALERTA) {
      // Flask filtra por confianza y el resumen ordena las detecciones.
      const deteccion = this.resumen.objetos.find((objeto) => objeto.nombre === clase);
      if (!deteccion) {
        this.consecutivos[clase] = 0;
        this.alertasActivas[clase] = null;
        delete this.guardadoActivo[clase];
        continue;
      }
      const guardado = this.guardadoActivo[clase];
      if (guardado) {
        if (deteccion.confianza > guardado.maxima) {
          guardado.maxima = deteccion.confianza;
          this.registrarAlerta(guardado);
        }
        continue;
      }
      if (++this.consecutivos[clase] < 3) continue;

      const alerta: InicioAlerta = {
        id: crypto.randomUUID(),
        clase,
        fecha: new Date().toISOString(),
        confianza: deteccion.confianza,
        fotogramaAnotado: this.imagenResultado
      };
      const nuevo: GuardadoAlerta = {
        inicio: alerta, maxima: alerta.confianza, registrada: null, enviando: false
      };
      this.alertasActivas[clase] = alerta;
      this.guardadoActivo[clase] = nuevo;
      this.registrarAlerta(nuevo);
      this.alertaIniciada.emit(alerta);
    }
    this.sincronizarSonido();
  }

  private registrarAlerta(guardado: GuardadoAlerta): void {
    if (guardado.enviando || guardado.maxima <= (guardado.registrada ?? -1)) return;
    const { id, clase, fecha, fotogramaAnotado } = guardado.inicio;
    const maximaEnviada = guardado.maxima;
    guardado.enviando = true;
    this.deteccion.registrarAlerta({
      id, clase, fecha, confianza_maxima: maximaEnviada,
      ...(guardado.registrada === null ? { imagen: fotogramaAnotado } : {})
    }).pipe(timeout(5000), retry(1)).subscribe({
      next: (registro) => {
        guardado.enviando = false;
        guardado.registrada = registro.confianza_maxima;
        this.alertasSinRegistrar.delete(id);
        this.registrarAlerta(guardado);
      },
      error: () => {
        guardado.enviando = false;
        this.alertasSinRegistrar.add(id);
        if (guardado.maxima > maximaEnviada) this.registrarAlerta(guardado);
      }
    });
  }

  alternarSonido(): void {
    this.sonidoSilenciado = !this.sonidoSilenciado;
    if (!this.sonidoSilenciado) this.habilitarAudio();
    this.sincronizarSonido();
  }

  private habilitarAudio(): void {
    try {
      this.audio ??= new AudioContext();
      if (this.audio.state !== 'running') {
        void this.audio.resume().then(() => this.sincronizarSonido()).catch(() => undefined);
      }
    } catch {
      // La alerta visual sigue disponible si no se puede habilitar el audio.
    }
  }

  private sincronizarSonido(): void {
    if (this.sonidoSilenciado || (!this.alertasActivas.smoke && !this.alertasActivas.flame)) {
      this.detenerTono();
      return;
    }

    const audio = this.audio;
    if (this.sirena || audio?.state !== 'running') return;
    const tono = audio.createOscillator();
    const modulador = audio.createOscillator();
    const amplitudBarrido = audio.createGain();
    const volumen = audio.createGain();
    tono.type = 'triangle';
    tono.frequency.value = 900;
    modulador.type = 'square';
    modulador.frequency.value = 1.25;
    amplitudBarrido.gain.value = 220;
    volumen.gain.value = 0.35;
    modulador.connect(amplitudBarrido);
    amplitudBarrido.connect(tono.frequency);
    tono.connect(volumen);
    volumen.connect(audio.destination);
    tono.onended = () => {
      tono.disconnect();
      volumen.disconnect();
      modulador.disconnect();
      amplitudBarrido.disconnect();
    };
    const inicio = audio.currentTime;
    modulador.start(inicio);
    tono.start(inicio);
    this.sirena = { tono, modulador };
  }

  private detenerTono(): void {
    this.sirena?.modulador.stop();
    this.sirena?.tono.stop();
    this.sirena = undefined;
  }

  /* ---------- Guardado ---------- */

  guardarDeteccion(): void {
    if (!this.imagenResultado) {
      this.mostrarMensaje(
        'Espera a que la cámara detecte y muestre una imagen.',
        'info'
      );
      return;
    }

    if (this.guardando) return;

    // Se toma una copia ahora: el fotograma sigue cambiando mientras se guarda.
    const instantanea = this.resumen;
    const carga = {
      imagen: this.imagenResultado,
      objetos: instantanea.objetos,
      total: instantanea.total
    };

    this.guardando = true;

    this.deteccion.guardarDeteccion(carga).subscribe({
      next: (respuesta) => {
        const guardada: ImagenGuardada = {
          archivo: respuesta.archivo,
          url: this.deteccion.urlImagen(respuesta.url),
          fecha: new Date().toLocaleString(),
          resumen: instantanea
        };

        this.imagenesGuardadas = [guardada, ...this.imagenesGuardadas].slice(
          0,
          MAXIMO_HISTORIAL
        );
        this.escribirHistorial();

        this.mostrarMensaje(
          `Imagen guardada correctamente: ${respuesta.archivo}`,
          'exito'
        );
        this.guardando = false;
      },
      error: (error) => {
        const mensaje =
          error?.error?.error ??
          'No se pudo guardar la imagen. Comprueba que Flask esté funcionando.';

        this.mostrarMensaje(mensaje, 'error');
        this.guardando = false;
      }
    });
  }

  vaciarHistorial(): void {
    this.imagenesGuardadas = [];
    this.escribirHistorial();
  }

  /* ---------- Historial persistente ---------- */

  private leerHistorial(): ImagenGuardada[] {
    try {
      const texto = localStorage.getItem(CLAVE_HISTORIAL);
      const lista = texto ? JSON.parse(texto) : [];
      if (!Array.isArray(lista)) return [];

      return lista
        .filter((x) => x && typeof x.archivo === 'string' && typeof x.url === 'string')
        .map((x) => ({
          archivo: x.archivo,
          url: x.url,
          fecha: String(x.fecha ?? ''),
          resumen: this.resumir(
            this.normalizar(x.resumen?.objetos),
            x.resumen?.total
          )
        }));
    } catch {
      return [];
    }
  }

  private escribirHistorial(): void {
    try {
      localStorage.setItem(
        CLAVE_HISTORIAL,
        JSON.stringify(this.imagenesGuardadas)
      );
    } catch {
      // Sin almacenamiento disponible: el historial dura solo la sesión.
    }
  }

  /* ---------- Utilidades ---------- */

  private normalizar(lista: any[] | undefined): ObjetoDetectado[] {
    if (!Array.isArray(lista)) return [];

    return lista.map((objeto) => ({
      nombre: String(objeto.nombre ?? 'Desconocido'),
      confianza: Math.min(100, Math.max(0, Number(objeto.confianza ?? 0)))
    }));
  }

  private resumir(objetos: ObjetoDetectado[], total?: number): Resumen {
    const ordenados = [...objetos].sort((a, b) => b.confianza - a.confianza);

    const conteo = new Map<string, number>();
    for (const o of ordenados) {
      conteo.set(o.nombre, (conteo.get(o.nombre) ?? 0) + 1);
    }

    const clases = [...conteo.entries()]
      .map(([nombre, cantidad]) => ({ nombre, cantidad }))
      .sort((a, b) => b.cantidad - a.cantidad);

    const confianzaMedia = ordenados.length
      ? Math.round(
          ordenados.reduce((suma, o) => suma + o.confianza, 0) / ordenados.length
        )
      : 0;

    return {
      total: total ?? ordenados.length,
      objetos: ordenados,
      clases,
      confianzaMedia
    };
  }

  private mostrarMensaje(mensaje: string, tipo: TipoMensaje): void {
    const severidad = { exito: 'success', error: 'error', info: 'info' } as const;
    const titulo = {
      exito: 'Listo',
      error: 'Ha ocurrido un problema',
      info: 'Información'
    } as const;

    this.avisos.add({
      severity: severidad[tipo],
      summary: titulo[tipo],
      detail: mensaje,
      life: tipo === 'error' ? 6000 : 4000
    });
  }
}
