import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Camara, InicioAlerta } from './camara';
describe('Camera comparison workspace', () => {
 let fixture: ComponentFixture<Camara>; let component: Camara;
 beforeEach(async () => {
  await TestBed.configureTestingModule({imports:[Camara],providers:[provideRouter([]),provideHttpClient(),provideHttpClientTesting(),provideNoopAnimations()]}).compileComponents();
  fixture=TestBed.createComponent(Camara);component=fixture.componentInstance;fixture.detectChanges();
 });
 it('keeps the preview video mounted before camera permissions are requested', () => {
  const video: HTMLVideoElement=fixture.nativeElement.querySelector('video');
  expect(video).toBeTruthy();expect(video.hidden).toBeFalse();expect(video.muted).toBeTrue();expect(video.hasAttribute('playsinline')).toBeTrue();
  expect(fixture.nativeElement.querySelector('.preview-vacia').textContent).toContain('Tu cámara aparecerá aquí');
 });
 it('shows the live preview independently of the inference response', () => {
  component.activo=true;fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('video').classList.contains('video-visible')).toBeTrue();
  expect(fixture.nativeElement.querySelector('.pantalla-preview .preview-vacia')).toBeNull();
  expect(fixture.nativeElement.querySelector('.pantalla-resultado').textContent).toContain('Analizando fotogramas');
 });
 it('retains an annotated result beside the preview when the camera is stopped', () => {
  component.imagenResultado='data:image/jpeg;base64,AA==';fixture.detectChanges();
  expect(fixture.nativeElement.querySelector('.pantalla-resultado img')).toBeTruthy();
  expect(fixture.nativeElement.querySelector('.tarjeta-deteccion').textContent).toContain('Último resultado conservado');
  expect(fixture.nativeElement.querySelector('.pantalla-preview').contains(fixture.nativeElement.querySelector('.pantalla-resultado img'))).toBeFalse();
 });
});

describe('Alertas de cámara', () => {
  let fixture: ComponentFixture<Camara>;
  let camara: Camara;
  let http: HttpTestingController;
  let sonido: jasmine.Spy;
  let detenerSonido: jasmine.Spy;
  let eventos: InicioAlerta[];
  let escrituras: Array<{ id: string; confianza_maxima: number; imagen?: string }>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Camara],
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()]
    });
    fixture = TestBed.createComponent(Camara);
    camara = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    camara.activo = true;

    const video = camara.video.nativeElement;
    spyOnProperty(video, 'videoWidth').and.returnValue(640);
    spyOnProperty(video, 'videoHeight').and.returnValue(480);
    const canvas = camara.canvas.nativeElement;
    spyOn(canvas.getContext('2d')!, 'drawImage');
    spyOn(canvas, 'toBlob').and.callFake((callback) => callback(new Blob()));
    sonido = jasmine.createSpy('iniciar tono');
    detenerSonido = jasmine.createSpy('detener tono');
    const oscilador = () => ({
      frequency: {}, connect() {}, disconnect() {}, start() {}, stop() {}
    });
    let cantidadOsciladores = 0;
    const audio = {
      state: 'running',
      currentTime: 0,
      createOscillator: () => cantidadOsciladores++ % 2 === 0
        ? { ...oscilador(), start: sonido, stop: detenerSonido }
        : oscilador(),
      createGain: () => ({ gain: {}, connect() {} }),
      close: () => Promise.resolve()
    };
    camara['audio'] = audio as unknown as AudioContext;
    eventos = [];
    escrituras = [];
    camara.alertaIniciada.subscribe((evento) => eventos.push(evento));
  });

  afterEach(() => http.verify());

  function analizar(...clases: string[]): void {
    enviarResultado(clases.map((nombre, i) => ({ nombre, confianza: 80 + i })));
  }

  function enviarResultado(objetos: Array<{ nombre: string; confianza: number }>): void {
    camara['enviarFotograma']();
    http.expectOne((req) => req.url.endsWith('/detectar_camara')).flush({
      imagen: 'AA==',
      objetos,
      total: objetos.length
    });
    for (const escritura of http.match((req) => req.method === 'PUT')) {
      const datos = escritura.request.body;
      escrituras.push(datos);
      escritura.flush({
        ...datos, url_evidencia: `/api/alertas/${datos.id}/evidencia`
      });
    }
    fixture.detectChanges();
  }

  it('descarta una detección aislada y reinicia el conteo tras un fotograma vacío', () => {
    analizar('smoke', 'smoke', 'smoke');
    analizar();
    analizar('smoke');
    analizar('smoke');
    expect(eventos).toEqual([]);
    expect(sonido).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('.alerta-camara')).toBeNull();
  });

  it('activa cada clase por separado al tercer fotograma y expone sus datos iniciales', () => {
    analizar('smoke');
    analizar('smoke', 'flame');
    analizar('smoke', 'flame', 'smoke');
    expect(fixture.nativeElement.textContent).toContain('Humo detectado');
    expect(fixture.nativeElement.textContent).not.toContain('Llama detectada');
    expect(eventos[0]).toEqual({
      id: jasmine.any(String),
      clase: 'smoke',
      fecha: jasmine.any(String),
      confianza: 82,
      fotogramaAnotado: 'data:image/jpeg;base64,AA=='
    });
    expect(new Date(eventos[0].fecha).toISOString()).toBe(eventos[0].fecha);
    analizar('smoke', 'flame');
    expect(fixture.nativeElement.textContent).toContain('Llama detectada');
    expect(sonido).toHaveBeenCalledTimes(1);
    analizar('flame');
    expect(detenerSonido).not.toHaveBeenCalled();
    analizar();
    expect(detenerSonido).toHaveBeenCalledTimes(1);
  });

  it('guarda evidencia una vez y actualiza el máximo con el mismo identificador', () => {
    for (let i = 0; i < 5; i++) analizar('smoke');
    expect(escrituras.length).toBe(1);
    expect(escrituras[0].imagen).toBe('data:image/jpeg;base64,AA==');
    enviarResultado([{ nombre: 'smoke', confianza: 94 }]);
    enviarResultado([{ nombre: 'smoke', confianza: 91 }]);
    expect(escrituras.length).toBe(2);
    expect(escrituras[1].id).toBe(escrituras[0].id);
    expect(escrituras[1].imagen).toBeUndefined();
    expect(escrituras[1].confianza_maxima).toBe(94);
  });

  it('mantiene la alerta visible cuando se agota el reintento de guardado', () => {
    analizar('smoke');
    analizar('smoke');
    camara['enviarFotograma']();
    http.expectOne((req) => req.url.endsWith('/detectar_camara')).flush({
      imagen: 'AA==', objetos: [{ nombre: 'smoke', confianza: 80 }], total: 1
    });
    const inicial = http.expectOne((req) => req.method === 'PUT');
    inicial.error(new ProgressEvent('error'));
    const reintento = http.expectOne(inicial.request.url);
    expect(reintento.request.body.id).toBe(inicial.request.body.id);
    reintento.error(new ProgressEvent('error'));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Humo detectado');
    expect(fixture.nativeElement.textContent).toContain('No se pudo registrar');
  });

  it('mantiene el mismo tono y lo detiene al desaparecer la clase', () => {
    for (let i = 0; i < 6; i++) analizar('flame');
    expect(fixture.nativeElement.textContent).toContain('Llama detectada');
    expect(sonido).toHaveBeenCalledTimes(1);
    expect(detenerSonido).not.toHaveBeenCalled();
    expect(eventos.length).toBe(1);
    analizar('smoke');
    expect(detenerSonido).toHaveBeenCalledTimes(1);
    expect(fixture.nativeElement.textContent).not.toContain('Llama detectada');
  });

  it('cancela el fotograma pendiente al detener y requiere tres nuevos tras reiniciar', async () => {
    for (let i = 0; i < 3; i++) analizar('smoke');
    camara['enviarFotograma']();
    const pendiente = http.expectOne((req) => req.url.endsWith('/detectar_camara'));
    camara.detenerCamara();
    expect(pendiente.cancelled).toBeTrue();
    expect(camara.alertasActivas.smoke).toBeNull();
    spyOn(navigator.mediaDevices, 'getUserMedia').and.resolveTo(new MediaStream());
    spyOn(camara.video.nativeElement, 'play').and.resolveTo();
    const habilitarAudio = spyOn(camara, 'habilitarAudio' as never);
    await camara.iniciarCamara();
    expect(camara.activo).toBeTrue();
    expect(habilitarAudio).toHaveBeenCalledTimes(1);
    analizar('smoke');
    analizar('smoke');
    expect(eventos.length).toBe(1);
    analizar('smoke');
    expect(eventos.length).toBe(2);
    expect(sonido).toHaveBeenCalledTimes(2);
  });

  it('emite el evento y muestra la alerta con el sonido silenciado', () => {
    camara.alternarSonido();
    for (let i = 0; i < 3; i++) analizar('flame');
    expect(eventos.length).toBe(1);
    expect(fixture.nativeElement.textContent).toContain('Llama detectada');
    expect(sonido).not.toHaveBeenCalled();
    camara.alternarSonido();
    expect(sonido).toHaveBeenCalledTimes(1);
    camara.alternarSonido();
    expect(detenerSonido).toHaveBeenCalledTimes(1);
    expect(eventos.length).toBe(1);
  });
});
